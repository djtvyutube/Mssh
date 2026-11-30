import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectDefaultLanguage } from "../i18n";
import { syncToSshConfig } from "./sshConfigSync";
import { HostProfile, MsshConfig, PortForwardRule } from "./types";

export const MSSH_VERSION = "1.0.2";

export function getMsshHome(): string {
  return process.env.MSSH_HOME || path.join(os.homedir(), ".mssh");
}

export function getConfigPath(): string {
  return path.join(getMsshHome(), "config.json");
}

export function getHostsPath(): string {
  return path.join(getMsshHome(), "hosts.json");
}

function ensureMsshDir(): void {
  const dir = getMsshHome();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureMsshDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(data, null, 2) + "\n";
  fs.writeFileSync(tmpPath, payload, { encoding: "utf8", mode: 0o600 });
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
  }
}

export function getDefaultConfig(): MsshConfig {
  const defaultUser = process.env.USER || process.env.USERNAME || "root";
  return {
    version: 1,
    lang: detectDefaultLanguage(),
    animations: "on",
    handoffMode: "inline",
    autoSyncSshConfig: true,
    defaultUser,
    defaultPort: 22,
    connectTimeoutSec: 10,
    firstRunCompleted: false,
    autoCheckUpdates: true,
    mcpPolicy: {
      allowRemoteExec: true,
      commandTimeoutMs: 30000,
      blockedPatterns: [
        "rm -rf /",
        "mkfs.",
        "dd if=/dev/zero",
        ":(){:|:&};:",
        "shutdown -h",
        "reboot -f"
      ]
    }
  };
}

export function getConfig(): MsshConfig {
  ensureMsshDir();
  const cfgPath = getConfigPath();
  const defaults = getDefaultConfig();
  if (!fs.existsSync(cfgPath)) {
    atomicWriteJson(cfgPath, defaults);
    return defaults;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as Partial<MsshConfig>;
    return {
      ...defaults,
      ...raw,
      mcpPolicy: {
        ...defaults.mcpPolicy,
        ...(raw.mcpPolicy || {})
      }
    };
  } catch {
    return defaults;
  }
}

export function updateConfig(patch: Partial<MsshConfig>): MsshConfig {
  const current = getConfig();
  const updated: MsshConfig = {
    ...current,
    ...patch,
    mcpPolicy: {
      ...current.mcpPolicy,
      ...(patch.mcpPolicy || {})
    }
  };
  atomicWriteJson(getConfigPath(), updated);
  return updated;
}

