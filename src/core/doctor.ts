import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { theme } from "../ui/theme";
import { detectOpenSshVersion } from "./connector";
import { discoverSshKeys } from "./keyManager";
import { isDocker, isDockerWrapperActive } from "./runtime";
import { getDefaultSshDir, getSshConfigPath } from "./sshConfigSync";
import { getConfigPath, getHostsPath, getMsshHome, loadAllHosts } from "./store";

export interface DoctorCheckItem {
  name: string;
  status: "OK" | "WARN" | "ERR";
  detail: string;
}

export function runDoctorChecks(): DoctorCheckItem[] {
  const checks: DoctorCheckItem[] = [];

  checks.push({
    name: "Operating System",
    status: "OK",
    detail: `${os.type()} ${os.release()} (${os.arch()}) - Node ${process.version}`
  });

  const sshVer = detectOpenSshVersion();
  checks.push({
    name: "OpenSSH Client (ssh)",
    status: sshVer ? "OK" : "ERR",
    detail: sshVer ? `${sshVer} available in PATH` : "Missing 'ssh' binary in system PATH"
  });

  let keygenAvailable = false;
  try {
    const res = spawnSync("ssh-keygen", ["-?"], { encoding: "utf8", windowsHide: true });
    keygenAvailable = Boolean(res.stdout || res.stderr);
  } catch {
    keygenAvailable = false;
  }
  checks.push({
    name: "OpenSSH Keygen (ssh-keygen)",
    status: keygenAvailable ? "OK" : "WARN",
    detail: keygenAvailable ? "Available in PATH" : "Missing 'ssh-keygen' binary in system PATH"
  });

  checks.push({
    name: "Runtime",
    status: "OK",
    detail: isDockerWrapperActive()
      ? "Docker container (host wrapper active; 'mssh update' rebuilds image)"
      : isDocker()
        ? "Docker container (raw mode; rebuild image on host to update)"
        : "Native"
  });

  const handoffActive = Boolean(process.env.MSSH_HANDOFF_FILE);
  checks.push({
    name: "Direct SSH Handoff Wrapper",
    status: handoffActive ? "OK" : "WARN",
    detail: handoffActive
      ? `Active (${process.env.MSSH_HANDOFF_FORMAT || "native"}) -> MSSH exits on connect`
      : "Running via direct Node invocation (use 'mssh' command so MSSH closes on connect)"
  });

  const msshHome = getMsshHome();
  const hosts = loadAllHosts();
  checks.push({
    name: "MSSH Profile Store",
    status: fs.existsSync(msshHome) ? "OK" : "WARN",
    detail: `${msshHome} (${hosts.length} hosts, config: ${fs.existsSync(getConfigPath()) ? "OK" : "INIT"}, hosts: ${fs.existsSync(getHostsPath()) ? "OK" : "INIT"})`
  });

  const sshDir = getDefaultSshDir();
  const sshCfg = getSshConfigPath();
  checks.push({
    name: "System ~/.ssh Directory",
    status: fs.existsSync(sshDir) ? "OK" : "WARN",
    detail: `${sshDir} (config file: ${fs.existsSync(sshCfg) ? "present" : "not created yet"})`
  });

  const keys = discoverSshKeys();
  const insecureKeys = keys.filter((k) => k.hasPrivateKey && !k.permissionsSecure);
  checks.push({
    name: "SSH Key Permissions",
    status: insecureKeys.length === 0 ? "OK" : "WARN",
    detail:
      insecureKeys.length === 0
        ? `${keys.length} key(s) discovered, all permissions locked down`
        : `${insecureKeys.length} key(s) have open permissions (${insecureKeys.map((k) => k.name).join(", ")}). Run 'mssh key fix'`
  });

  return checks;
}

export function formatDoctorReport(checks: DoctorCheckItem[]): string {
  const lines: string[] = [];
  lines.push(theme.border("------------------------------------------------------------------------"));
  lines.push(` ${theme.accentBold("MSSH SYSTEM DIAGNOSTICS (DOCTOR)")}`);
  lines.push(theme.border("------------------------------------------------------------------------"));

  for (const item of checks) {
    const badge =
      item.status === "OK"
        ? theme.okTag()
        : item.status === "WARN"
        ? theme.warnTag()
        : theme.errTag();
    lines.push(` ${badge} ${theme.white(item.name.padEnd(32, " "))} ${theme.muted(":")} ${item.detail}`);
  }
  lines.push(theme.border("------------------------------------------------------------------------"));
  return lines.join("\n");
}
