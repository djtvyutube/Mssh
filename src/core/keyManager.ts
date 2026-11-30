import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDefaultSshDir } from "./sshConfigSync";
import { loadAllHosts } from "./store";
import { HostProfile, SshKeyInfo } from "./types";

const IGNORED_SSH_FILES = new Set([
  "config",
  "known_hosts",
  "known_hosts.old",
  "authorized_keys",
  "environment",
  "rc"
]);

function isPrivateKeyFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 128 * 1024) return false;
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(128);
    const bytesRead = fs.readSync(fd, buf, 0, 128, 0);
    fs.closeSync(fd);
    const header = buf.subarray(0, bytesRead).toString("utf8");
    return (
      header.includes("-----BEGIN ") &&
      (header.includes("PRIVATE KEY-----") || header.includes("OPENSSH PRIVATE KEY-----"))
    );
  } catch {
    return false;
  }
}

function parsePublicKeyLine(content: string): { type: string; comment?: string } {
  const trimmed = content.trim().split(/\r?\n/)[0] || "";
  const parts = trimmed.split(/\s+/);
  const rawType = parts[0] || "";
  let type = "UNKNOWN";
  if (rawType.includes("ed25519")) type = "ED25519";
  else if (rawType.includes("rsa")) type = "RSA";
  else if (rawType.includes("ecdsa")) type = "ECDSA";
  else if (rawType.includes("dss") || rawType.includes("dsa")) type = "DSA";
  const comment = parts.length >= 3 ? parts.slice(2).join(" ") : undefined;
  return { type, comment };
}

function getKeyFingerprint(keyPath: string): { fingerprint?: string; type?: string; comment?: string } {
  try {
    const res = spawnSync("ssh-keygen", ["-lf", keyPath], {
      encoding: "utf8",
      timeout: 3000,
      windowsHide: true
    });
    if (res.status === 0 && res.stdout) {
      // Format: 256 SHA256:... comment (ED25519)
      const line = res.stdout.trim().split(/\r?\n/)[0] || "";
      const match = line.match(/^(\d+)\s+(SHA256:[^\s]+|MD5:[^\s]+)\s+(.*)\s+\(([^)]+)\)$/);
      if (match) {
        return {
          fingerprint: `${match[1]} ${match[2]}`,
          comment: match[3] !== "no comment" ? match[3] : undefined,
          type: match[4].toUpperCase()
        };
      }
    }
  } catch {
    // ssh-keygen not available or failed
  }
  return {};
}

export function checkKeyPermissions(privateKeyPath: string): {
  secure: boolean;
  detail: string;
} {
  if (!fs.existsSync(privateKeyPath)) {
    return { secure: false, detail: "MISSING" };
  }

  if (process.platform !== "win32") {
    try {
      const stat = fs.statSync(privateKeyPath);
      const mode = stat.mode & 0o777;
      const groupOrWorldAccess = (mode & 0o077) !== 0;
      return {
        secure: !groupOrWorldAccess,
        detail: `0${mode.toString(8)}`
      };
    } catch {
      return { secure: false, detail: "STAT_ERR" };
    }
  }

  // On Windows, inspect ACL via icacls
  try {
    const res = spawnSync("icacls", [privateKeyPath], {
      encoding: "utf8",
      timeout: 3000,
      windowsHide: true
    });
    if (res.status === 0 && res.stdout) {
      const out = res.stdout.toUpperCase();
      const insecurePrincipals = ["EVERYONE:", "BUILTIN\\USERS:", "NT AUTHORITY\\AUTHENTICATED USERS:"];
      const hasBroadAccess = insecurePrincipals.some((p) => out.includes(p));
      return {
        secure: !hasBroadAccess,
        detail: hasBroadAccess ? "ACL:OPEN (Users/Everyone)" : "ACL:RESTRICTED"
      };
    }
  } catch {
    // Fallback
  }
  return { secure: true, detail: "WIN_ACL" };
}

