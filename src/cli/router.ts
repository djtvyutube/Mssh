import {
  detectOpenSshVersion,
  executeConnectionHandoff,
  executeRemoteCommandViaSsh,
  executeSftpHandoff,
  formatSshCommandForDisplay,
  testHostConnection
} from "../core/connector";
import { importDiscoveredConnections } from "../core/discovery";
import { formatDoctorReport, runDoctorChecks } from "../core/doctor";
import {
  copyPublicKeyToClipboard,
  deployPublicKeyToHost,
  discoverSshKeys,
  fixAllDiscoveredKeyPermissions,
  fixKeyPermissions,
  generateSshKey
} from "../core/keyManager";
import {
  detectLocalSubnets,
  importScannedLanHosts,
  scanNetworkForSshServers
} from "../core/networkScanner";
import { syncToSshConfig } from "../core/sshConfigSync";
import {
  MSSH_VERSION,
  exportProfilesToFile,
  findBestMatchingHost,
  getConfig,
  importProfilesFromFile,
  listHosts,
  loadAllHosts,
  removeHost,
  togglePinHost,
  updateConfig,
  upsertHost
} from "../core/store";
import { AnimationMode, HandoffMode, LanguageCode, PortForwardRule } from "../core/types";
import { checkRemoteVersion, performSelfUpdate } from "../core/updater";
import { getMcpClientConfigSnippet, startMcpServer } from "../mcp/server";
import { startInteractiveDashboard } from "../tui/dashboard";
import { formatForwardsInput, runHostFormWizard, runKeyGenWizard } from "../tui/forms";
import { renderBannerLines } from "../ui/banner";
import { horizontalLine, theme, truncateVisible } from "../ui/theme";

function parseFlagArgs(argv: string[]): {
  positional: string[];
  flags: Record<string, string | boolean | string[]>;
  extraAfterDoubleDash: string[];
} {
  const positional: string[] = [];
  const flags: Record<string, string | boolean | string[]> = {};
  const extraAfterDoubleDash: string[] = [];

  const pushMultiFlag = (key: string, val: string) => {
    const existing = flags[key];
    if (Array.isArray(existing)) {
      existing.push(val);
    } else if (typeof existing === "string") {
      flags[key] = [existing, val];
    } else {
      flags[key] = [val];
    }
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      extraAfterDoubleDash.push(...argv.slice(i + 1));
      break;
    }

    if (arg === "-L" || arg === "-R" || arg === "-D") {
      const val = argv[i + 1];
      if (val) {
        pushMultiFlag(arg.slice(1), val);
        i++;
      }
      continue;
    }

    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const k = arg.slice(2, eqIdx);
        const v = arg.slice(eqIdx + 1);
        flags[k] = v;
      } else {
        const k = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("-")) {
          flags[k] = next;
          i++;
        } else {
          flags[k] = true;
        }
      }
      continue;
    }

    if (arg.startsWith("-") && arg.length > 1) {
      const short = arg.slice(1);
      if (["p", "u", "i", "J", "g", "t"].includes(short) && argv[i + 1]) {
        flags[short] = argv[i + 1];
        i++;
      } else {
        flags[short] = true;
      }
      continue;
    }

    positional.push(arg);
  }

  return { positional, flags, extraAfterDoubleDash };
}

function printBannerHeader(): void {
  const cfg = getConfig();
  const hosts = loadAllHosts();
  const keys = discoverSshKeys();
  const lines = renderBannerLines({
    version: MSSH_VERSION,
    lang: cfg.lang,
    sshVersion: detectOpenSshVersion(),
    hostsCount: hosts.length,
    keysCount: keys.length,
    handoffMode: cfg.handoffMode
  });
  process.stdout.write("\n" + lines.join("\n") + "\n\n");
}

