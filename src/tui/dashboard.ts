import path from "node:path";
import {
  detectOpenSshVersion,
  executeConnectionHandoff,
  formatSshCommandForDisplay,
  testHostConnection
} from "../core/connector";
import {
  copyPublicKeyToClipboard,
  deployPublicKeyToHost,
  discoverSshKeys,
  fixAllDiscoveredKeyPermissions,
  fixKeyPermissions
} from "../core/keyManager";
import {
  formatHostToSshConfigBlock,
  getSshConfigPath,
  parseSshConfigFile,
  syncToSshConfig
} from "../core/sshConfigSync";
import {
  MSSH_VERSION,
  exportProfilesToFile,
  getConfig,
  getMsshHome,
  listHosts,
  loadAllHosts,
  removeHost,
  updateConfig,
  upsertHost
} from "../core/store";
import { AnimationMode, HandoffMode, HostProfile, SshKeyInfo } from "../core/types";
import { t } from "../i18n";
import { playStartupAnimation } from "../ui/animations";
import { renderBannerLines } from "../ui/banner";
import {
  horizontalLine,
  padRightVisible,
  theme,
  truncateVisible
} from "../ui/theme";
import { formatForwardsInput, runHostFormWizard, runKeyGenWizard } from "./forms";

type ActiveTab = "hosts" | "keys" | "sync" | "settings" | "help";

interface DashboardState {
  tab: ActiveTab;
  selectedHostIdx: number;
  selectedKeyIdx: number;
  searchMode: boolean;
  searchQuery: string;
  selectedGroup: string;
  statusMessage: string;
  statusType: "info" | "ok" | "warn" | "err";
}

function enterAltScreen(): void {
  process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H");
}

function leaveAltScreen(): void {
  process.stdout.write("\x1b[?25h\x1b[?1049l");
}

function clearAndHome(): void {
  process.stdout.write("\x1b[H\x1b[2J");
}

