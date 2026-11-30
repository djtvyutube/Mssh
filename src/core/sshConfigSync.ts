import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HostProfile, PortForwardRule, StrictHostKeyMode } from "./types";

const BEGIN_MARKER = "# --- BEGIN MSSH MANAGED BLOCK ---";
const END_MARKER = "# --- END MSSH MANAGED BLOCK ---";

export function getDefaultSshDir(): string {
  return process.env.MSSH_SSH_DIR || path.join(os.homedir(), ".ssh");
}

export function getSshConfigPath(): string {
  return path.join(getDefaultSshDir(), "config");
}

export function formatHostToSshConfigBlock(host: HostProfile): string {
  const lines: string[] = [];
  if (host.description || host.group) {
    lines.push(
      `# [MSSH] group=${host.group}${host.tags.length ? ` tags=${host.tags.join(",")}` : ""}${
        host.description ? ` desc=${host.description}` : ""
      }`
    );
  }
  lines.push(`Host ${host.alias}`);
  lines.push(`    HostName ${host.hostname}`);
  lines.push(`    User ${host.user}`);
  lines.push(`    Port ${host.port}`);

  if (host.identityFile) {
    const normalizedKey = host.identityFile.includes(" ")
      ? `"${host.identityFile}"`
      : host.identityFile;
    lines.push(`    IdentityFile ${normalizedKey}`);
    lines.push(`    IdentitiesOnly yes`);
  }
  if (host.proxyJump) {
    lines.push(`    ProxyJump ${host.proxyJump}`);
  }
  if (host.serverAliveInterval && host.serverAliveInterval > 0) {
    lines.push(`    ServerAliveInterval ${host.serverAliveInterval}`);
    lines.push(`    ServerAliveCountMax 3`);
  }
  if (host.strictHostKeyChecking) {
    lines.push(`    StrictHostKeyChecking ${host.strictHostKeyChecking}`);
  }
  if (host.compression) {
    lines.push(`    Compression yes`);
  }
  if (host.requestTty) {
    lines.push(`    RequestTTY yes`);
  }
  if (host.remoteCommand) {
    lines.push(`    RemoteCommand ${host.remoteCommand}`);
  }

  for (const fwd of host.forwards || []) {
    if (fwd.type === "local") {
      const parts = fwd.spec.split(":");
      if (parts.length === 3) {
        lines.push(`    LocalForward ${parts[0]} ${parts[1]}:${parts[2]}`);
      } else if (parts.length === 4) {
        lines.push(`    LocalForward ${parts[0]}:${parts[1]} ${parts[2]}:${parts[3]}`);
      }
    } else if (fwd.type === "remote") {
      const parts = fwd.spec.split(":");
      if (parts.length === 3) {
        lines.push(`    RemoteForward ${parts[0]} ${parts[1]}:${parts[2]}`);
      } else if (parts.length === 4) {
        lines.push(`    RemoteForward ${parts[0]}:${parts[1]} ${parts[2]}:${parts[3]}`);
      }
    } else if (fwd.type === "dynamic") {
      lines.push(`    DynamicForward ${fwd.spec}`);
    }
  }

  return lines.join("\n");
}

/**
 * Synchronizes MSSH host profiles into ~/.ssh/config inside a managed block
 * without touching any user-defined host entries outside the block.
 */