export function printHelp(): void {
  printBannerHeader();
  const cfg = getConfig();
  const isTr = cfg.lang === "tr";

  const lines = [
    theme.accentBold(isTr ? "KULLANIM (USAGE):" : "USAGE:"),
    `  ${theme.white("mssh")}                                   ${theme.muted(
      isTr ? "# SSH baglanti menusunu acar" : "# Open interactive SSH connection menu"
    )}`,
    `  ${theme.white("mssh <alias> [-w|--window]")}             ${theme.muted(
      isTr
        ? "# Sunucuya baglanir ve MSSH'i tamamen kapatir"
        : "# Connect to <alias> via native ssh and close MSSH"
    )}`,
    `  ${theme.white("mssh connect <alias> [-w] [-- <args>]")}  ${theme.muted(
      isTr ? "# Ek OpenSSH parametreleriyle baglanir" : "# Connect with extra OpenSSH flags"
    )}`,
    "",
    theme.accentBold(isTr ? "OTOMATIK TARAMA VE GUNCELLEME:" : "DISCOVERY, LAN SCAN & SELF-UPDATE:"),
    `  ${theme.white("mssh discover")}                          ${theme.muted(
      isTr
        ? "# Onceki SSH baglantilarini (gecmis, config, known_hosts, PuTTY) tarar ve ekler"
        : "# Scan and import previous SSH connections (history, config, known_hosts, PuTTY)"
    )}`,
    `  ${theme.white("mssh scan [--subnet 192.168.1.0/24] [--port 22] [--add]")}`,
    `                                         ${theme.muted(
      isTr
        ? "# Yerel agdaki (LAN) acik SSH sunucularini otomatik bulur ve ekler"
        : "# Scan local network (LAN) for active SSH servers"
    )}`,
    `  ${theme.white("mssh update")}                            ${theme.muted(
      isTr
        ? "# GitHub deposundan en guncel surumu indirir ve kendini gunceller"
        : "# Check GitHub repository and update MSSH to the latest version"
    )}`,
    "",
    theme.accentBold(isTr ? "SUNUCU YONETIMI (HOSTS):" : "HOST MANAGEMENT:"),
    `  ${theme.white("mssh ls [--group <G>] [--tag <T>] [--json]")}`,
    `  ${theme.white("mssh add [<alias>] --host <ip> [--user <U>] [--port <P>] [--key <K>] [--jump <J>]")}`,
    `           ${theme.white("[-L <local:host:port>] [-R <remote:host:port>] [-D <port>] [--group <G>]")}`,
    `  ${theme.white("mssh edit <alias> [--host <ip>] [--user <U>] [--port <P>] [--key <K>]")}`,
    `  ${theme.white("mssh rm <alias>")}`,
    `  ${theme.white("mssh test <alias>")}`,
    "",
    theme.accentBold(isTr ? "SSH ANAHTARLARI (SSH KEYS):" : "SSH KEYS & PERMISSIONS:"),
    `  ${theme.white("mssh key ls [--json]")}                   ${theme.muted(
      isTr ? "# ~/.ssh anahtarlarini ve izinlerini listeler" : "# List SSH keys and permission status"
    )}`,
    `  ${theme.white("mssh key gen [--name <N>] [--type ed25519|rsa]")}`,
    `  ${theme.white("mssh key fix [<key-path>]")}              ${theme.muted(
      isTr ? "# Windows (icacls) ve Linux (chmod 600) anahtar izinlerini onarir" : "# Repair key permissions on Windows (icacls) & Linux (chmod 600)"
    )}`,
    `  ${theme.white("mssh key deploy <alias> [--key <name>]")} ${theme.muted(
      isTr ? "# Public key'i hedef sunucuya yukler (ssh-copy-id)" : "# Deploy public key to remote server (ssh-copy-id)"
    )}`,
    `  ${theme.white("mssh key copy <name>")}                   ${theme.muted(
      isTr ? "# Public key'i panoya kopyalar" : "# Copy public key (.pub) to clipboard"
    )}`,
    "",
    theme.accentBold(isTr ? "YEDEKLEME, AYARLAR VE MCP (AI):" : "BACKUP, SETTINGS & MCP (AI):"),
    `  ${theme.white("mssh sync [--import]")}                   ${theme.muted(
      isTr ? "# ~/.ssh/config ile esitler" : "# Synchronize with ~/.ssh/config"
    )}`,
    `  ${theme.white("mssh export <file> [--passphrase <P>]")}`,
    `  ${theme.white("mssh import <file> [--passphrase <P>]")}`,
    `  ${theme.white("mssh config [list|get|set] <key> <val>")}`,
    `  ${theme.white("mssh mcp | mssh mcp-config")}`,
    `  ${theme.white("mssh doctor")}`,
    ""
  ];

  process.stdout.write(lines.join("\n") + "\n");
}