export function loadAllHosts(): HostProfile[] {
  ensureMsshDir();
  const hostsPath = getHostsPath();
  if (!fs.existsSync(hostsPath)) {
    atomicWriteJson(hostsPath, []);
    return [];
  }
  try {
    const raw = JSON.parse(fs.readFileSync(hostsPath, "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeHostProfile);
  } catch {
    return [];
  }
}

export function saveAllHosts(hosts: HostProfile[]): void {
  const sorted = [...hosts].sort((a, b) => {
    const pinA = a.pinned ? 1 : 0;
    const pinB = b.pinned ? 1 : 0;
    if (pinA !== pinB) return pinB - pinA;
    return a.alias.localeCompare(b.alias);
  });
  atomicWriteJson(getHostsPath(), sorted);
  const cfg = getConfig();
  if (cfg.autoSyncSshConfig && !process.env.MSSH_SKIP_SSH_CONFIG_SYNC) {
    try {
      syncToSshConfig(sorted);
    } catch {
      // Non-fatal if ~/.ssh/config is read-only
    }
  }
}

export function normalizeAlias(alias: string): string {
  const cleaned = alias.trim().replace(/\s+/g, "-");
  if (!cleaned || /[;&|`$<>\\]/.test(cleaned)) {
    throw new Error(`Invalid host alias: '${alias}'`);
  }
  return cleaned;
}

export function validateHostname(hostname: string): string {
  const cleaned = hostname.trim();
  if (!cleaned || /[\s;&|`$<>\\]/.test(cleaned) || cleaned.startsWith("-")) {
    throw new Error(`Invalid hostname or IP address: '${hostname}'`);
  }
  return cleaned;
}

export function normalizeHostProfile(input: Partial<HostProfile> & { alias: string; hostname: string }): HostProfile {
  const cfg = getConfig();
  const now = new Date().toISOString();
  const alias = normalizeAlias(input.alias);
  const hostname = validateHostname(input.hostname);
  const port = Number(input.port ?? cfg.defaultPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid SSH port: ${input.port}`);
  }
  const user = (input.user ?? cfg.defaultUser).trim() || "root";
  if (/[\s;&|`$<>\\]/.test(user) || user.startsWith("-")) {
    throw new Error(`Invalid SSH username: '${user}'`);
  }

  const forwards: PortForwardRule[] = Array.isArray(input.forwards)
    ? input.forwards.filter(
        (f): f is PortForwardRule =>
          Boolean(f) &&
          (f.type === "local" || f.type === "remote" || f.type === "dynamic") &&
          typeof f.spec === "string" &&
          f.spec.trim().length > 0
      )
    : [];

  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];

  return {
    alias,
    hostname,
    user,
    port,
    identityFile: input.identityFile?.trim() || undefined,
    proxyJump: input.proxyJump?.trim() || undefined,
    forwards,
    serverAliveInterval:
      typeof input.serverAliveInterval === "number" && input.serverAliveInterval > 0
        ? input.serverAliveInterval
        : 60,
    strictHostKeyChecking: input.strictHostKeyChecking || undefined,
    compression: Boolean(input.compression),
    requestTty: Boolean(input.requestTty),
    remoteCommand: input.remoteCommand?.trim() || undefined,
    extraFlags: Array.isArray(input.extraFlags) ? input.extraFlags.filter(Boolean) : undefined,
    group: (input.group || "DEFAULT").trim().toUpperCase(),
    tags,
    description: input.description?.trim() || undefined,
    pinned: Boolean(input.pinned),
    allowMcpExec: input.allowMcpExec !== undefined ? Boolean(input.allowMcpExec) : true,
    createdAt: input.createdAt || now,
    updatedAt: now,
    lastConnectedAt: input.lastConnectedAt || undefined,
    connectionCount: typeof input.connectionCount === "number" ? input.connectionCount : 0
  };
}

export interface HostFilterOptions {
  group?: string;
  tag?: string;
  query?: string;
}