export async function startInteractiveDashboard(): Promise<void> {
  const initialCfg = getConfig();
  const initialHosts = loadAllHosts();
  const initialKeys = discoverSshKeys();
  const sshVersion = detectOpenSshVersion();

  // Play the startup emblem animation on standard screen if enabled, then enter TUI
  await playStartupAnimation(
    {
      version: MSSH_VERSION,
      lang: initialCfg.lang,
      sshVersion,
      hostsCount: initialHosts.length,
      keysCount: initialKeys.length,
      handoffMode: initialCfg.handoffMode
    },
    initialCfg.animations
  );

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stdout.write(
      `${theme.warnTag()} Interactive TUI requires a TTY terminal. Run 'mssh --help' for CLI commands.\n`
    );
    return;
  }

  const state: DashboardState = {
    tab: "hosts",
    selectedHostIdx: 0,
    selectedKeyIdx: 0,
    searchMode: false,
    searchQuery: "",
    selectedGroup: "ALL",
    statusMessage: t(initialCfg.lang).statusReady,
    statusType: "info"
  };

  let inModalWizard = false;

  const getFilteredHosts = (): HostProfile[] => {
    return listHosts({
      group: state.selectedGroup,
      query: state.searchQuery
    });
  };

  const getAvailableGroups = (): string[] => {
    const all = loadAllHosts();
    const groups = new Set<string>(["ALL"]);
    for (const h of all) {
      if (h.group) groups.add(h.group.toUpperCase());
    }
    return Array.from(groups);
  };

  const renderFrame = (): void => {
    if (inModalWizard) return;
    const cfg = getConfig();
    const dict = t(cfg.lang);
    const allHosts = loadAllHosts();
    const filteredHosts = getFilteredHosts();
    const keys = discoverSshKeys();

    if (state.selectedHostIdx >= filteredHosts.length) {
      state.selectedHostIdx = Math.max(0, filteredHosts.length - 1);
    }
    if (state.selectedKeyIdx >= keys.length) {
      state.selectedKeyIdx = Math.max(0, keys.length - 1);
    }

    const cols = Math.max(84, process.stdout.columns || 100);
    const rows = Math.max(24, process.stdout.rows || 30);

    const out: string[] = [];

    // 1. Top ASCII Emblem Header
    const bannerLines = renderBannerLines({
      version: MSSH_VERSION,
      lang: cfg.lang,
      sshVersion,
      hostsCount: allHosts.length,
      keysCount: keys.length,
      handoffMode: cfg.handoffMode
    });
    out.push(...bannerLines);
    out.push(horizontalLine(cols, "="));

    // 2. Navigation Tabs Bar
    const tabs: Array<{ id: ActiveTab; label: string }> = [
      { id: "hosts", label: dict.tabHosts },
      { id: "keys", label: dict.tabKeys },
      { id: "sync", label: dict.tabSync },
      { id: "settings", label: dict.tabSettings },
      { id: "help", label: dict.tabHelp }
    ];
    const tabLine =
      " " +
      tabs
        .map((tb) =>
          state.tab === tb.id ? theme.activeTab(tb.label) : theme.inactiveTab(tb.label)
        )
        .join("  ");
    out.push(tabLine);
    out.push(horizontalLine(cols, "-"));

    // 3. Main Content Area
    const bodyHeight = Math.max(10, rows - 14);

    if (state.tab === "hosts") {
      renderHostsTab(out, filteredHosts, cols, bodyHeight, state, cfg.lang);
    } else if (state.tab === "keys") {
      renderKeysTab(out, keys, cols, bodyHeight, state, cfg.lang);
    } else if (state.tab === "sync") {
      renderSyncTab(out, allHosts, cols, bodyHeight, cfg.lang);
    } else if (state.tab === "settings") {
      renderSettingsTab(out, cols, bodyHeight);
    } else {
      renderHelpTab(out, cols, bodyHeight, cfg.lang);
    }

    // 4. Bottom Status & Hotkey Bar
    out.push(horizontalLine(cols, "="));
    const statusBadge =
      state.statusType === "ok"
        ? theme.okTag()
        : state.statusType === "warn"
        ? theme.warnTag()
        : state.statusType === "err"
        ? theme.errTag()
        : theme.infoTag();
    out.push(` ${statusBadge} ${truncateVisible(state.statusMessage, cols - 10)}`);

    const hintBar =
      state.tab === "hosts"
        ? dict.hintHostsBar
        : state.tab === "keys"
        ? dict.hintKeysBar
        : state.tab === "sync"
        ? dict.hintSyncBar
        : dict.hintSettingsBar;
    out.push(` ${theme.accentBold("KEYS:")} ${theme.muted(truncateVisible(hintBar, cols - 8))}`);

    clearAndHome();
    process.stdout.write(out.join("\n"));
  };

  const pauseTuiForWizard = (): void => {
    inModalWizard = true;
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    leaveAltScreen();
  };

  const resumeTuiAfterWizard = (): void => {
    enterAltScreen();
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
      process.stdin.resume();
    }
    inModalWizard = false;
    renderFrame();
  };

  const cleanupAndExit = (code = 0): void => {
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
        // Ignore
      }
      process.stdin.pause();
    }
    leaveAltScreen();
    process.exit(code);
  };

  // Enter full-screen TUI mode
  enterAltScreen();
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdout.on("resize", () => {
    renderFrame();
  });

  renderFrame();

  process.stdin.on("data", async (chunk: Buffer) => {
    if (inModalWizard) return;
    const key = chunk.toString("utf8");
    const cfg = getConfig();
    const dict = t(cfg.lang);

    // Global Ctrl+C
    if (key === "\u0003") {
      cleanupAndExit(0);
      return;
    }

    // Handle active search input mode on Hosts tab
    if (state.searchMode) {
      if (key === "\r" || key === "\n" || key === "\u001b") {
        if (key === "\u001b") {
          state.searchQuery = "";
        }
        state.searchMode = false;
        state.selectedHostIdx = 0;
        renderFrame();
        return;
      }
      if (key === "\u007f" || key === "\b") {
        state.searchQuery = state.searchQuery.slice(0, -1);
        state.selectedHostIdx = 0;
        renderFrame();
        return;
      }
      if (key.length === 1 && key >= " " && key <= "~") {
        state.searchQuery += key;
        state.selectedHostIdx = 0;
        renderFrame();
      }
      return;
    }

    // Tab switching hotkeys
    if (key === "1") {
      state.tab = "hosts";
      renderFrame();
      return;
    }
    if (key === "2") {
      state.tab = "keys";
      renderFrame();
      return;
    }
    if (key === "3") {
      state.tab = "sync";
      renderFrame();
      return;
    }
    if (key === "4") {
      state.tab = "settings";
      renderFrame();
      return;
    }
    if (key === "?") {
      state.tab = "help";
      renderFrame();
      return;
    }
    if (key === "\t") {
      const order: ActiveTab[] = ["hosts", "keys", "sync", "settings", "help"];
      const nextIdx = (order.indexOf(state.tab) + 1) % order.length;
      state.tab = order[nextIdx];
      renderFrame();
      return;
    }

    if (key === "q" || key === "Q" || key === "\u001b") {
      if (state.searchQuery) {
        state.searchQuery = "";
        state.selectedHostIdx = 0;
        renderFrame();
        return;
      }
      cleanupAndExit(0);
      return;
    }

    // Tab-specific actions
    if (state.tab === "hosts") {
      const hosts = getFilteredHosts();
      if (key === "\u001b[A" || key === "k") {
        state.selectedHostIdx = Math.max(0, state.selectedHostIdx - 1);
        renderFrame();
        return;
      }
      if (key === "\u001b[B" || key === "j") {
        state.selectedHostIdx = Math.min(Math.max(0, hosts.length - 1), state.selectedHostIdx + 1);
        renderFrame();
        return;
      }
      if (key === "/") {
        state.searchMode = true;
        renderFrame();
        return;
      }
      if (key === "g" || key === "G") {
        const groups = getAvailableGroups();
        const curIdx = groups.indexOf(state.selectedGroup);
        state.selectedGroup = groups[(curIdx + 1) % groups.length];
        state.selectedHostIdx = 0;
        renderFrame();
        return;
      }

      // Connect (Inline Zero-Residency Handoff)
      if (key === "\r" || key === "\n") {
        const target = hosts[state.selectedHostIdx];
        if (!target) return;
        if (process.stdin.isTTY) {
          process.stdin.setRawMode(false);
          process.stdin.pause();
        }
        leaveAltScreen();
        await executeConnectionHandoff(target, { mode: cfg.handoffMode });
        return;
      }

      // Connect in Detached Terminal Window
      if (key === "w" || key === "W") {
        const target = hosts[state.selectedHostIdx];
        if (!target) return;
        if (process.stdin.isTTY) {
          process.stdin.setRawMode(false);
          process.stdin.pause();
        }
        leaveAltScreen();
        await executeConnectionHandoff(target, { mode: "window" });
        return;
      }

      // Add Host Wizard
      if (key === "a" || key === "A") {
        pauseTuiForWizard();
        const created = await runHostFormWizard();
        if (created) {
          state.statusMessage = `${dict.hostAdded}: ${created.alias} (${created.user}@${created.hostname})`;
          state.statusType = "ok";
        }
        resumeTuiAfterWizard();
        return;
      }

      // Edit Host Wizard
      if (key === "e" || key === "E") {
        const target = hosts[state.selectedHostIdx];
        if (!target) return;
        pauseTuiForWizard();
        const updated = await runHostFormWizard(target);
        if (updated) {
          state.statusMessage = `${dict.hostUpdated}: ${updated.alias}`;
          state.statusType = "ok";
        }
        resumeTuiAfterWizard();
        return;
      }

      // Delete Host
      if (key === "d" || key === "D") {
        const target = hosts[state.selectedHostIdx];
        if (!target) return;
        removeHost(target.alias);
        state.statusMessage = `${dict.hostRemoved}: ${target.alias}`;
        state.statusType = "warn";
        state.selectedHostIdx = Math.max(0, state.selectedHostIdx - 1);
        renderFrame();
        return;
      }

      // Test Host Pre-Flight Diagnostics
      if (key === "t" || key === "T") {
        const target = hosts[state.selectedHostIdx];
        if (!target) return;
        state.statusMessage = `Testing TCP & SSH config for '${target.alias}' (${target.hostname}:${target.port})...`;
        state.statusType = "info";
        renderFrame();
        const diag = await testHostConnection(target, 3500);
        if (diag.tcpReachable && diag.errors.length === 0) {
          state.statusMessage = `[PASS] ${target.alias} -> ${diag.resolvedIp || target.hostname}:${target.port} reachable (${diag.latencyMs}ms) | Key: ${
            diag.keyPermissionsOk ? "SECURE" : "WARN"
          }`;
          state.statusType = "ok";
        } else {
          state.statusMessage = `[FAIL] ${target.alias}: ${diag.errors.join("; ") || diag.warnings.join("; ")}`;
          state.statusType = "err";
        }
        renderFrame();
        return;
      }
    }

    // KEYS Tab Actions
    if (state.tab === "keys") {
      const keys = discoverSshKeys();
      if (key === "\u001b[A" || key === "k") {
        state.selectedKeyIdx = Math.max(0, state.selectedKeyIdx - 1);
        renderFrame();
        return;
      }
      if (key === "\u001b[B" || key === "j") {
        state.selectedKeyIdx = Math.min(Math.max(0, keys.length - 1), state.selectedKeyIdx + 1);
        renderFrame();
        return;
      }
      if (key === "g" || key === "G") {
        pauseTuiForWizard();
        const createdKey = await runKeyGenWizard();
        if (createdKey) {
          state.statusMessage = `${dict.keyGenerated}: ${createdKey.name} (${createdKey.type})`;
          state.statusType = "ok";
        }
        resumeTuiAfterWizard();
        return;
      }
      if (key === "f" || key === "F") {
        const targetKey = keys[state.selectedKeyIdx];
        if (targetKey && targetKey.hasPrivateKey) {
          const res = fixKeyPermissions(targetKey.privateKeyPath);
          state.statusMessage = res.message;
          state.statusType = res.success ? "ok" : "err";
        } else {
          const reports = fixAllDiscoveredKeyPermissions();
          state.statusMessage = `${dict.keyPermissionsFixed} (${reports.length} keys processed)`;
          state.statusType = "ok";
        }
        renderFrame();
        return;
      }
      if (key === "c" || key === "C") {
        const targetKey = keys[state.selectedKeyIdx];
        if (targetKey && targetKey.publicKeyContent) {
          const copied = copyPublicKeyToClipboard(targetKey.publicKeyContent);
          state.statusMessage = copied
            ? `Public key '${targetKey.name}.pub' copied to system clipboard.`
            : `Clipboard utility unavailable; view public key in inspector panel.`;
          state.statusType = copied ? "ok" : "warn";
          renderFrame();
        }
        return;
      }
      if (key === "p" || key === "P") {
        const targetKey = keys[state.selectedKeyIdx];
        const allHosts = loadAllHosts();
        if (!targetKey || allHosts.length === 0) {
          state.statusMessage = "Add at least one host and one SSH key before deploying.";
          state.statusType = "warn";
          renderFrame();
          return;
        }
        const targetHost = allHosts[state.selectedHostIdx] || allHosts[0];
        pauseTuiForWizard();
        process.stdout.write(
          `\n${theme.execTag()} Deploying '${targetKey.name}.pub' to ${targetHost.alias} (${targetHost.user}@${targetHost.hostname})...\n`
        );
        const deployRes = deployPublicKeyToHost(targetHost, targetKey.name);
        state.statusMessage = deployRes.message;
        state.statusType = deployRes.success ? "ok" : "err";
        resumeTuiAfterWizard();
        return;
      }
    }

    // SYNC Tab Actions
    if (state.tab === "sync") {
      if (key === "s" || key === "S") {
        const hosts = loadAllHosts();
        const targetPath = syncToSshConfig(hosts);
        state.statusMessage = `${dict.syncCompleted}: ${targetPath} (${hosts.length} hosts)`;
        state.statusType = "ok";
        renderFrame();
        return;
      }
      if (key === "i" || key === "I") {
        const discovered = parseSshConfigFile();
        let count = 0;
        for (const h of discovered) {
          upsertHost(h);
          count++;
        }
        state.statusMessage = `${dict.importCompleted} (${count} hosts imported)`;
        state.statusType = "ok";
        renderFrame();
        return;
      }
      if (key === "b" || key === "B") {
        const backupPath = path.join(getMsshHome(), "mssh-backup.json");
        const count = exportProfilesToFile(backupPath);
        state.statusMessage = `Exported ${count} hosts to ${backupPath}`;
        state.statusType = "ok";
        renderFrame();
        return;
      }
    }

    // SETTINGS Tab Actions
    if (state.tab === "settings") {
      if (key === "l" || key === "L") {
        const nextLang = cfg.lang === "tr" ? "en" : "tr";
        updateConfig({ lang: nextLang });
        state.statusMessage =
          nextLang === "tr" ? "Arayuz dili Turkce (TR) olarak ayarlandi." : "Interface language set to English (EN).";
        state.statusType = "ok";
        renderFrame();
        return;
      }
      if (key === "m" || key === "M") {
        const nextMode: HandoffMode = cfg.handoffMode === "inline" ? "window" : "inline";
        updateConfig({ handoffMode: nextMode });
        state.statusMessage = `Default handoff mode switched to: ${nextMode.toUpperCase()}`;
        state.statusType = "ok";
        renderFrame();
        return;
      }
      if (key === "a" || key === "A") {
        const modes: AnimationMode[] = ["on", "fast", "off"];
        const nextAnim = modes[(modes.indexOf(cfg.animations) + 1) % modes.length];
        updateConfig({ animations: nextAnim });
        state.statusMessage = `Terminal animations mode set to: ${nextAnim.toUpperCase()}`;
        state.statusType = "ok";
        renderFrame();
        return;
      }
      if (key === "x" || key === "X") {
        const nextAllow = !cfg.mcpPolicy.allowRemoteExec;
        updateConfig({
          mcpPolicy: {
            ...cfg.mcpPolicy,
            allowRemoteExec: nextAllow
          }
        });
        state.statusMessage = `MCP AI Remote Command Execution set to: ${nextAllow ? "ENABLED" : "DISABLED"}`;
        state.statusType = nextAllow ? "ok" : "warn";
        renderFrame();
        return;
      }
    }
  });
}

