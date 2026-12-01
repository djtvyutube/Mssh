import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { playConnectionPreflightAnimation } from "../ui/animations";
import { theme } from "../ui/theme";
import { checkKeyPermissions, fixKeyPermissions } from "./keyManager";
import { isDocker } from "./runtime";
import { getConfig, recordHostConnection } from "./store";
import { ConnectionDiagnosticResult, HandoffMode, HostProfile } from "./types";

let cachedSshVersion: string | null | undefined;

export function detectOpenSshVersion(): string | null {
  if (cachedSshVersion !== undefined) return cachedSshVersion;
  try {
    const res = spawnSync("ssh", ["-V"], {
      encoding: "utf8",
      timeout: 2500,
      windowsHide: true
    });
    const combined = ((res.stderr || "") + "\n" + (res.stdout || "")).trim();
    if (combined) {
      const firstLine = combined.split(/\r?\n/)[0].trim();
      const match = firstLine.match(/(OpenSSH[^\s,]*)/i);
      cachedSshVersion = match ? match[1] : firstLine.slice(0, 32);
      return cachedSshVersion;
    }
  } catch {
  }
  cachedSshVersion = null;
  return null;
}

export function resolveIdentityFilePath(identityFile?: string): string | undefined {
  if (!identityFile) return undefined;
  const trimmed = identityFile.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

/**
 * Inside Docker on Windows/macOS bind mounts, chmod 600 on host-mounted ~/.ssh
 * files may be ignored by the mount driver, causing OpenSSH to reject the key.
 * When that happens, stage a 0600 copy in /tmp so ssh -i succeeds while host
 * ~/.ssh remains mounted directly for config sync and key generation.
 */
export function stageDockerIdentityKeyIfNeeded(keyPath: string): string {
  if (!isDocker() || process.platform === "win32") return keyPath;
  try {
    if (!fs.existsSync(keyPath)) return keyPath;
    let stat = fs.statSync(keyPath);
    if ((stat.mode & 0o077) === 0) return keyPath;

    try {
      fs.chmodSync(keyPath, 0o600);
      stat = fs.statSync(keyPath);
      if ((stat.mode & 0o077) === 0) return keyPath;
    } catch {
      // Mount does not permit chmod; fall through to /tmp staging.
    }

    const stageDir = path.join(os.tmpdir(), "mssh-staged-keys");
    if (!fs.existsSync(stageDir)) {
      fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    }
    fs.chmodSync(stageDir, 0o700);

    const hash = crypto.createHash("sha256").update(keyPath).digest("hex").slice(0, 12);
    const safeBase = path.basename(keyPath).replace(/[^A-Za-z0-9._-]/g, "_");
    const stagedPath = path.join(stageDir, `${hash}-${safeBase}`);
    const content = fs.readFileSync(keyPath);
    fs.writeFileSync(stagedPath, content, { mode: 0o600 });
    fs.chmodSync(stagedPath, 0o600);
    return stagedPath;
  } catch {
    return keyPath;
  }
}

export function buildSshArgs(host: HostProfile, extraArgs: string[] = []): string[] {
  const args: string[] = [];

  if (host.port && host.port !== 22) {
    args.push("-p", String(host.port));
  }

  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  if (resolvedKey) {
    args.push("-i", stageDockerIdentityKeyIfNeeded(resolvedKey));
    args.push("-o", "IdentitiesOnly=yes");
  }

  if (host.proxyJump) {
    args.push("-J", host.proxyJump);
  }

  for (const fwd of host.forwards || []) {
    if (fwd.type === "local") {
      args.push("-L", fwd.spec);
    } else if (fwd.type === "remote") {
      args.push("-R", fwd.spec);
    } else if (fwd.type === "dynamic") {
      args.push("-D", fwd.spec);
    }
  }

  if (host.serverAliveInterval && host.serverAliveInterval > 0) {
    args.push("-o", `ServerAliveInterval=${host.serverAliveInterval}`);
    args.push("-o", "ServerAliveCountMax=3");
  }

  if (host.strictHostKeyChecking) {
    args.push("-o", `StrictHostKeyChecking=${host.strictHostKeyChecking}`);
  }

  if (host.compression) {
    args.push("-C");
  }

  if (host.requestTty) {
    args.push("-t");
  }

  if (Array.isArray(host.extraFlags)) {
    for (const flag of host.extraFlags) {
      if (flag && flag.trim()) {
        args.push(flag.trim());
      }
    }
  }

  for (const extra of extraArgs) {
    if (extra !== undefined && extra !== null && String(extra).length > 0) {
      args.push(String(extra));
    }
  }

  args.push(`${host.user}@${host.hostname}`);

  if (host.remoteCommand && host.remoteCommand.trim()) {
    args.push(host.remoteCommand.trim());
  }

  return args;
}

export function formatSshCommandForDisplay(host: HostProfile, extraArgs: string[] = []): string {
  const args = buildSshArgs(host, extraArgs);
  const quoted = args.map((arg) =>
    /[\s"'$&|;<>]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg
  );
  return `ssh ${quoted.join(" ")}`;
}

export function quotePosixArg(arg: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function quoteWindowsCmdArg(arg: string): string {
  if (/^[A-Za-z0-9_./:\\@=-]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

export function formatPosixHandoffCommand(args: string[]): string {
  return ["ssh", ...args.map(quotePosixArg)].join(" ");
}

export function formatWindowsCmdHandoffCommand(args: string[]): string {
  return ["ssh", ...args.map(quoteWindowsCmdArg)].join(" ");
}

function probeTcpPort(
  host: string,
  port: number,
  timeoutMs: number
): Promise<{ reachable: boolean; latencyMs?: number; error?: string }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (reachable: boolean, latencyMs?: number, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs, error });
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => {
      finish(true, Date.now() - start);
    });
    socket.once("timeout", () => {
      finish(false, undefined, `TCP connection timed out after ${timeoutMs}ms`);
    });
    socket.once("error", (err) => {
      finish(false, undefined, err.message);
    });

    socket.connect(port, host);
  });
}