export function syncToSshConfig(hosts: HostProfile[], customConfigPath?: string): string {
  const configPath = customConfigPath || getSshConfigPath();
  const sshDir = path.dirname(configPath);
  if (!fs.existsSync(sshDir)) {
    fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  }

  const existingContent = fs.existsSync(configPath)
    ? fs.readFileSync(configPath, "utf8")
    : "";

  const managedBody =
    hosts.length > 0
      ? [
          BEGIN_MARKER,
          "# Automatically synchronized by MSSH (https://github.com/djtvyutube/Mssh)",
          ...hosts.map(formatHostToSshConfigBlock),
          END_MARKER
        ].join("\n\n")
      : "";

  let updatedContent: string;
  const beginIdx = existingContent.indexOf(BEGIN_MARKER);
  const endIdx = existingContent.indexOf(END_MARKER);

  if (beginIdx !== -1 && endIdx !== -1 && endIdx > beginIdx) {
    const before = existingContent.slice(0, beginIdx).trimEnd();
    const after = existingContent.slice(endIdx + END_MARKER.length).trimStart();
    const segments = [before, managedBody, after].filter((s) => s.length > 0);
    updatedContent = segments.join("\n\n") + "\n";
  } else {
    const trimmed = existingContent.trimEnd();
    if (!managedBody) {
      updatedContent = trimmed ? trimmed + "\n" : "";
    } else {
      updatedContent = trimmed ? `${trimmed}\n\n${managedBody}\n` : `${managedBody}\n`;
    }
  }

  fs.writeFileSync(configPath, updatedContent, { encoding: "utf8", mode: 0o600 });
  return configPath;
}

/**
 * Parses an OpenSSH ~/.ssh/config file and returns discovered Host profiles
 * (excluding wildcard Host * blocks).
 */
export function parseSshConfigFile(customConfigPath?: string): Array<Partial<HostProfile> & { alias: string; hostname: string }> {
  const configPath = customConfigPath || getSshConfigPath();
  if (!fs.existsSync(configPath)) return [];

  const raw = fs.readFileSync(configPath, "utf8");
  const lines = raw.split(/\r?\n/);

  const discovered: Array<Partial<HostProfile> & { alias: string; hostname: string }> = [];
  let current: (Partial<HostProfile> & { alias?: string; forwards: PortForwardRule[] }) | null = null;

  const commitCurrent = () => {
    if (current && current.alias && current.hostname) {
      discovered.push({
        ...current,
        alias: current.alias,
        hostname: current.hostname
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const match = line.match(/^([A-Za-z0-9]+)\s*(?:=|\s+)\s*(.+)$/);
    if (!match) continue;

    const key = match[1].toLowerCase();
    const val = match[2].trim().replace(/^"(.*)"$/, "$1");

    if (key === "host") {
      commitCurrent();
      const firstAlias = val.split(/\s+/)[0];
      if (!firstAlias || firstAlias.includes("*") || firstAlias.includes("?")) {
        current = null;
        continue;
      }
      current = {
        alias: firstAlias,
        hostname: firstAlias,
        forwards: [],
        group: "IMPORTED",
        tags: ["ssh-config"]
      };
      continue;
    }

    if (!current) continue;

    switch (key) {
      case "hostname":
        current.hostname = val;
        break;
      case "user":
        current.user = val;
        break;
      case "port": {
        const p = Number(val);
        if (Number.isInteger(p) && p > 0 && p <= 65535) current.port = p;
        break;
      }
      case "identityfile":
        current.identityFile = val.startsWith("~/")
          ? path.join(os.homedir(), val.slice(2))
          : val;
        break;
      case "proxyjump":
        current.proxyJump = val;
        break;
      case "serveraliveinterval": {
        const sec = Number(val);
        if (Number.isInteger(sec) && sec > 0) current.serverAliveInterval = sec;
        break;
      }
      case "stricthostkeychecking":
        if (["yes", "no", "accept-new", "ask"].includes(val.toLowerCase())) {
          current.strictHostKeyChecking = val.toLowerCase() as StrictHostKeyMode;
        }
        break;
      case "compression":
        current.compression = val.toLowerCase() === "yes";
        break;
      case "localforward": {
        const parts = val.split(/\s+/);
        if (parts.length === 2) {
          current.forwards.push({ type: "local", spec: `${parts[0]}:${parts[1]}` });
        }
        break;
      }
      case "remoteforward": {
        const parts = val.split(/\s+/);
        if (parts.length === 2) {
          current.forwards.push({ type: "remote", spec: `${parts[0]}:${parts[1]}` });
        }
        break;
      }
      case "dynamicforward":
        current.forwards.push({ type: "dynamic", spec: val });
        break;
    }
  }

  commitCurrent();
  return discovered;
}