function renderHostsTab(
  out: string[],
  hosts: HostProfile[],
  cols: number,
  bodyHeight: number,
  state: DashboardState,
  lang: "tr" | "en"
): void {
  const dict = t(lang);

  // Filter & Search Bar
  const searchBox = state.searchMode
    ? theme.highlight(`[SEARCH: ${state.searchQuery}_]`)
    : state.searchQuery
    ? theme.accent(`[FILTER: "${state.searchQuery}" (ESC to clear)]`)
    : theme.muted(`[/: ${dict.searchPlaceholder}]`);
  const groupPill = `${theme.muted(dict.filterGroup + ":")} ${theme.accentBold(`[${state.selectedGroup}]`)}`;
  out.push(` ${groupPill}   ${searchBox}`);
  out.push(horizontalLine(cols, "-"));

  const leftWidth = Math.max(38, Math.floor(cols * 0.46));
  const rightWidth = Math.max(36, cols - leftWidth - 5);

  const selectedHost = hosts[state.selectedHostIdx];

  // Build Left Column (Host List)
  const leftLines: string[] = [];
  const headerLeft = ` ${"ALIAS".padEnd(15, " ")} ${"TARGET".padEnd(leftWidth - 25, " ")} ${"GRP".padEnd(6, " ")}`;
  leftLines.push(theme.muted(truncateVisible(headerLeft, leftWidth)));

  if (hosts.length === 0) {
    leftLines.push("");
    leftLines.push(` ${theme.warnTag()} ${truncateVisible(dict.noHostsFound, leftWidth - 8)}`);
  } else {
    const maxVisible = bodyHeight - 2;
    const startIdx = Math.max(
      0,
      Math.min(state.selectedHostIdx - Math.floor(maxVisible / 2), hosts.length - maxVisible)
    );
    const visibleSlice = hosts.slice(startIdx, startIdx + maxVisible);

    visibleSlice.forEach((h, idx) => {
      const actualIdx = startIdx + idx;
      const isSelected = actualIdx === state.selectedHostIdx;
      const prefix = isSelected ? ">" : " ";
      const aliasCol = truncateVisible(h.alias, 14).padEnd(15, " ");
      const targetSpec = `${h.user}@${h.hostname}:${h.port}`;
      const targetCol = truncateVisible(targetSpec, Math.max(10, leftWidth - 25)).padEnd(
        Math.max(10, leftWidth - 25),
        " "
      );
      const grpCol = truncateVisible(h.group || "DEF", 6).padEnd(6, " ");
      const rawLine = `${prefix} ${aliasCol} ${targetCol} ${grpCol}`;
      leftLines.push(
        isSelected
          ? theme.selectedRow(padRightVisible(rawLine, leftWidth))
          : `${theme.white("  " + aliasCol)} ${theme.secondary(targetCol)} ${theme.muted(grpCol)}`
      );
    });
  }

  // Build Right Column (Host Inspector)
  const rightLines: string[] = [];
  rightLines.push(theme.accentBold(truncateVisible(dict.hostInspector, rightWidth)));

  if (selectedHost) {
    const kv = (label: string, value: string) =>
      `${theme.muted(label.padEnd(20, " "))}: ${truncateVisible(value, rightWidth - 23)}`;

    rightLines.push(kv(dict.fieldAlias, theme.accentBold(selectedHost.alias)));
    rightLines.push(kv(dict.fieldHostname, theme.white(selectedHost.hostname)));
    rightLines.push(kv(dict.fieldUser, theme.white(selectedHost.user)));
    rightLines.push(kv(dict.fieldPort, theme.white(String(selectedHost.port))));
    rightLines.push(
      kv(
        dict.fieldIdentityFile,
        selectedHost.identityFile ? theme.accent(selectedHost.identityFile) : theme.muted("Default / Agent")
      )
    );
    rightLines.push(
      kv(
        dict.fieldProxyJump,
        selectedHost.proxyJump ? theme.highlight(selectedHost.proxyJump) : theme.muted("-")
      )
    );
    rightLines.push(
      kv(
        dict.fieldForwards,
        selectedHost.forwards.length
          ? theme.secondary(formatForwardsInput(selectedHost.forwards))
          : theme.muted("-")
      )
    );
    rightLines.push(kv(dict.fieldGroup, theme.white(selectedHost.group)));
    rightLines.push(
      kv(
        dict.fieldTags,
        selectedHost.tags.length ? selectedHost.tags.join(", ") : "-"
      )
    );
    rightLines.push(
      kv(
        dict.fieldAllowMcpExec,
        selectedHost.allowMcpExec !== false ? theme.success("ALLOWED") : theme.danger("BLOCKED")
      )
    );
    rightLines.push(
      kv(
        dict.fieldLastConnected,
        selectedHost.lastConnectedAt
          ? `${selectedHost.lastConnectedAt.slice(0, 19).replace("T", " ")} (${selectedHost.connectionCount}x)`
          : dict.neverConnected
      )
    );
    if (selectedHost.description) {
      rightLines.push(kv(dict.fieldDescription, selectedHost.description));
    }
    rightLines.push("");
    rightLines.push(theme.accentBold(dict.resolvedSshCommand + ":"));
    const cmdStr = formatSshCommandForDisplay(selectedHost);
    rightLines.push(theme.success(truncateVisible(cmdStr, rightWidth)));
  } else {
    rightLines.push(theme.muted("-"));
  }

  for (let i = 0; i < bodyHeight; i++) {
    const l = padRightVisible(leftLines[i] || "", leftWidth);
    const r = rightLines[i] || "";
    out.push(`${l} ${theme.border("|")} ${r}`);
  }
}