export async function testHostConnection(
  host: HostProfile,
  timeoutMs = 4000
): Promise<ConnectionDiagnosticResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sshVersion = detectOpenSshVersion();
  const sshBinaryFound = Boolean(sshVersion);
  if (!sshBinaryFound) {
    errors.push("OpenSSH client ('ssh') not found in PATH.");
  }

  let dnsResolved = false;
  let resolvedIp: string | undefined;
  try {
    const lookupRes = await dns.promises.lookup(host.hostname);
    dnsResolved = true;
    resolvedIp = lookupRes.address;
  } catch (err) {
    errors.push(`DNS lookup failed for '${host.hostname}': ${(err as Error).message}`);
  }

  let tcpReachable = false;
  let latencyMs: number | undefined;
  if (dnsResolved) {
    const probe = await probeTcpPort(resolvedIp || host.hostname, host.port, timeoutMs);
    tcpReachable = probe.reachable;
    latencyMs = probe.latencyMs;
    if (!probe.reachable && probe.error) {
      if (host.proxyJump) {
        warnings.push(
          `Direct TCP probe to ${host.hostname}:${host.port} failed (${probe.error}), but ProxyJump '${host.proxyJump}' is configured.`
        );
      } else {
        errors.push(`TCP port ${host.port} unreachable on ${host.hostname}: ${probe.error}`);
      }
    }
  }

  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  let keyExists = true;
  let keyPermissionsOk = true;

  if (resolvedKey) {
    keyExists = fs.existsSync(resolvedKey);
    if (!keyExists) {
      errors.push(`Configured IdentityFile does not exist: ${resolvedKey}`);
      keyPermissionsOk = false;
    } else {
      const perm = checkKeyPermissions(resolvedKey);
      keyPermissionsOk = perm.secure;
      if (!perm.secure) {
        warnings.push(
          `Key permissions on '${resolvedKey}' (${perm.detail}) are too open. Run 'mssh key fix' to repair.`
        );
      }
    }
  }

  return {
    alias: host.alias,
    hostname: host.hostname,
    port: host.port,
    dnsResolved,
    resolvedIp,
    tcpReachable,
    latencyMs,
    keyPath: resolvedKey,
    keyExists,
    keyPermissionsOk,
    sshBinaryFound,
    sshVersion: sshVersion || undefined,
    resolvedCommand: formatSshCommandForDisplay(host),
    errors,
    warnings
  };
}