export async function runCli(argv: string[]): Promise<void> {
  // No arguments -> Interactive TUI Menu
  if (argv.length === 0) {
    await startInteractiveDashboard();
    return;
  }

  const first = argv[0];

  if (first === "--version" || first === "-v" || first === "version") {
    process.stdout.write(`mssh v${MSSH_VERSION}\n`);
    return;
  }

  if (first === "--help" || first === "-h" || first === "help") {
    printHelp();
    return;
  }

  // MCP stdio server
  if (first === "mcp") {
    startMcpServer();
    return;
  }

  if (first === "mcp-config") {
    process.stdout.write(getMcpClientConfigSnippet() + "\n");
    return;
  }

  if (first === "doctor") {
    printBannerHeader();
    const checks = runDoctorChecks();
    process.stdout.write(formatDoctorReport(checks) + "\n");
    return;
  }

  const { positional, flags, extraAfterDoubleDash } = parseFlagArgs(argv.slice(1));

  // SELF-UPDATE FROM GITHUB REPO
  if (first === "update" || first === "upgrade" || first === "self-update") {
    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    process.stdout.write(
      `${theme.infoTag()} ${
        isTr
          ? "GitHub deposu kontrol ediliyor (https://github.com/djtvyutube/Mssh)..."
          : "Checking GitHub repository (https://github.com/djtvyutube/Mssh)..."
      }\n`
    );
    const verCheck = await checkRemoteVersion(4000);
    if (verCheck.latestVersion) {
      process.stdout.write(
        `${theme.infoTag()} ${isTr ? "Mevcut surum" : "Current"}: v${verCheck.currentVersion} | GitHub: v${verCheck.latestVersion}\n`
      );
    }
    process.stdout.write(
      `${theme.execTag()} ${
        isTr
          ? "En guncel surum indiriliyor ve kuruluyor..."
          : "Downloading and installing latest version from GitHub..."
      }\n`
    );
    const res = await performSelfUpdate();
    process.stdout.write(`${res.success ? theme.okTag() : theme.errTag()} ${res.message}\n`);
    if (!res.success) process.exit(1);
    return;
  }

  // DISCOVER PREVIOUS SSH CONNECTIONS
  if (first === "discover" || first === "import-history") {
    const res = importDiscoveredConnections();
    if (flags.json) {
      process.stdout.write(JSON.stringify(res, null, 2) + "\n");
      return;
    }
    for (const item of res.items) {
      process.stdout.write(
        `${theme.okTag()} Added ${theme.accentBold(item.alias)} (${item.user}@${item.hostname}:${item.port}) [${item.source}]\n`
      );
    }
    process.stdout.write(
      `${theme.infoTag()} Discovered ${res.totalDiscovered} previous SSH connection(s), imported ${res.imported} new host(s).\n`
    );
    return;
  }

  // LAN NETWORK SSH SCANNER
  if (first === "scan") {
    const subnetArg =
      typeof flags.subnet === "string"
        ? flags.subnet
        : positional[0];
    const portArg =
      typeof flags.port === "string"
        ? Number(flags.port)
        : typeof flags.p === "string"
        ? Number(flags.p)
        : 22;

    const subnets = detectLocalSubnets();
    const targetDisplay = subnetArg || (subnets[0] ? subnets[0].cidrBase : "local /24");

    if (!flags.json) {
      process.stdout.write(
        `${theme.infoTag()} Scanning network ${theme.accentBold(targetDisplay)} on port ${portArg}...\n`
      );
    }

    const found = await scanNetworkForSshServers({
      subnet: subnetArg,
      port: portArg,
      onProgress: (scanned, total, count) => {
        if (!flags.json && process.stdout.isTTY) {
          process.stdout.write(
            `\r\x1b[2K ${theme.execTag()} Scanned ${scanned}/${total} IPs | Found: ${count} SSH server(s)`
          );
        }
      }
    });

    if (!flags.json && process.stdout.isTTY) {
      process.stdout.write("\r\x1b[2K");
    }

    if (flags.json) {
      process.stdout.write(JSON.stringify(found, null, 2) + "\n");
      return;
    }

    if (found.length === 0) {
      process.stdout.write(`${theme.warnTag()} No active SSH servers responded on ${targetDisplay}:${portArg}.\n`);
      return;
    }

    process.stdout.write(horizontalLine(84, "-") + "\n");
    process.stdout.write(
      ` ${theme.muted("IP ADDRESS".padEnd(18, " "))} ${theme.muted("PORT".padEnd(8, " "))} ${theme.muted(
        "LATENCY".padEnd(10, " ")
      )} ${theme.muted("HOSTNAME / SSH BANNER")}\n`
    );
    process.stdout.write(horizontalLine(84, "-") + "\n");

    for (const h of found) {
      const info = [h.hostname, h.banner].filter(Boolean).join(" | ") || "SSH Service";
      process.stdout.write(
        ` ${theme.accentBold(h.ip.padEnd(18, " "))} ${theme.white(
          String(h.port).padEnd(8, " ")
        )} ${theme.success(`${h.latencyMs}ms`.padEnd(10, " "))} ${theme.muted(info)}\n`
      );
    }
    process.stdout.write(horizontalLine(84, "-") + "\n");

    if (flags.add || flags.import) {
      const userFlag =
        typeof flags.user === "string"
          ? flags.user
          : typeof flags.u === "string"
          ? flags.u
          : undefined;
      const addedCount = importScannedLanHosts(found, userFlag);
      process.stdout.write(`${theme.okTag()} Added ${addedCount} discovered LAN SSH host(s) to MSSH.\n`);
    } else {
      process.stdout.write(
        `${theme.infoTag()} Pass '--add' ('mssh scan --add') to automatically add discovered hosts to your list.\n`
      );
    }
    return;
  }

  // LIST / LS
  if (first === "ls" || first === "list") {
    const hosts = listHosts({
      group: typeof flags.group === "string" ? flags.group : typeof flags.g === "string" ? flags.g : undefined,
      tag: typeof flags.tag === "string" ? flags.tag : typeof flags.t === "string" ? flags.t : undefined,
      query: positional[0] || (typeof flags.search === "string" ? flags.search : undefined)
    });

    if (flags.json) {
      process.stdout.write(JSON.stringify(hosts, null, 2) + "\n");
      return;
    }

    printBannerHeader();
    if (hosts.length === 0) {
      process.stdout.write(
        ` ${theme.infoTag()} No SSH hosts registered. Use 'mssh add', 'mssh discover', or 'mssh scan --add'.\n`
      );
      return;
    }

    process.stdout.write(horizontalLine(96, "-") + "\n");
    process.stdout.write(
      ` ${theme.muted("NAME".padEnd(18, " "))} ${theme.muted("ADDRESS (USER@HOST:PORT)".padEnd(32, " "))} ${theme.muted(
        "GROUP".padEnd(10, " ")
      )} ${theme.muted("KEY / FORWARDS".padEnd(30, " "))}\n`
    );
    process.stdout.write(horizontalLine(96, "-") + "\n");

    for (const h of hosts) {
      const aliasStr = theme.accentBold(truncateVisible(h.alias, 17).padEnd(18, " "));
      const targetStr = theme.white(
        truncateVisible(`${h.user}@${h.hostname}:${h.port}`, 31).padEnd(32, " ")
      );
      const grpStr = theme.secondary(truncateVisible(h.group || "DEFAULT", 9).padEnd(10, " "));
      const details: string[] = [];
      if (h.identityFile) details.push(`key:${h.identityFile}`);
      if (h.proxyJump) details.push(`jump:${h.proxyJump}`);
      if (h.forwards.length) details.push(formatForwardsInput(h.forwards));
      const detailStr = theme.muted(truncateVisible(details.join(" | ") || "-", 30));
      process.stdout.write(` ${aliasStr} ${targetStr} ${grpStr} ${detailStr}\n`);
    }
    process.stdout.write(horizontalLine(96, "-") + "\n");
    return;
  }

  // ADD
  if (first === "add") {
    const aliasArg = positional[0] || (typeof flags.alias === "string" ? flags.alias : undefined);
    const hostArg =
      typeof flags.host === "string"
        ? flags.host
        : typeof flags.hostname === "string"
        ? flags.hostname
        : positional[1];

    if (!aliasArg || !hostArg) {
      await runHostFormWizard();
      return;
    }

    const forwards: PortForwardRule[] = [];
    const addFwd = (arr: string | boolean | string[] | undefined, type: "local" | "remote" | "dynamic") => {
      if (!arr) return;
      const list = Array.isArray(arr) ? arr : typeof arr === "string" ? [arr] : [];
      for (const spec of list) {
        forwards.push({ type, spec });
      }
    };
    addFwd(flags.L || flags["forward-local"], "local");
    addFwd(flags.R || flags["forward-remote"], "remote");
    addFwd(flags.D || flags["forward-dynamic"], "dynamic");

    const { profile, created } = upsertHost({
      alias: aliasArg,
      hostname: hostArg,
      user:
        typeof flags.user === "string"
          ? flags.user
          : typeof flags.u === "string"
          ? flags.u
          : undefined,
      port:
        typeof flags.port === "string"
          ? Number(flags.port)
          : typeof flags.p === "string"
          ? Number(flags.p)
          : undefined,
      identityFile:
        typeof flags.key === "string"
          ? flags.key
          : typeof flags.i === "string"
          ? flags.i
          : undefined,
      proxyJump:
        typeof flags.jump === "string"
          ? flags.jump
          : typeof flags.J === "string"
          ? flags.J
          : undefined,
      forwards,
      group:
        typeof flags.group === "string"
          ? flags.group
          : typeof flags.g === "string"
          ? flags.g
          : undefined,
      tags:
        typeof flags.tags === "string"
          ? flags.tags.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
      description: typeof flags.desc === "string" ? flags.desc : undefined,
      allowMcpExec:
        flags["mcp-exec"] !== undefined
          ? String(flags["mcp-exec"]).toLowerCase() !== "false"
          : true
    });

    process.stdout.write(
      `${theme.okTag()} Host ${created ? "added" : "updated"}: ${theme.accentBold(
        profile.alias
      )} -> ${theme.white(formatSshCommandForDisplay(profile))}\n`
    );
    return;
  }

  // EDIT
  if (first === "edit") {
    const alias = positional[0];
    if (!alias) {
      process.stderr.write(`${theme.errTag()} Usage: mssh edit <alias> [--host <ip>] [--user <u>] [--port <p>]\n`);
      process.exit(1);
    }
    const existing = findBestMatchingHost(alias);
    if (!existing) {
      process.stderr.write(`${theme.errTag()} Host not found: '${alias}'\n`);
      process.exit(1);
    }

    const hasCliEditFlags =
      flags.host || flags.user || flags.u || flags.port || flags.p || flags.key || flags.i || flags.jump || flags.group || flags["mcp-exec"] !== undefined;

    if (!hasCliEditFlags) {
      await runHostFormWizard(existing);
      return;
    }

    const { profile } = upsertHost({
      ...existing,
      hostname: typeof flags.host === "string" ? flags.host : existing.hostname,
      user:
        typeof flags.user === "string"
          ? flags.user
          : typeof flags.u === "string"
          ? flags.u
          : existing.user,
      port:
        typeof flags.port === "string"
          ? Number(flags.port)
          : typeof flags.p === "string"
          ? Number(flags.p)
          : existing.port,
      identityFile:
        typeof flags.key === "string"
          ? flags.key
          : typeof flags.i === "string"
          ? flags.i
          : existing.identityFile,
      proxyJump: typeof flags.jump === "string" ? flags.jump : existing.proxyJump,
      group: typeof flags.group === "string" ? flags.group : existing.group,
      allowMcpExec:
        flags["mcp-exec"] !== undefined
          ? String(flags["mcp-exec"]).toLowerCase() !== "false"
          : existing.allowMcpExec
    });

    process.stdout.write(
      `${theme.okTag()} Updated host '${theme.accentBold(profile.alias)}' -> ${formatSshCommandForDisplay(profile)}\n`
    );
    return;
  }

  // REMOVE / RM
  if (first === "rm" || first === "remove" || first === "delete") {
    const alias = positional[0];
    if (!alias) {
      process.stderr.write(`${theme.errTag()} Usage: mssh rm <alias>\n`);
      process.exit(1);
    }
    const removed = removeHost(alias);
    if (!removed) {
      process.stderr.write(`${theme.errTag()} Host not found: '${alias}'\n`);
      process.exit(1);
    }
    process.stdout.write(`${theme.okTag()} Removed host: ${theme.accentBold(alias)}\n`);
    return;
  }

  // PIN / FAVORITE
  if (first === "pin" || first === "fav") {
    const alias = positional[0];
    if (!alias) {
      process.stderr.write(`${theme.errTag()} Usage: mssh pin <alias>\n`);
      process.exit(1);
    }
    const host = findBestMatchingHost(alias);
    if (!host) {
      process.stderr.write(`${theme.errTag()} Host not found: '${alias}'\n`);
      process.exit(1);
    }
    const pinned = togglePinHost(host.alias);
    process.stdout.write(
      `${theme.okTag()} Host '${theme.accentBold(host.alias)}' is now ${
        pinned ? "PINNED [*]" : "UNPINNED"
      }\n`
    );
    return;
  }

  // SFTP FILE TRANSFER
  if (first === "sftp") {
    const alias = positional[0];
    if (!alias) {
      process.stderr.write(`${theme.errTag()} Usage: mssh sftp <alias>\n`);
      process.exit(1);
    }
    const host = findBestMatchingHost(alias);
    if (!host) {
      process.stderr.write(`${theme.errTag()} Host not found: '${alias}'\n`);
      process.exit(1);
    }
    await executeSftpHandoff(host);
    return;
  }

  // EXEC (SINGLE OR MULTI-HOST COMMAND EXECUTION)
  if (first === "exec" || first === "run") {
    const targetSpec = positional[0];
    const cmdText = positional.slice(1).join(" ");
    if (!targetSpec || !cmdText) {
      process.stderr.write(
        `${theme.errTag()} Usage: mssh exec <alias|ALL> "<command>"\n`
      );
      process.exit(1);
    }

    const targets: typeof positional extends string[] ? ReturnType<typeof loadAllHosts> : never =
      targetSpec.toUpperCase() === "ALL"
        ? loadAllHosts()
        : (() => {
            const h = findBestMatchingHost(targetSpec);
            return h ? [h] : listHosts({ group: targetSpec });
          })();

    if (targets.length === 0) {
      process.stderr.write(`${theme.errTag()} No host(s) matched '${targetSpec}'\n`);
      process.exit(1);
    }

    for (const h of targets) {
      process.stdout.write(
        `${theme.execTag()} [${theme.accentBold(h.alias)}] ${h.user}@${h.hostname}:${h.port} -> ${cmdText}\n`
      );
      try {
        const res = executeRemoteCommandViaSsh(h, cmdText);
        if (res.stdout.trim()) {
          process.stdout.write(res.stdout.trim() + "\n");
        }
        if (res.stderr.trim()) {
          process.stderr.write(theme.warning(res.stderr.trim()) + "\n");
        }
      } catch (err) {
        process.stderr.write(`${theme.errTag()} [${h.alias}] ${(err as Error).message}\n`);
      }
      process.stdout.write(horizontalLine(72, "-") + "\n");
    }
    return;
  }

  // TEST
  if (first === "test") {
    const alias = positional[0];
    if (!alias) {
      process.stderr.write(`${theme.errTag()} Usage: mssh test <alias>\n`);
      process.exit(1);
    }
    const host = findBestMatchingHost(alias);
    if (!host) {
      process.stderr.write(`${theme.errTag()} Host not found: '${alias}'\n`);
      process.exit(1);
    }

    const diag = await testHostConnection(host, 4000);
    if (flags.json) {
      process.stdout.write(JSON.stringify(diag, null, 2) + "\n");
      return;
    }

    process.stdout.write(horizontalLine(72, "-") + "\n");
    process.stdout.write(` ${theme.accentBold(`MSSH CONNECTION TEST // ${host.alias}`)}\n`);
    process.stdout.write(horizontalLine(72, "-") + "\n");
    process.stdout.write(
      ` ${diag.sshBinaryFound ? theme.okTag() : theme.errTag()} OpenSSH Client    : ${
        diag.sshVersion || "MISSING"
      }\n`
    );
    process.stdout.write(
      ` ${diag.dnsResolved ? theme.okTag() : theme.errTag()} DNS Lookup        : ${host.hostname} -> ${
        diag.resolvedIp || "FAILED"
      }\n`
    );
    process.stdout.write(
      ` ${diag.tcpReachable ? theme.okTag() : theme.errTag()} TCP Connection    : ${host.hostname}:${
        host.port
      } ${diag.tcpReachable ? `(${diag.latencyMs}ms)` : "(UNREACHABLE)"}\n`
    );
    process.stdout.write(
      ` ${diag.keyExists && diag.keyPermissionsOk ? theme.okTag() : theme.warnTag()} SSH Key           : ${
        diag.keyPath || "Default / Agent"
      }\n`
    );
    process.stdout.write(` ${theme.infoTag()} SSH Command       : ${theme.secondary(diag.resolvedCommand)}\n`);
    for (const w of diag.warnings) {
      process.stdout.write(` ${theme.warnTag()} ${w}\n`);
    }
    for (const e of diag.errors) {
      process.stdout.write(` ${theme.errTag()} ${e}\n`);
    }
    process.stdout.write(horizontalLine(72, "-") + "\n");

    if (diag.errors.length > 0) {
      process.exit(1);
    }
    return;
  }

  // KEY MANAGEMENT
  if (first === "key" || first === "keys") {
    const sub = positional[0] || "ls";

    if (sub === "ls" || sub === "list") {
      const keys = discoverSshKeys();
      if (flags.json) {
        process.stdout.write(JSON.stringify(keys, null, 2) + "\n");
        return;
      }
      process.stdout.write(horizontalLine(88, "-") + "\n");
      process.stdout.write(
        ` ${theme.muted("NAME".padEnd(22, " "))} ${theme.muted("TYPE".padEnd(10, " "))} ${theme.muted(
          "PERMISSIONS".padEnd(18, " ")
        )} ${theme.muted("FINGERPRINT")}\n`
      );
      process.stdout.write(horizontalLine(88, "-") + "\n");
      for (const k of keys) {
        const permTag = k.permissionsSecure ? theme.okTag() : theme.warnTag();
        process.stdout.write(
          ` ${theme.accentBold(k.name.padEnd(22, " "))} ${theme.white(
            k.type.padEnd(10, " ")
          )} ${permTag} ${k.permissionDetail.padEnd(12, " ")} ${theme.muted(k.fingerprint || "-")}\n`
        );
      }
      process.stdout.write(horizontalLine(88, "-") + "\n");
      return;
    }

    if (sub === "gen" || sub === "generate") {
      const nameFlag = typeof flags.name === "string" ? flags.name : positional[1];
      if (!nameFlag) {
        await runKeyGenWizard();
        return;
      }
      const keyType =
        flags.type === "rsa" || flags.type === "ecdsa" ? flags.type : "ed25519";
      const info = generateSshKey({
        name: nameFlag,
        type: keyType,
        comment: typeof flags.comment === "string" ? flags.comment : undefined,
        passphrase: typeof flags.passphrase === "string" ? flags.passphrase : "",
        overwrite: Boolean(flags.overwrite)
      });
      process.stdout.write(
        `${theme.okTag()} Generated SSH key '${theme.accentBold(info.name)}' (${info.type}) at ${
          info.privateKeyPath
        }\n`
      );
      return;
    }

    if (sub === "fix" || sub === "fix-perms") {
      const targetPath = positional[1];
      if (targetPath) {
        const res = fixKeyPermissions(targetPath);
        process.stdout.write(`${res.success ? theme.okTag() : theme.errTag()} ${res.message}\n`);
        if (!res.success) process.exit(1);
      } else {
        const reports = fixAllDiscoveredKeyPermissions();
        for (const r of reports) {
          process.stdout.write(`${r.success ? theme.okTag() : theme.errTag()} [${r.key}] ${r.message}\n`);
        }
      }
      return;
    }

    if (sub === "copy") {
      const keyName = positional[1];
      const keys = discoverSshKeys();
      const found = keyName ? keys.find((k) => k.name === keyName) : keys.find((k) => k.hasPublicKey);
      if (!found || !found.publicKeyContent) {
        process.stderr.write(`${theme.errTag()} Public key not found.\n`);
        process.exit(1);
      }
      const copied = copyPublicKeyToClipboard(found.publicKeyContent);
      process.stdout.write(found.publicKeyContent + "\n");
      if (copied) {
        process.stdout.write(`${theme.okTag()} Copied '${found.name}.pub' to clipboard.\n`);
      }
      return;
    }

    if (sub === "deploy" || sub === "copy-id") {
      const targetAlias = positional[1];
      if (!targetAlias) {
        process.stderr.write(`${theme.errTag()} Usage: mssh key deploy <host-alias> [--key <key-name>]\n`);
        process.exit(1);
      }
      const host = findBestMatchingHost(targetAlias);
      if (!host) {
        process.stderr.write(`${theme.errTag()} Host not found: '${targetAlias}'\n`);
        process.exit(1);
      }
      const keyFlag = typeof flags.key === "string" ? flags.key : positional[2];
      const res = deployPublicKeyToHost(host, keyFlag);
      process.stdout.write(`${res.success ? theme.okTag() : theme.errTag()} ${res.message}\n`);
      if (!res.success) process.exit(1);
      return;
    }
  }

  // SYNC
  if (first === "sync") {
    if (flags.import) {
      const res = importDiscoveredConnections();
      process.stdout.write(
        `${theme.okTag()} Imported ${res.imported} new SSH connection(s) (${res.totalDiscovered} total discovered).\n`
      );
      return;
    }
    const hosts = loadAllHosts();
    const targetPath = syncToSshConfig(hosts);
    process.stdout.write(
      `${theme.okTag()} Saved ${hosts.length} MSSH host(s) to ${targetPath}\n`
    );
    return;
  }

  // EXPORT & IMPORT
  if (first === "export") {
    const filePath = positional[0] || "mssh-backup.json";
    const passphrase = typeof flags.passphrase === "string" ? flags.passphrase : undefined;
    const count = exportProfilesToFile(filePath, passphrase);
    process.stdout.write(
      `${theme.okTag()} Exported ${count} host(s) to '${filePath}' (encrypted: ${Boolean(passphrase)})\n`
    );
    return;
  }

  if (first === "import") {
    const filePath = positional[0];
    if (!filePath) {
      process.stderr.write(`${theme.errTag()} Usage: mssh import <file.json> [--passphrase <secret>]\n`);
      process.exit(1);
    }
    const passphrase = typeof flags.passphrase === "string" ? flags.passphrase : undefined;
    const count = importProfilesFromFile(filePath, passphrase);
    process.stdout.write(`${theme.okTag()} Imported ${count} host(s) from '${filePath}'\n`);
    return;
  }

  // CONFIG
  if (first === "config") {
    const sub = positional[0] || "list";
    const cfg = getConfig();

    if (sub === "list" || sub === "ls") {
      process.stdout.write(JSON.stringify(cfg, null, 2) + "\n");
      return;
    }

    if (sub === "get") {
      const key = positional[1] as keyof typeof cfg;
      if (!key || !(key in cfg)) {
        process.stderr.write(`${theme.errTag()} Unknown config key: '${positional[1] || ""}'\n`);
        process.exit(1);
      }
      process.stdout.write(JSON.stringify(cfg[key], null, 2) + "\n");
      return;
    }

    if (sub === "set") {
      const key = positional[1];
      const val = positional[2];
      if (!key || val === undefined) {
        process.stderr.write(
          `${theme.errTag()} Usage: mssh config set <lang|animations|handoffMode|defaultUser|defaultPort|mcpAllowRemoteExec> <value>\n`
        );
        process.exit(1);
      }

      if (key === "lang" && (val === "tr" || val === "en")) {
        updateConfig({ lang: val as LanguageCode });
      } else if (key === "animations" && (val === "on" || val === "fast" || val === "off")) {
        updateConfig({ animations: val as AnimationMode });
      } else if (key === "handoffMode" && (val === "inline" || val === "window")) {
        updateConfig({ handoffMode: val as HandoffMode });
      } else if (key === "defaultUser") {
        updateConfig({ defaultUser: val });
      } else if (key === "defaultPort") {
        updateConfig({ defaultPort: Number(val) || 22 });
      } else if (key === "autoSyncSshConfig") {
        updateConfig({ autoSyncSshConfig: val === "true" || val === "1" });
      } else if (key === "mcpAllowRemoteExec") {
        updateConfig({
          mcpPolicy: {
            ...cfg.mcpPolicy,
            allowRemoteExec: val === "true" || val === "1"
          }
        });
      } else {
        process.stderr.write(`${theme.errTag()} Invalid config key or value: ${key}=${val}\n`);
        process.exit(1);
      }

      process.stdout.write(`${theme.okTag()} Updated configuration: ${key} = ${val}\n`);
      return;
    }
  }

  // CONNECT (explicit 'mssh connect <alias>' or implicit 'mssh <alias>')
  const targetAlias = first === "connect" || first === "c" ? positional[0] : first;
  if (!targetAlias) {
    process.stderr.write(`${theme.errTag()} Usage: mssh connect <alias> [-w|--window]\n`);
    process.exit(1);
  }

  const host = findBestMatchingHost(targetAlias);
  if (!host) {
    process.stderr.write(
      `${theme.errTag()} No host found matching '${targetAlias}'. Run 'mssh ls' to view hosts or 'mssh add' to create one.\n`
    );
    process.exit(1);
  }

  const mode: HandoffMode | undefined =
    flags.window || flags.w ? "window" : flags.inline || flags.i ? "inline" : undefined;
  const skipAnimation = Boolean(flags["no-anim"]);

  await executeConnectionHandoff(host, {
    mode,
    extraArgs: extraAfterDoubleDash,
    skipAnimation
  });
}