function renderKeysTab(
  out: string[],
  keys: SshKeyInfo[],
  cols: number,
  bodyHeight: number,
  state: DashboardState,
  lang: "tr" | "en"
): void {
  const dict = t(lang);
  const leftWidth = Math.max(36, Math.floor(cols * 0.42));
  const rightWidth = Math.max(38, cols - leftWidth - 5);

  const leftLines: string[] = [];
  leftLines.push(theme.muted(` ${"KEY NAME".padEnd(20, " ")} ${"TYPE".padEnd(9, " ")} STATUS`));

  if (keys.length === 0) {
    leftLines.push("");
    leftLines.push(` ${theme.warnTag()} ${truncateVisible(dict.noKeysFound, leftWidth - 8)}`);
  } else {
    keys.slice(0, bodyHeight - 1).forEach((k, idx) => {
      const isSelected = idx === state.selectedKeyIdx;
      const permStr = k.permissionsSecure ? "[SECURE]" : "[OPEN!]";
      const line = `${isSelected ? ">" : " "} ${truncateVisible(k.name, 19).padEnd(20, " ")} ${k.type.padEnd(
        9,
        " "
      )} ${permStr}`;
      leftLines.push(
        isSelected
          ? theme.selectedRow(padRightVisible(line, leftWidth))
          : `${theme.white("  " + truncateVisible(k.name, 19).padEnd(20, " "))} ${theme.accent(
              k.type.padEnd(9, " ")
            )} ${k.permissionsSecure ? theme.success(permStr) : theme.warning(permStr)}`
      );
    });
  }

  const rightLines: string[] = [];
  const selectedKey = keys[state.selectedKeyIdx];
  rightLines.push(theme.accentBold("SSH KEY INSPECTOR & PERMISSIONS"));

  if (selectedKey) {
    rightLines.push(`${theme.muted("Key Name       ")}: ${theme.accentBold(selectedKey.name)}`);
    rightLines.push(`${theme.muted("Algorithm      ")}: ${theme.white(selectedKey.type)}`);
    rightLines.push(`${theme.muted("Private Key    ")}: ${selectedKey.privateKeyPath}`);
    rightLines.push(
      `${theme.muted("Public Key     ")}: ${selectedKey.publicKeyPath || "Not found (.pub missing)"}`
    );
    rightLines.push(
      `${theme.muted("OS Permissions ")}: ${
        selectedKey.permissionsSecure
          ? `${theme.okTag()} ${selectedKey.permissionDetail}`
          : `${theme.warnTag()} ${selectedKey.permissionDetail} (Press [F] to repair)`
      }`
    );
    rightLines.push(
      `${theme.muted("Fingerprint    ")}: ${theme.secondary(selectedKey.fingerprint || "N/A")}`
    );
    rightLines.push(`${theme.muted("Comment        ")}: ${selectedKey.comment || "-"}`);
    rightLines.push("");
    rightLines.push(theme.accentBold("PUBLIC KEY (.PUB) PREVIEW:"));
    if (selectedKey.publicKeyContent) {
      const pub = selectedKey.publicKeyContent;
      rightLines.push(theme.muted(truncateVisible(pub, rightWidth)));
    } else {
      rightLines.push(theme.muted("No public key content available."));
    }
  }

  for (let i = 0; i < bodyHeight; i++) {
    const l = padRightVisible(leftLines[i] || "", leftWidth);
    const r = rightLines[i] || "";
    out.push(`${l} ${theme.border("|")} ${r}`);
  }
}