function commandExists(cmd: string): boolean {
  try {
    const checker = process.platform === "win32" ? "where" : "which";
    const res = spawnSync(checker, [cmd], {
      stdio: "ignore",
      windowsHide: true
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

export function launchInNewTerminalWindow(
  host: HostProfile,
  extraArgs: string[] = []
): { launched: boolean; method: string; error?: string } {
  const sshArgs = buildSshArgs(host, extraArgs);
  const title = `MSSH // ${host.alias} (${host.user}@${host.hostname})`;

  if (isDocker()) {
    return { launched: false, method: "none", error: "No terminal window is available inside Docker." };
  }

  try {
    if (process.platform === "win32") {
      if (commandExists("wt.exe")) {
        const child = spawn(
          "wt.exe",
          ["new-tab", "--title", title, "ssh.exe", ...sshArgs],
          {
            detached: true,
            stdio: "ignore",
            windowsHide: false
          }
        );
        child.unref();
        return { launched: true, method: "Windows Terminal (wt.exe)" };
      }

      const cmdStr = formatWindowsCmdHandoffCommand(sshArgs);
      const child = spawn("cmd.exe", ["/c", "start", title, "cmd.exe", "/k", cmdStr], {
        detached: true,
        stdio: "ignore",
        windowsHide: false
      });
      child.unref();
      return { launched: true, method: "Windows Console (cmd.exe /c start)" };
    }

    if (process.env.TMUX && commandExists("tmux")) {
      const child = spawn("tmux", ["new-window", "-n", `mssh:${host.alias}`, "ssh", ...sshArgs], {
        detached: true,
        stdio: "ignore"
      });
      child.unref();
      return { launched: true, method: "tmux new-window" };
    }

    const candidates: Array<{ bin: string; buildArgs: (args: string[]) => string[] }> = [
      { bin: process.env.TERMINAL || "", buildArgs: (a) => ["-e", "ssh", ...a] },
      { bin: "x-terminal-emulator", buildArgs: (a) => ["-e", "ssh", ...a] },
      { bin: "gnome-terminal", buildArgs: (a) => ["--", "ssh", ...a] },
      { bin: "konsole", buildArgs: (a) => ["-e", "ssh", ...a] },
      { bin: "xfce4-terminal", buildArgs: (a) => ["-x", "ssh", ...a] },
      { bin: "kitty", buildArgs: (a) => ["ssh", ...a] },
      { bin: "alacritty", buildArgs: (a) => ["-T", title, "-e", "ssh", ...a] },
      { bin: "xterm", buildArgs: (a) => ["-T", title, "-e", "ssh", ...a] }
    ];

    for (const candidate of candidates) {
      if (!candidate.bin) continue;
      if (commandExists(candidate.bin)) {
        const child = spawn(candidate.bin, candidate.buildArgs(sshArgs), {
          detached: true,
          stdio: "ignore"
        });
        child.unref();
        return { launched: true, method: candidate.bin };
      }
    }

    return {
      launched: false,
      method: "none",
      error: "No supported GUI terminal emulator or tmux session detected."
    };
  } catch (err) {
    return {
      launched: false,
      method: "error",
      error: (err as Error).message
    };
  }
}

export interface ConnectHandoffOptions {
  mode?: HandoffMode;
  extraArgs?: string[];
  skipAnimation?: boolean;
}

export async function executeConnectionHandoff(
  host: HostProfile,
  options: ConnectHandoffOptions = {}
): Promise<never> {
  const cfg = getConfig();
  const mode: HandoffMode = options.mode || cfg.handoffMode || "inline";
  const extraArgs = options.extraArgs || [];

  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  if (resolvedKey && fs.existsSync(resolvedKey)) {
    const perm = checkKeyPermissions(resolvedKey);
    if (!perm.secure) {
      fixKeyPermissions(resolvedKey);
    }
  }

  recordHostConnection(host.alias);

  const animMode = options.skipAnimation ? "off" : cfg.animations;
  await playConnectionPreflightAnimation(
    host.alias,
    `${host.user}@${host.hostname}:${host.port}`,
    cfg.lang,
    animMode
  );

  if (mode === "window" && !isDocker()) {
    const res = launchInNewTerminalWindow(host, extraArgs);
    if (res.launched) {
      process.stdout.write(
        `${theme.okTag()} Launched detached session via ${theme.accent(res.method)}. Exiting MSSH.\n`
      );
      process.exit(0);
    }
    process.stdout.write(
      `${theme.warnTag()} Could not spawn detached window (${res.error}). Falling back to inline handoff.\n`
    );
  }

  const sshArgs = buildSshArgs(host, extraArgs);
  const handoffFile = process.env.MSSH_HANDOFF_FILE;
  const handoffFormat = process.env.MSSH_HANDOFF_FORMAT || (process.platform === "win32" ? "cmd" : "posix");

  if (handoffFile) {
    const cmdLine =
      handoffFormat === "cmd"
        ? formatWindowsCmdHandoffCommand(sshArgs)
        : formatPosixHandoffCommand(sshArgs);
    fs.writeFileSync(handoffFile, cmdLine + "\n", { encoding: "utf8", mode: 0o600 });
    process.exit(0);
  }

  process.removeAllListeners("SIGINT");
  process.on("SIGINT", () => {
  });

  const res = spawnSync("ssh", sshArgs, {
    stdio: "inherit"
  });

  process.exit(res.status ?? 0);
}

export function buildSftpArgs(host: HostProfile): string[] {
  const args: string[] = [];
  if (host.port && host.port !== 22) {
    args.push("-P", String(host.port));
  }
  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  if (resolvedKey) {
    args.push("-i", stageDockerIdentityKeyIfNeeded(resolvedKey));
    args.push("-o", "IdentitiesOnly=yes");
  }
  if (host.proxyJump) {
    args.push("-J", host.proxyJump);
  }
  if (host.compression) {
    args.push("-C");
  }
  args.push(`${host.user}@${host.hostname}`);
  return args;
}

export async function executeSftpHandoff(host: HostProfile): Promise<never> {
  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  if (resolvedKey && fs.existsSync(resolvedKey)) {
    const perm = checkKeyPermissions(resolvedKey);
    if (!perm.secure) {
      fixKeyPermissions(resolvedKey);
    }
  }

  recordHostConnection(host.alias);
  const sftpArgs = buildSftpArgs(host);
  const handoffFile = process.env.MSSH_HANDOFF_FILE;
  const handoffFormat =
    process.env.MSSH_HANDOFF_FORMAT || (process.platform === "win32" ? "cmd" : "posix");

  process.stdout.write(
    `${theme.execTag()} Opening SFTP session to ${theme.accentBold(host.alias)} (${host.user}@${host.hostname}:${host.port})...\n`
  );

  if (handoffFile) {
    const cmdLine =
      handoffFormat === "cmd"
        ? ["sftp", ...sftpArgs.map(quoteWindowsCmdArg)].join(" ")
        : ["sftp", ...sftpArgs.map(quotePosixArg)].join(" ");
    fs.writeFileSync(handoffFile, cmdLine + "\n", { encoding: "utf8", mode: 0o600 });
    process.exit(0);
  }

  process.removeAllListeners("SIGINT");
  process.on("SIGINT", () => {});
  const res = spawnSync("sftp", sftpArgs, { stdio: "inherit" });
  process.exit(res.status ?? 0);
}

export interface RemoteCommandExecResult {
  alias: string;
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

export function executeRemoteCommandViaSsh(
  host: HostProfile,
  command: string,
  timeoutMs?: number
): RemoteCommandExecResult {
  const cfg = getConfig();
  if (!cfg.mcpPolicy.allowRemoteExec || host.allowMcpExec === false) {
    throw new Error(
      `Remote execution via MCP is disabled for host '${host.alias}'. Enable with 'mssh config set mcpAllowRemoteExec true' or 'mssh edit ${host.alias} --mcp-exec true'.`
    );
  }

  const normalizedCmd = command.trim();
  for (const pattern of cfg.mcpPolicy.blockedPatterns || []) {
    if (pattern && normalizedCmd.toLowerCase().includes(pattern.toLowerCase())) {
      throw new Error(
        `Command blocked by MSSH security policy (matched restricted pattern: '${pattern}').`
      );
    }
  }

  const resolvedKey = resolveIdentityFilePath(host.identityFile);
  if (resolvedKey && fs.existsSync(resolvedKey)) {
    const perm = checkKeyPermissions(resolvedKey);
    if (!perm.secure) {
      fixKeyPermissions(resolvedKey);
    }
  }

  const effectiveTimeout = timeoutMs || cfg.mcpPolicy.commandTimeoutMs || 30000;
  const sshArgs = buildSshArgs(host, [
    "-o",
    "BatchMode=yes",
    "-o",
    `ConnectTimeout=${cfg.connectTimeoutSec || 10}`
  ]);
  if (host.remoteCommand && host.remoteCommand.trim()) {
    sshArgs[sshArgs.length - 1] = normalizedCmd;
  } else {
    sshArgs.push(normalizedCmd);
  }

  const start = Date.now();
  const res = spawnSync("ssh", sshArgs, {
    encoding: "utf8",
    timeout: effectiveTimeout,
    windowsHide: true
  });

  const timedOut = Boolean(res.error && (res.error as NodeJS.ErrnoException).code === "ETIMEDOUT");
  return {
    alias: host.alias,
    command: normalizedCmd,
    exitCode: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || (res.error ? res.error.message : ""),
    timedOut,
    durationMs: Date.now() - start
  };
}