export function listHosts(filter?: HostFilterOptions): HostProfile[] {
  let hosts = loadAllHosts();
  if (!filter) return hosts;

  if (filter.group && filter.group.toUpperCase() !== "ALL") {
    const g = filter.group.toUpperCase();
    hosts = hosts.filter((h) => h.group.toUpperCase() === g);
  }
  if (filter.tag) {
    const tLower = filter.tag.toLowerCase();
    hosts = hosts.filter((h) => h.tags.some((tag) => tag.toLowerCase() === tLower));
  }
  if (filter.query && filter.query.trim()) {
    const q = filter.query.trim().toLowerCase();
    hosts = hosts.filter(
      (h) =>
        h.alias.toLowerCase().includes(q) ||
        h.hostname.toLowerCase().includes(q) ||
        h.user.toLowerCase().includes(q) ||
        h.group.toLowerCase().includes(q) ||
        (h.description && h.description.toLowerCase().includes(q)) ||
        h.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  }
  return hosts;
}

export function getHost(alias: string): HostProfile | undefined {
  const hosts = loadAllHosts();
  const exact = hosts.find((h) => h.alias === alias);
  if (exact) return exact;
  const lower = alias.toLowerCase();
  return hosts.find((h) => h.alias.toLowerCase() === lower);
}

export function findBestMatchingHost(query: string): HostProfile | undefined {
  const exact = getHost(query);
  if (exact) return exact;
  const hosts = loadAllHosts();
  const q = query.toLowerCase();
  const prefixMatch = hosts.filter((h) => h.alias.toLowerCase().startsWith(q));
  if (prefixMatch.length === 1) return prefixMatch[0];
  const containsMatch = hosts.filter(
    (h) => h.alias.toLowerCase().includes(q) || h.hostname.toLowerCase() === q
  );
  if (containsMatch.length === 1) return containsMatch[0];
  return undefined;
}

export function upsertHost(
  input: Partial<HostProfile> & { alias: string; hostname: string }
): { profile: HostProfile; created: boolean } {
  const hosts = loadAllHosts();
  const existingIdx = hosts.findIndex(
    (h) => h.alias.toLowerCase() === input.alias.trim().toLowerCase()
  );

  if (existingIdx >= 0) {
    const existing = hosts[existingIdx];
    const merged = normalizeHostProfile({
      ...existing,
      ...input,
      createdAt: existing.createdAt,
      connectionCount: input.connectionCount ?? existing.connectionCount,
      lastConnectedAt: input.lastConnectedAt ?? existing.lastConnectedAt
    });
    hosts[existingIdx] = merged;
    saveAllHosts(hosts);
    return { profile: merged, created: false };
  }

  const createdProfile = normalizeHostProfile(input);
  hosts.push(createdProfile);
  saveAllHosts(hosts);
  return { profile: createdProfile, created: true };
}

export function removeHost(alias: string): boolean {
  const hosts = loadAllHosts();
  const filtered = hosts.filter((h) => h.alias.toLowerCase() !== alias.trim().toLowerCase());
  if (filtered.length === hosts.length) return false;
  saveAllHosts(filtered);
  return true;
}

export function recordHostConnection(alias: string): void {
  const hosts = loadAllHosts();
  const target = hosts.find((h) => h.alias.toLowerCase() === alias.toLowerCase());
  if (!target) return;
  target.lastConnectedAt = new Date().toISOString();
  target.connectionCount = (target.connectionCount || 0) + 1;
  saveAllHosts(hosts);
}

export function togglePinHost(alias: string): boolean {
  const hosts = loadAllHosts();
  const target = hosts.find((h) => h.alias.toLowerCase() === alias.toLowerCase());
  if (!target) return false;
  target.pinned = !target.pinned;
  saveAllHosts(hosts);
  return Boolean(target.pinned);
}

export interface PortableBackupBundle {
  format: "mssh-backup-v1";
  encrypted: boolean;
  exportedAt: string;
  salt?: string;
  iv?: string;
  authTag?: string;
  payload: string | { hosts: HostProfile[]; config: MsshConfig };
}

export function exportProfilesToFile(filePath: string, passphrase?: string): number {
  const hosts = loadAllHosts();
  const config = getConfig();
  const plainObj = { hosts, config };

  let bundle: PortableBackupBundle;
  if (passphrase && passphrase.length > 0) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, "sha256");
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encryptedBuf = Buffer.concat([
      cipher.update(JSON.stringify(plainObj), "utf8"),
      cipher.final()
    ]);
    const authTag = cipher.getAuthTag();
    bundle = {
      format: "mssh-backup-v1",
      encrypted: true,
      exportedAt: new Date().toISOString(),
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      payload: encryptedBuf.toString("base64")
    };
  } else {
    bundle = {
      format: "mssh-backup-v1",
      encrypted: false,
      exportedAt: new Date().toISOString(),
      payload: plainObj
    };
  }

  fs.writeFileSync(filePath, JSON.stringify(bundle, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600
  });
  return hosts.length;
}

export function importProfilesFromFile(filePath: string, passphrase?: string): number {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as PortableBackupBundle;
  if (raw.format !== "mssh-backup-v1") {
    throw new Error("Invalid MSSH backup file format.");
  }

  let data: { hosts: HostProfile[]; config?: MsshConfig };
  if (raw.encrypted) {
    if (!passphrase) {
      throw new Error("Backup file is encrypted. Provide a passphrase with --passphrase.");
    }
    const salt = Buffer.from(raw.salt || "", "base64");
    const iv = Buffer.from(raw.iv || "", "base64");
    const authTag = Buffer.from(raw.authTag || "", "base64");
    const ciphertext = Buffer.from(String(raw.payload), "base64");
    const key = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, "sha256");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      "utf8"
    );
    data = JSON.parse(decrypted);
  } else {
    data = raw.payload as { hosts: HostProfile[]; config?: MsshConfig };
  }

  if (!Array.isArray(data.hosts)) {
    throw new Error("Backup payload does not contain a valid hosts array.");
  }

  let count = 0;
  for (const h of data.hosts) {
    if (h && h.alias && h.hostname) {
      upsertHost(h);
      count++;
    }
  }
  return count;
}