function renderSyncTab(
  out: string[],
  hosts: HostProfile[],
  cols: number,
  bodyHeight: number,
  lang: "tr" | "en"
): void {
  const sshCfgPath = getSshConfigPath();
  const lines: string[] = [];
  lines.push(
    ` ${theme.accentBold("OPENSSH CONFIG SYNCHRONIZATION")} ${theme.muted("->")} ${theme.white(sshCfgPath)}`
  );
  lines.push(
    ` ${theme.muted(
      lang === "tr"
        ? "MSSH profilleri ~/.ssh/config dosyasina senkronize edilerek dogal 'ssh <alias>' ve VS Code Remote-SSH ile uyumlu calisir."
        : "MSSH profiles synchronize cleanly into ~/.ssh/config so native 'ssh <alias>', scp, and VS Code Remote-SSH work out of the box."
    )}`
  );
  lines.push(horizontalLine(cols, "-"));

  if (hosts.length === 0) {
    lines.push(` ${theme.infoTag()} No MSSH hosts registered yet. Press [I] to import existing hosts from ~/.ssh/config.`);
  } else {
    const preview = hosts
      .slice(0, 4)
      .map(formatHostToSshConfigBlock)
      .join("\n\n")
      .split("\n");
    for (const pLine of preview.slice(0, bodyHeight - 4)) {
      lines.push(`   ${theme.secondary(truncateVisible(pLine, cols - 6))}`);
    }
  }

  while (lines.length < bodyHeight) {
    lines.push("");
  }
  out.push(...lines.slice(0, bodyHeight));
}

