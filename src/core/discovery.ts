import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDefaultSshDir, parseSshConfigFile } from "./sshConfigSync";
import { getConfig, loadAllHosts, upsertHost } from "./store";
import { DiscoveredSshConnection } from "./types";

function makeSafeAlias(hostname: string, user?: string, port?: number): string {
  const cleanHost = hostname
    .replace(/^\[|\]$/g, "")
    .replace(/[^A-Za-z0-9._-]/g, "-");
  if (port && port !== 22) {
    return `${cleanHost}-${port}`;
  }
  if (user && user !== "root" && !cleanHost.includes(user)) {
    return `${user}-${cleanHost}`;
  }
  return cleanHost;
}

/**
 * Parses a shell command line for `ssh ...` invocations and extracts connection details.
 */
export function parseSshCommandFromHistoryLine(
  rawLine: string,
  defaultUser: string
): DiscoveredSshConnection | null {
  let line = rawLine.trim();
  if (!line) return null;

  // Strip zsh history prefix ": 1700000000:0;" or fish "- cmd: "
  if (line.startsWith(": ") && line.includes(";")) {
    line = line.slice(line.indexOf(";") + 1).trim();
  } else if (line.startsWith("- cmd:")) {
    line = line.slice(6).trim();
  }

  // Must start with ssh or sudo ssh
  if (!/^(?:sudo\s+)?ssh(?:\.exe)?\s+/i.test(line)) {
    return null;
  }

  const tokens = line
    .replace(/^(?:sudo\s+)?ssh(?:\.exe)?\s+/i, "")
    .match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g);
  if (!tokens || tokens.length === 0) return null;

  let port = 22;
  let user = defaultUser;
  let identityFile: string | undefined;
  let proxyJump: string | undefined;
  let targetHost: string | undefined;

  const flagsWithArg = new Set([
    "-p",
    "-l",
    "-i",
    "-J",
    "-L",
    "-R",
    "-D",
    "-o",
    "-F",
    "-b",
    "-c",
    "-E",
    "-e",
    "-I",
    "-m",
    "-O",
    "-Q",
    "-S",
    "-W",
    "-w"
  ]);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i].replace(/^['"]|['"]$/g, "");
    if (!tok) continue;

    if (tok === "-p" && tokens[i + 1]) {
      const p = Number(tokens[++i].replace(/^['"]|['"]$/g, ""));
      if (Number.isInteger(p) && p > 0 && p <= 65535) port = p;
      continue;
    }
    if (tok === "-l" && tokens[i + 1]) {
      user = tokens[++i].replace(/^['"]|['"]$/g, "");
      continue;
    }
    if (tok === "-i" && tokens[i + 1]) {
      identityFile = tokens[++i].replace(/^['"]|['"]$/g, "");
      continue;
    }
    if (tok === "-J" && tokens[i + 1]) {
      proxyJump = tokens[++i].replace(/^['"]|['"]$/g, "");
      continue;
    }
    if (flagsWithArg.has(tok)) {
      i++;
      continue;
    }
    if (tok.startsWith("-p") && tok.length > 2) {
      const p = Number(tok.slice(2));
      if (Number.isInteger(p) && p > 0 && p <= 65535) port = p;
      continue;
    }
    if (tok.startsWith("-")) {
      continue;
    }

    if (!targetHost) {
      targetHost = tok;
      break;
    }
  }

  if (!targetHost) return null;

  // Ignore git@github.com / git@gitlab.com test commands
  if (
    targetHost.toLowerCase().includes("github.com") ||
    targetHost.toLowerCase().includes("gitlab.com") ||
    targetHost.toLowerCase().includes("bitbucket.org")
  ) {
    return null;
  }

  let hostname = targetHost;
  if (targetHost.includes("@")) {
    const [u, h] = targetHost.split("@");
    if (u && h) {
      user = u;
      hostname = h;
    }
  }

  // Handle user@host:port shorthand if present
  if (hostname.includes(":") && !hostname.startsWith("[")) {
    const [h, pStr] = hostname.split(":");
    const p = Number(pStr);
    if (h && Number.isInteger(p) && p > 0 && p <= 65535) {
      hostname = h;
      port = p;
    }
  }

  if (!hostname || /[;&|`$<>\\]/.test(hostname) || hostname === "localhost") {
    return null;
  }

  return {
    alias: makeSafeAlias(hostname, user, port),
    hostname,
    user,
    port,
    identityFile,
    proxyJump,
    source: "shell-history"
  };
}

function scanShellHistoryFiles(defaultUser: string): DiscoveredSshConnection[] {
  const home = os.homedir();
  const candidates: string[] = [
    path.join(home, ".bash_history"),
    path.join(home, ".zsh_history"),
    path.join(home, ".local", "share", "fish", "fish_history"),
    path.join(home, ".ash_history"),
    path.join(home, ".sh_history")
  ];

  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    candidates.push(
      path.join(
        appData,
        "Microsoft",
        "Windows",
        "PowerShell",
        "PSReadLine",
        "ConsoleHost_history.txt"
      )
    );
  }

  const found: DiscoveredSshConnection[] = [];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const content = fs.readFileSync(file, "utf8");
      const lines = content.split(/\r?\n/);
      for (const line of lines) {
        const parsed = parseSshCommandFromHistoryLine(line, defaultUser);
        if (parsed) {
          found.push(parsed);
        }
      }
    } catch {
      // Ignore unreadable history file
    }
  }
  return found;
}

function scanKnownHostsFile(defaultUser: string): DiscoveredSshConnection[] {
  const knownHostsPath = path.join(getDefaultSshDir(), "known_hosts");
  if (!fs.existsSync(knownHostsPath)) return [];

  const found: DiscoveredSshConnection[] = [];
  try {
    const content = fs.readFileSync(knownHostsPath, "utf8");
    const lines = content.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("|1|") || line.startsWith("@")) {
        continue;
      }
      const hostField = line.split(/\s+/)[0];
      if (!hostField) continue;

      const firstHost = hostField.split(",")[0].trim();
      if (!firstHost || firstHost.includes("*") || firstHost.includes("?")) continue;

      let hostname = firstHost;
      let port = 22;

      const bracketMatch = firstHost.match(/^\[([^\]]+)\]:(\d+)$/);
      if (bracketMatch) {
        hostname = bracketMatch[1];
        port = Number(bracketMatch[2]) || 22;
      }

      const lower = hostname.toLowerCase();
      if (
        lower.includes("github.com") ||
        lower.includes("gitlab.com") ||
        lower.includes("bitbucket.org") ||
        lower === "localhost" ||
        lower === "127.0.0.1"
      ) {
        continue;
      }

      found.push({
        alias: makeSafeAlias(hostname, defaultUser, port),
        hostname,
        user: defaultUser,
        port,
        source: "known-hosts"
      });
    }
  } catch {
    // Ignore error
  }
  return found;
}

function scanWindowsPuttySessions(defaultUser: string): DiscoveredSshConnection[] {
  if (process.platform !== "win32") return [];
  const found: DiscoveredSshConnection[] = [];
  try {
    const res = spawnSync(
      "reg",
      ["query", "HKCU\\Software\\SimonTatham\\PuTTY\\Sessions", "/s"],
      { encoding: "utf8", timeout: 3000, windowsHide: true }
    );
    if (res.status !== 0 || !res.stdout) return [];

    const blocks = res.stdout.split(/\r?\n\r?\n/);
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim());
      const header = lines.find((l) =>
        l.startsWith("HKEY_CURRENT_USER\\Software\\SimonTatham\\PuTTY\\Sessions\\")
      );
      if (!header) continue;
      const rawSessionName = decodeURIComponent(
        header.slice("HKEY_CURRENT_USER\\Software\\SimonTatham\\PuTTY\\Sessions\\".length)
      );
      if (!rawSessionName || rawSessionName === "Default Settings") continue;

      let hostname = "";
      let user = defaultUser;
      let port = 22;
      for (const l of lines) {
        const m = l.match(/^([A-Za-z0-9_]+)\s+REG_[A-Z]+\s+(.*)$/);
        if (!m) continue;
        const k = m[1];
        const v = m[2].trim();
        if (k === "HostName" && v) hostname = v;
        if (k === "UserName" && v) user = v;
        if (k === "PortNumber" && v) {
          const parsedPort = parseInt(v, 16);
          if (parsedPort > 0 && parsedPort <= 65535) port = parsedPort;
        }
      }
      if (hostname) {
        found.push({
          alias: rawSessionName.replace(/\s+/g, "-"),
          hostname,
          user,
          port,
          source: "putty"
        });
      }
    }
  } catch {
    // Ignore if reg query fails or PuTTY is not installed
  }
  return found;
}

/**
 * Scans all available local sources (~/.ssh/config, shell histories, ~/.ssh/known_hosts, PuTTY)
 * and returns a deduplicated list of previous SSH connections.
 */
export function discoverAllPreviousSshConnections(): DiscoveredSshConnection[] {
  const cfg = getConfig();
  const defaultUser = cfg.defaultUser || "root";

  const results: DiscoveredSshConnection[] = [];
  const seenKeys = new Set<string>();

  const addCandidate = (c: DiscoveredSshConnection) => {
    const key = `${c.user}@${c.hostname.toLowerCase()}:${c.port}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(c);
  };

  // 1. ~/.ssh/config (highest fidelity)
  for (const h of parseSshConfigFile()) {
    addCandidate({
      alias: h.alias,
      hostname: h.hostname,
      user: h.user || defaultUser,
      port: h.port || 22,
      identityFile: h.identityFile,
      proxyJump: h.proxyJump,
      source: "ssh-config"
    });
  }

  // 2. Windows PuTTY sessions
  for (const p of scanWindowsPuttySessions(defaultUser)) {
    addCandidate(p);
  }

  // 3. Shell history (PowerShell, Bash, Zsh, Fish)
  for (const s of scanShellHistoryFiles(defaultUser)) {
    addCandidate(s);
  }

  // 4. ~/.ssh/known_hosts
  for (const k of scanKnownHostsFile(defaultUser)) {
    addCandidate(k);
  }

  return results;
}

/**
 * Imports discovered previous SSH connections into MSSH without overwriting existing aliases.
 */
export function importDiscoveredConnections(
  connections?: DiscoveredSshConnection[]
): { imported: number; totalDiscovered: number; items: DiscoveredSshConnection[] } {
  const list = connections || discoverAllPreviousSshConnections();
  const existing = loadAllHosts();
  const existingTargets = new Set(
    existing.map((h) => `${h.user}@${h.hostname.toLowerCase()}:${h.port}`)
  );
  const existingAliases = new Set(existing.map((h) => h.alias.toLowerCase()));

  let imported = 0;
  const importedItems: DiscoveredSshConnection[] = [];

  for (const item of list) {
    const targetKey = `${item.user}@${item.hostname.toLowerCase()}:${item.port}`;
    if (existingTargets.has(targetKey)) continue;

    let alias = item.alias;
    let suffix = 2;
    while (existingAliases.has(alias.toLowerCase())) {
      alias = `${item.alias}-${suffix++}`;
    }

    try {
      upsertHost({
        alias,
        hostname: item.hostname,
        user: item.user,
        port: item.port,
        identityFile: item.identityFile,
        proxyJump: item.proxyJump,
        group: "IMPORTED",
        tags: [item.source]
      });
      existingTargets.add(targetKey);
      existingAliases.add(alias.toLowerCase());
      imported++;
      importedItems.push({ ...item, alias });
    } catch {
      // Skip invalid host entry
    }
  }

  return {
    imported,
    totalDiscovered: list.length,
    items: importedItems
  };
}