export function discoverSshKeys(): SshKeyInfo[] {
  const sshDir = getDefaultSshDir();
  const candidatePrivatePaths = new Set<string>();

  if (fs.existsSync(sshDir)) {
    try {
      const entries = fs.readdirSync(sshDir);
      for (const entry of entries) {
        if (IGNORED_SSH_FILES.has(entry) || entry.startsWith(".")) continue;
        const fullPath = path.join(sshDir, entry);
        if (entry.endsWith(".pub")) {
          const priv = fullPath.slice(0, -4);
          candidatePrivatePaths.add(priv);
        } else if (isPrivateKeyFile(fullPath)) {
          candidatePrivatePaths.add(fullPath);
        }
      }
    } catch {
      // Ignore directory read error
    }
  }

  // Also include any custom identityFile configured in MSSH hosts
  for (const host of loadAllHosts()) {
    if (host.identityFile) {
      const resolved = host.identityFile.startsWith("~/")
        ? path.join(os.homedir(), host.identityFile.slice(2))
        : path.resolve(host.identityFile);
      candidatePrivatePaths.add(resolved);
    }
  }

  const results: SshKeyInfo[] = [];

  for (const privPath of candidatePrivatePaths) {
    const pubPath = `${privPath}.pub`;
    const hasPrivateKey = fs.existsSync(privPath);
    const hasPublicKey = fs.existsSync(pubPath);
    if (!hasPrivateKey && !hasPublicKey) continue;

    let type = "UNKNOWN";
    let comment: string | undefined;
    let publicKeyContent: string | undefined;

    if (hasPublicKey) {
      try {
        publicKeyContent = fs.readFileSync(pubPath, "utf8").trim();
        const parsed = parsePublicKeyLine(publicKeyContent);
        type = parsed.type;
        comment = parsed.comment;
      } catch {
        // Ignore
      }
    }

    const fpInfo = getKeyFingerprint(hasPublicKey ? pubPath : privPath);
    if (fpInfo.type && type === "UNKNOWN") type = fpInfo.type;
    if (fpInfo.comment && !comment) comment = fpInfo.comment;

    const perm = hasPrivateKey
      ? checkKeyPermissions(privPath)
      : { secure: true, detail: "PUB_ONLY" };

    results.push({
      name: path.basename(privPath),
      privateKeyPath: privPath,
      publicKeyPath: hasPublicKey ? pubPath : undefined,
      hasPrivateKey,
      hasPublicKey,
      type,
      fingerprint: fpInfo.fingerprint,
      comment,
      publicKeyContent,
      permissionsSecure: perm.secure,
      permissionDetail: perm.detail
    });
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Repairs file permissions on an SSH private key (and its ~/.ssh directory)
 * on both Windows (using icacls) and Linux/POSIX (using chmod 700/600/644).
 */
export function fixKeyPermissions(privateKeyPath: string): {
  success: boolean;
  message: string;
} {
  const resolved = privateKeyPath.startsWith("~/")
    ? path.join(os.homedir(), privateKeyPath.slice(2))
    : path.resolve(privateKeyPath);

  if (!fs.existsSync(resolved)) {
    return { success: false, message: `Key file not found: ${resolved}` };
  }

  const sshDir = path.dirname(resolved);
  const pubPath = `${resolved}.pub`;

  if (process.platform !== "win32") {
    try {
      if (fs.existsSync(sshDir)) {
        fs.chmodSync(sshDir, 0o700);
      }
      fs.chmodSync(resolved, 0o600);
      if (fs.existsSync(pubPath)) {
        fs.chmodSync(pubPath, 0o644);
      }
      return {
        success: true,
        message: `POSIX permissions locked down: ${resolved} (0600)`
      };
    } catch (err) {
      return {
        success: false,
        message: `Failed to chmod ${resolved}: ${(err as Error).message}`
      };
    }
  }

  // Windows 10 / 11 / Server ACL lockdown via icacls.exe
  const currentUser =
    process.env.USERNAME || os.userInfo().username || "";
  if (!currentUser) {
    return { success: false, message: "Could not determine Windows username for icacls." };
  }

  const res = spawnSync(
    "icacls",
    [
      resolved,
      "/inheritance:r",
      "/grant:r",
      `${currentUser}:F`,
      "/grant:r",
      "*S-1-5-18:F", // NT AUTHORITY\SYSTEM (SID-based so it works on Turkish/English/German Windows!)
      "/grant:r",
      "*S-1-5-32-544:F" // BUILTIN\Administrators (SID-based for localized Windows OS)
    ],
    {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true
    }
  );

  if (res.status === 0) {
    return {
      success: true,
      message: `Windows ACL locked down for user '${currentUser}': ${resolved}`
    };
  }
  return {
    success: false,
    message: `icacls failed: ${(res.stderr || res.stdout || "").trim()}`
  };
}

export function fixAllDiscoveredKeyPermissions(): Array<{
  key: string;
  success: boolean;
  message: string;
}> {
  const keys = discoverSshKeys();
  const report: Array<{ key: string; success: boolean; message: string }> = [];
  for (const k of keys) {
    if (k.hasPrivateKey) {
      const res = fixKeyPermissions(k.privateKeyPath);
      report.push({ key: k.name, ...res });
    }
  }
  return report;
}

export interface GenerateKeyOptions {
  name: string;
  type?: "ed25519" | "rsa" | "ecdsa";
  bits?: number;
  comment?: string;
  passphrase?: string;
  overwrite?: boolean;
}

export function generateSshKey(options: GenerateKeyOptions): SshKeyInfo {
  const sshDir = getDefaultSshDir();
  if (!fs.existsSync(sshDir)) {
    fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  }

  const safeName = options.name.trim().replace(/[^A-Za-z0-9._-]/g, "_");
  if (!safeName) {
    throw new Error("Invalid SSH key file name.");
  }

  const keyType = options.type || "ed25519";
  const targetPath = path.join(sshDir, safeName);

  if (fs.existsSync(targetPath)) {
    if (!options.overwrite) {
      throw new Error(`SSH key already exists at ${targetPath}`);
    }
    fs.unlinkSync(targetPath);
    if (fs.existsSync(`${targetPath}.pub`)) {
      fs.unlinkSync(`${targetPath}.pub`);
    }
  }

  const comment =
    options.comment || `${os.userInfo().username}@${os.hostname()}-mssh`;
  const passphrase = options.passphrase ?? "";

  const args: string[] = ["-t", keyType];
  if (keyType === "rsa") {
    args.push("-b", String(options.bits || 4096));
  }
  args.push("-C", comment, "-f", targetPath, "-N", passphrase);

  const res = spawnSync("ssh-keygen", args, {
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true
  });

  if (res.status !== 0) {
    throw new Error(
      `ssh-keygen failed: ${(res.stderr || res.stdout || "Unknown error").trim()}`
    );
  }

  fixKeyPermissions(targetPath);

  const discovered = discoverSshKeys().find(
    (k) => path.resolve(k.privateKeyPath) === path.resolve(targetPath)
  );
  if (!discovered) {
    throw new Error(`Generated key at ${targetPath} could not be verified.`);
  }
  return discovered;
}

export function copyPublicKeyToClipboard(publicKeyText: string): boolean {
  const clean = publicKeyText.trim();
  if (!clean) return false;

  try {
    if (process.platform === "win32") {
      const res = spawnSync("clip", [], {
        input: clean,
        encoding: "utf8",
        windowsHide: true
      });
      return res.status === 0;
    }

    const linuxClipCmds: Array<[string, string[]]> = [
      ["wl-copy", []],
      ["xclip", ["-selection", "clipboard"]],
      ["xsel", ["--clipboard", "--input"]],
      ["pbcopy", []]
    ];

    for (const [cmd, args] of linuxClipCmds) {
      const res = spawnSync(cmd, args, {
        input: clean,
        encoding: "utf8"
      });
      if (res.status === 0) return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Cross-platform ssh-copy-id implementation that works on Windows 10/11/Server and Linux.
 * Connects interactively via native ssh so the user can enter the remote password once,
 * installs the public key into ~/.ssh/authorized_keys, and locks down permissions.
 */
export function deployPublicKeyToHost(
  host: HostProfile,
  publicKeyPathOrName?: string
): { success: boolean; message: string } {
  const keys = discoverSshKeys();
  let selectedKey: SshKeyInfo | undefined;

  if (publicKeyPathOrName) {
    selectedKey = keys.find(
      (k) =>
        k.name === publicKeyPathOrName ||
        k.privateKeyPath === publicKeyPathOrName ||
        k.publicKeyPath === publicKeyPathOrName
    );
  } else if (host.identityFile) {
    selectedKey = keys.find(
      (k) =>
        path.resolve(k.privateKeyPath) === path.resolve(host.identityFile!) ||
        k.name === path.basename(host.identityFile!)
    );
  }

  if (!selectedKey) {
    selectedKey = keys.find((k) => k.hasPublicKey);
  }

  if (!selectedKey || !selectedKey.publicKeyContent) {
    return {
      success: false,
      message: "No valid SSH public key (.pub) found to deploy. Generate one first with 'mssh key gen'."
    };
  }

  const pubKeyBase64 = Buffer.from(selectedKey.publicKeyContent.trim(), "utf8").toString(
    "base64"
  );

  // Safe remote POSIX script using base64 decoding to avoid quote escaping pitfalls
  const remoteScript = [
    "umask 077",
    "mkdir -p ~/.ssh",
    "chmod 700 ~/.ssh",
    "touch ~/.ssh/authorized_keys",
    "chmod 600 ~/.ssh/authorized_keys",
    `PUBKEY=$(printf '%s' '${pubKeyBase64}' | base64 -d)`,
    'grep -qxF "$PUBKEY" ~/.ssh/authorized_keys 2>/dev/null || printf "%s\\n" "$PUBKEY" >> ~/.ssh/authorized_keys'
  ].join(" && ");

  const sshArgs: string[] = ["-p", String(host.port)];
  if (host.proxyJump) {
    sshArgs.push("-J", host.proxyJump);
  }
  sshArgs.push(`${host.user}@${host.hostname}`, remoteScript);

  const res = spawnSync("ssh", sshArgs, {
    stdio: "inherit"
  });

  if (res.status === 0) {
    return {
      success: true,
      message: `Public key '${selectedKey.name}.pub' deployed to ${host.user}@${host.hostname}.`
    };
  }

  return {
    success: false,
    message: `Key deployment exited with status ${res.status ?? 1}.`
  };
}