function renderSettingsTab(out: string[], cols: number, bodyHeight: number): void {
  const cfg = getConfig();
  const lines: string[] = [];
  lines.push(` ${theme.accentBold("MSSH RUNTIME CONFIGURATION & MCP AI SERVER POLICY")}`);
  lines.push(horizontalLine(cols, "-"));
  lines.push(
    `   ${theme.white("[L]")} Language / Dil                  : ${theme.accentBold(
      cfg.lang === "tr" ? "TURKCE (TR)" : "ENGLISH (EN)"
    )}`
  );
  lines.push(
    `   ${theme.white("[M]")} Default Connection Handoff Mode : ${theme.accentBold(
      cfg.handoffMode === "inline"
        ? "INLINE (Zero-Residency 0 MB RAM Direct Handoff)"
        : "WINDOW (Detached OS Terminal Window)"
    )}`
  );
  lines.push(
    `   ${theme.white("[A]")} Startup & Handoff Animations    : ${theme.accentBold(
      cfg.animations.toUpperCase()
    )}`
  );
  lines.push(
    `   ${theme.white("[X]")} MCP AI Remote Command Execution : ${
      cfg.mcpPolicy.allowRemoteExec
        ? theme.success("ENABLED (Authorized hosts allow AI command exec)")
        : theme.warning("DISABLED (AI can manage & launch windows only)")
    }`
  );
  lines.push("");
  lines.push(` ${theme.accentBold("MODEL CONTEXT PROTOCOL (MCP) CLIENT CONFIGURATION:")}`);
  lines.push(`   ${theme.muted('Add to claude_desktop_config.json / Cursor / Antigravity MCP settings:')}`);
  lines.push(`   ${theme.secondary('{ "mcpServers": { "mssh": { "command": "mssh", "args": ["mcp"] } } }')}`);

  while (lines.length < bodyHeight) {
    lines.push("");
  }
  out.push(...lines.slice(0, bodyHeight));
}

function renderHelpTab(out: string[], cols: number, bodyHeight: number, lang: "tr" | "en"): void {
  const lines: string[] = [];
  lines.push(
    ` ${theme.accentBold(
      lang === "tr" ? "MSSH KLAVYE KISAYOLLARI VE CLI KOMUT REHBERI" : "MSSH KEYBOARD SHORTCUTS & CLI QUICK REFERENCE"
    )}`
  );
  lines.push(horizontalLine(cols, "-"));
  lines.push(`   ${theme.accentBold("TUI HOTKEYS:")}`);
  lines.push(`   ${theme.white("Enter      ")} : Connect via native OpenSSH and terminate MSSH (0 MB RAM)`);
  lines.push(`   ${theme.white("W          ")} : Open SSH connection in a new OS terminal window and exit MSSH`);
  lines.push(`   ${theme.white("/          ")} : Live fuzzy search across alias, IP, username, group, and tags`);
  lines.push(`   ${theme.white("G          ")} : Cycle group filter (ALL / PROD / STAGING / DEV)`);
  lines.push(`   ${theme.white("A / E / D  ")} : Add new host / Edit selected host / Delete selected host`);
  lines.push(`   ${theme.white("T          ")} : Run TCP socket latency & SSH key permission diagnostics`);
  lines.push(`   ${theme.white("1-4 / Tab  ")} : Switch between Hosts, SSH Keys, Config Sync, and Settings`);
  lines.push("");
  lines.push(`   ${theme.accentBold("DIRECT CLI COMMANDS:")}`);
  lines.push(`   ${theme.secondary("mssh <alias> [-w]              ")} : Instant connection handoff to <alias>`);
  lines.push(`   ${theme.secondary("mssh add <alias> --host <ip>   ")} : Register host directly from command line`);
  lines.push(`   ${theme.secondary("mssh ls [--group PROD] [--json]")} : List configured servers in ASCII table or JSON`);
  lines.push(`   ${theme.secondary("mssh key ls | gen | fix | copy ")} : Full SSH key lifecycle & permission repair`);
  lines.push(`   ${theme.secondary("mssh mcp | mssh mcp-config     ")} : Start MCP AI server or print client JSON`);
  lines.push(`   ${theme.secondary("mssh doctor                    ")} : Run full cross-platform system health check`);

  while (lines.length < bodyHeight) {
    lines.push("");
  }
  out.push(...lines.slice(0, bodyHeight));
}
