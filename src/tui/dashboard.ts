import path from "node:path";
import {
  detectOpenSshVersion,
  executeConnectionHandoff,
  executeSftpHandoff,
  formatSshCommandForDisplay,
  testHostConnection
} from "../core/connector";
import { importDiscoveredConnections } from "../core/discovery";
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
import { getSshConfigPath, syncToSshConfig } from "../core/sshConfigSync";
import {
  MSSH_VERSION,
  exportProfilesToFile,
  getConfig,
  getMsshHome,
  importProfilesFromFile,
  listHosts,
  loadAllHosts,
  removeHost,
  togglePinHost,
  updateConfig,
  upsertHost
} from "../core/store";
import { AnimationMode, HandoffMode, HostProfile } from "../core/types";
import {
  DOCKER_UPDATE_EXIT_CODE,
  dockerUpdateHelp,
  isDocker,
  isDockerWrapperActive
} from "../core/runtime";
import { checkRemoteVersion, performSelfUpdate } from "../core/updater";
import { playStartupAnimation } from "../ui/animations";
import { renderBannerLines } from "../ui/banner";
import {
  horizontalLine,
  padRightVisible,
  renderFrameAtomic,
  stripAnsi,
  theme,
  truncateVisible
} from "../ui/theme";
import { formatForwardsInput, parseForwardSpecs } from "./forms";
import { InlineRowBuilder, buildTabBarLayout } from "./layout";
import {
  HitboxRegistry,
  ParsedInputEvent,
  disableMouseAndLeaveAltScreen,
  enableMouseAndAltScreen,
  parseTerminalInputChunk,
  TerminalInputBuffer
} from "./input";

export type ScreenTab = "hosts" | "form" | "scan" | "keys" | "settings";

export interface HostFormDraft {
  editingOriginalAlias?: string;
  alias: string;
  hostname: string;
  user: string;
  port: string;
  identityFile: string;
  group: string;
  proxyOrForwards: string;
  hasTypedInCurrentRow: boolean;
}

export interface UiItem {
  num: number;
  label: string;
  rightText?: string;
  isAction?: boolean;
  isTextField?: boolean;
  onCycle?: (dir: 1 | -1) => void;
  onActivate: () => void | Promise<void>;
}

interface TuiState {
  runtimeVersion: string;
  showOnboarding: boolean;
  onboardingCursor: number;
  tab: ScreenTab;
  cursorByTab: Record<ScreenTab, number>;
  selectedKeyIdx: number;
  searchActive: boolean;
  searchQuery: string;
  selectedGroup: string;
  statusMessage: string;
  statusType: "info" | "ok" | "warn" | "err";
  form: HostFormDraft;
}

const GROUPS_CYCLE = ["DEFAULT", "PROD", "STAGING", "DEV", "LAN"];

export function getFormTextFieldProp(
  rowIndex: number
): "alias" | "hostname" | "user" | "port" | "proxyOrForwards" | null {
  if (rowIndex === 0) return "alias";
  if (rowIndex === 1) return "hostname";
  if (rowIndex === 2) return "user";
  if (rowIndex === 3) return "port";
  if (rowIndex === 6) return "proxyOrForwards";
  return null;
}

export function createDefaultFormDraft(existing?: HostProfile, isClone = false): HostFormDraft {
  const cfg = getConfig();
  return {
    editingOriginalAlias: isClone ? undefined : existing?.alias,
    alias: existing ? (isClone ? `${existing.alias}-2` : existing.alias) : "",
    hostname: existing?.hostname || "",
    user: existing?.user || cfg.defaultUser || "root",
    port: String(existing?.port || cfg.defaultPort || 22),
    identityFile: existing?.identityFile || "",
    group: existing?.group || "DEFAULT",
    proxyOrForwards: existing
      ? [
        existing.proxyJump ? `J:${existing.proxyJump}` : "",
        formatForwardsInput(existing.forwards)
      ]
        .filter(Boolean)
        .join(", ")
      : "",
    hasTypedInCurrentRow: false
  };
}

export async function startInteractiveDashboard(): Promise<void> {
  const initialCfg = getConfig();
  const initialHosts = loadAllHosts();
  const initialKeys = discoverSshKeys();
  const sshVersion = detectOpenSshVersion();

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

  const isTrInit = initialCfg.lang === "tr";
  const state: TuiState = {
    runtimeVersion: MSSH_VERSION,
    showOnboarding: !initialCfg.firstRunCompleted,
    onboardingCursor: 0,
    tab: "hosts",
    cursorByTab: {
      hosts: 0,
      form: 0,
      scan: 0,
      keys: 0,
      settings: 0
    },
    selectedKeyIdx: 0,
    searchActive: false,
    searchQuery: "",
    selectedGroup: "ALL",
    statusMessage: isTrInit
      ? "Fare ile tiklayin, Ok tuslari (Yukari/Asagi + Enter) veya 1-9 rakamlarini kullanin."
      : "Click with mouse, use Arrow keys (Up/Down + Enter), or press 1-9 number shortcuts.",
    statusType: "info",
    form: createDefaultFormDraft()
  };

  if (initialCfg.autoCheckUpdates) {
    checkRemoteVersion(2200)
      .then((up) => {
        if (up.updateAvailable && up.latestVersion) {
          const isTr = getConfig().lang === "tr";
          state.statusMessage = isDocker() && !isDockerWrapperActive()
            ? isTr
              ? `Yeni surum mevcut: v${up.latestVersion} (Ana makinede imaji guncelleyin)`
              : `New version available: v${up.latestVersion} (update the Docker image on the host)`
            : isTr
              ? `Yeni surum mevcut: v${up.latestVersion} (Ayarlar sekmesinden [6] ile guncelleyin)`
              : `New version available: v${up.latestVersion} (Update in Settings tab via [6])`;
          state.statusType = "warn";
          render();
        }
      })
      .catch(() => { });
  }

  const hitboxes = new HitboxRegistry();
  let currentItems: UiItem[] = [];
  let inExternalProcess = false;

  const setStatus = (msg: string, type: "info" | "ok" | "warn" | "err" = "info") => {
    state.statusMessage = msg;
    state.statusType = type;
  };

  const getFilteredHosts = (): HostProfile[] => {
    return listHosts({
      group: state.selectedGroup,
      query: state.searchQuery
    });
  };

  const getSelectedHost = (): HostProfile | undefined => {
    const hosts = getFilteredHosts();
    const cursor = state.cursorByTab.hosts;
    if (cursor >= 0 && cursor < hosts.length) {
      return hosts[cursor];
    }
    return hosts[0];
  };

  const cleanupAndExit = (code = 0): void => {
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
      process.stdin.pause();
    }
    disableMouseAndLeaveAltScreen();
    process.exit(code);
  };

  const connectToHost = async (host: HostProfile, modeOverride?: HandoffMode): Promise<void> => {
    const cfg = getConfig();
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
      process.stdin.pause();
    }
    disableMouseAndLeaveAltScreen();
    await executeConnectionHandoff(host, { mode: modeOverride || cfg.handoffMode });
  };

  const openSftpToHost = async (host: HostProfile): Promise<void> => {
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
      process.stdin.pause();
    }
    disableMouseAndLeaveAltScreen();
    await executeSftpHandoff(host);
  };

  const triggerHistoryImport = (): void => {
    const isTr = getConfig().lang === "tr";
    const res = importDiscoveredConnections();
    if (res.imported > 0) {
      setStatus(
        isTr
          ? `${res.imported} yeni SSH baglantisi bulundu ve listeye eklendi (Toplam: ${res.totalDiscovered}).`
          : `Imported ${res.imported} new SSH connection(s) into your list (${res.totalDiscovered} discovered).`,
        "ok"
      );
      state.tab = "hosts";
      state.cursorByTab.hosts = 0;
    } else {
      setStatus(
        isTr
          ? `Yeni eklenecek farkli bir SSH gecmisi bulunamadi (Taranan: ${res.totalDiscovered}).`
          : `No new unimported SSH connections found (Scanned: ${res.totalDiscovered}).`,
        "info"
      );
    }
    render();
  };

  const triggerLanScan = async (): Promise<void> => {
    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    const subnets = detectLocalSubnets();
    const subnetLabel = subnets.length > 0 ? subnets[0].cidrBase : "LAN /24";
    setStatus(
      isTr
        ? `Yerel ag (${subnetLabel}) uzerindeki acik SSH sunuculari taraniyor...`
        : `Scanning local network (${subnetLabel}) for active SSH servers...`,
      "info"
    );
    render();

    const found = await scanNetworkForSshServers({
      onProgress: (scanned, total, count) => {
        setStatus(
          isTr
            ? `Ag taraniyor: ${scanned}/${total} IP kontrol edildi | Bulunan SSH: ${count}`
            : `Scanning LAN: ${scanned}/${total} IPs checked | Found SSH: ${count}`,
          "info"
        );
        render();
      }
    });

    const added = importScannedLanHosts(found, cfg.defaultUser);
    setStatus(
      isTr
        ? `Ag taramasi tamamlandi: ${found.length} acik SSH sunucusu bulundu, +${added} yeni eklendi.`
        : `Network scan complete: ${found.length} SSH server(s) found, +${added} new added.`,
      found.length > 0 ? "ok" : "warn"
    );
    if (added > 0) {
      state.tab = "hosts";
      state.cursorByTab.hosts = 0;
    }
    render();
  };

  const triggerHostTest = async (host?: HostProfile): Promise<void> => {
    const target = host || getSelectedHost();
    const isTr = getConfig().lang === "tr";
    if (!target) {
      setStatus(isTr ? "Test edilecek sunucu secilmedi." : "No host selected to test.", "warn");
      render();
      return;
    }
    setStatus(
      isTr
        ? `'${target.alias}' (${target.hostname}:${target.port}) baglantisi test ediliyor...`
        : `Testing connection to '${target.alias}' (${target.hostname}:${target.port})...`,
      "info"
    );
    render();

    const diag = await testHostConnection(target, 3500);
    if (diag.tcpReachable && diag.errors.length === 0) {
      setStatus(
        isTr
          ? `[BASARILI] ${target.alias} (${diag.resolvedIp || target.hostname}:${target.port}) erisilebilir! Gecikme: ${diag.latencyMs}ms`
          : `[ONLINE] ${target.alias} (${diag.resolvedIp || target.hostname}:${target.port}) reachable! Latency: ${diag.latencyMs}ms`,
        "ok"
      );
    } else {
      setStatus(
        `[HATA / ERR] ${target.alias}: ${diag.errors.join("; ") || diag.warnings.join("; ")}`,
        "err"
      );
    }
    render();
  };

  const triggerBatchHealthCheck = async (): Promise<void> => {
    const isTr = getConfig().lang === "tr";
    const hosts = loadAllHosts();
    if (hosts.length === 0) {
      setStatus(
        isTr ? "Kontrol edilecek kayitli sunucu yok." : "No saved hosts to check.",
        "warn"
      );
      render();
      return;
    }

    setStatus(
      isTr
        ? `${hosts.length} sunucunun erisilebilirlik ve gecikme testi yapiliyor...`
        : `Running batch reachability test across ${hosts.length} host(s)...`,
      "info"
    );
    render();

    const results = await Promise.all(hosts.map((h) => testHostConnection(h, 2200)));
    const online = results.filter((r) => r.tcpReachable);
    const summary = results
      .slice(0, 5)
      .map((r) => `${r.alias}:${r.tcpReachable ? `${r.latencyMs}ms` : "OFF"}`)
      .join(" | ");

    setStatus(
      isTr
        ? `Toplu Test: ${online.length}/${hosts.length} sunucu aktif (${summary})`
        : `Batch Check: ${online.length}/${hosts.length} online (${summary})`,
      online.length === hosts.length ? "ok" : "warn"
    );
    render();
  };

  const openAddForm = (existing?: HostProfile, isClone = false): void => {
    const isTr = getConfig().lang === "tr";
    state.form = createDefaultFormDraft(existing, isClone);
    state.tab = "form";
    state.cursorByTab.form = 0;
    setStatus(
      isTr
        ? "Dogrudan klavyeden yazmaya baslayabilirsiniz. Sonraki alana gecmek icin Enter veya Asagi Ok tusuna basin."
        : "Start typing directly on your keyboard. Press Enter or Down Arrow to move to the next field.",
      "info"
    );
    render();
  };

  const saveFormAndOptionallyConnect = async (connectNow: boolean): Promise<void> => {
    const isTr = getConfig().lang === "tr";
    const draft = state.form;

    let rawHost = draft.hostname.trim();
    let user = draft.user.trim() || "root";
    let port = Number(draft.port) || 22;

    if (rawHost.includes("@")) {
      const [uPart, hPart] = rawHost.split("@");
      if (uPart && hPart) {
        user = uPart.trim();
        rawHost = hPart.trim();
      }
    }
    if (rawHost.includes(":") && !rawHost.startsWith("[")) {
      const [hPart, pPart] = rawHost.split(":");
      const parsedPort = Number(pPart);
      if (hPart && Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
        rawHost = hPart.trim();
        port = parsedPort;
      }
    }

    if (!rawHost) {
      setStatus(
        isTr
          ? "Lutfen [2] IP Adresi veya Hostname alanini klavyeden yazin (ornek: 192.168.1.50)."
          : "Please type the [2] IP Address or Hostname (e.g. 192.168.1.50).",
        "warn"
      );
      state.cursorByTab.form = 1;
      state.form.hasTypedInCurrentRow = false;
      render();
      return;
    }

    const alias =
      draft.alias.trim().replace(/\s+/g, "-") ||
      rawHost.replace(/[^A-Za-z0-9._-]/g, "-");

    let proxyJump: string | undefined;
    const rawExtra = draft.proxyOrForwards.trim();
    const forwardTokens: string[] = [];
    if (rawExtra && rawExtra !== "-") {
      for (const part of rawExtra.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (part.toUpperCase().startsWith("J:")) {
          proxyJump = part.slice(2).trim();
        } else {
          forwardTokens.push(part);
        }
      }
    }

    try {
      if (
        draft.editingOriginalAlias &&
        draft.editingOriginalAlias.toLowerCase() !== alias.toLowerCase()
      ) {
        removeHost(draft.editingOriginalAlias);
      }

      const { profile } = upsertHost({
        alias,
        hostname: rawHost,
        user,
        port,
        identityFile: draft.identityFile.trim() || undefined,
        group: draft.group.trim() || "DEFAULT",
        proxyJump,
        forwards: parseForwardSpecs(forwardTokens.join(", "))
      });

      setStatus(
        isTr
          ? `Sunucu kaydedildi: ${profile.alias} (${profile.user}@${profile.hostname}:${profile.port})`
          : `Host saved: ${profile.alias} (${profile.user}@${profile.hostname}:${profile.port})`,
        "ok"
      );

      if (connectNow) {
        await connectToHost(profile);
        return;
      }

      state.tab = "hosts";
      const updatedList = getFilteredHosts();
      const idx = updatedList.findIndex((h) => h.alias === profile.alias);
      state.cursorByTab.hosts = idx >= 0 ? idx : 0;
      render();
    } catch (err) {
      setStatus((err as Error).message, "err");
      render();
    }
  };

  const buildScreenItems = (): UiItem[] => {
    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    const items: UiItem[] = [];

    if (state.tab === "hosts") {
      const hosts = getFilteredHosts();
      hosts.forEach((h, idx) => {
        const pinPrefix = h.pinned ? "[*] " : "";
        const keyBadge = h.identityFile ? `Key:${path.basename(h.identityFile)}` : "";
        const jumpBadge = h.proxyJump ? `Jump:${h.proxyJump}` : "";
        const extra = [h.group, keyBadge, jumpBadge].filter(Boolean).join(" | ");
        items.push({
          num: idx + 1,
          label: `${(pinPrefix + h.alias).padEnd(20, " ")} ${h.user}@${h.hostname}:${h.port}`,
          rightText: extra,
          onActivate: async () => {
            await connectToHost(h);
          }
        });
      });

      items.push({
        num: items.length + 1,
        label: isTr ? "[+] Yeni Sunucu Ekle" : "[+] Add New SSH Server",
        rightText: isTr ? "Formu Ac" : "Open Form",
        isAction: true,
        onActivate: () => openAddForm()
      });
      items.push({
        num: items.length + 1,
        label: isTr
          ? "[*] LAN'da SSH Sunucularini Tara"
          : "[*] Scan LAN for SSH Servers",
        rightText: isTr ? "LAN Tarama" : "LAN Scan",
        isAction: true,
        onActivate: async () => {
          await triggerLanScan();
        }
      });
      items.push({
        num: items.length + 1,
        label: isTr
          ? "[*] Onceki SSH Baglantilarini Al"
          : "[*] Import Previous SSH Connections",
        rightText: isTr ? "Gecmis & Config" : "History & Config",
        isAction: true,
        onActivate: () => triggerHistoryImport()
      });

      return items;
    }

    if (state.tab === "form") {
      const keys = discoverSshKeys();
      const d = state.form;
      const curRow = state.cursorByTab.form || 0;

      const fmtTextVal = (val: string, placeholder: string, rowIdx: number) => {
        const isCurrent = curRow === rowIdx;
        if (isCurrent) {
          return val
            ? `[ ${val}_ ]`
            : `[ _ ] (${placeholder})`;
        }
        return val ? val : `(${placeholder})`;
      };

      const advanceOrPromptTextRow = (rowIdx: number, val: string, fieldTitle: string) => {
        if (!val.trim() && !d.hasTypedInCurrentRow && (rowIdx === 0 || rowIdx === 1)) {
          setStatus(
            isTr
              ? `${fieldTitle} yazin (klavyeden harf/rakam tuslayin, bitince Enter'a basin).`
              : `Type ${fieldTitle} directly on your keyboard, then press Enter.`,
            "info"
          );
          render();
          return;
        }
        d.hasTypedInCurrentRow = false;
        state.cursorByTab.form = Math.min(8, rowIdx + 1);
        render();
      };

      items.push({
        num: 1,
        isTextField: true,
        label: `${(isTr ? "Sunucu Adi (Alias)" : "Server Name (Alias)").padEnd(25, " ")}: ${fmtTextVal(
          d.alias,
          isTr ? "ornek: prod-sunucu" : "e.g. prod-server",
          0
        )}`,
        rightText:
          curRow === 0
            ? isTr
              ? "[KLAVYEDEN YAZIN]"
              : "[TYPE NOW]"
            : isTr
              ? "Sec ve Yaz"
              : "Select & Type",
        onActivate: () =>
          advanceOrPromptTextRow(0, d.alias, isTr ? "Sunucu adini" : "Server name")
      });

      items.push({
        num: 2,
        isTextField: true,
        label: `${(isTr ? "IP Adresi veya Hostname" : "IP Address or Hostname").padEnd(25, " ")}: ${fmtTextVal(
          d.hostname,
          isTr ? "ornek: 192.168.1.50" : "e.g. 192.168.1.50",
          1
        )}`,
        rightText:
          curRow === 1
            ? isTr
              ? "[KLAVYEDEN YAZIN]"
              : "[TYPE NOW]"
            : isTr
              ? "Sec ve Yaz"
              : "Select & Type",
        onActivate: () =>
          advanceOrPromptTextRow(1, d.hostname, isTr ? "IP adresini" : "IP address")
      });

      items.push({
        num: 3,
        isTextField: true,
        label: `${(isTr ? "Kullanici Adi (User)" : "SSH Username").padEnd(25, " ")}: ${fmtTextVal(
          d.user,
          "root",
          2
        )}`,
        rightText:
          curRow === 2
            ? isTr
              ? "[YAZIN / BACKSPACE]"
              : "[TYPE / BACKSPACE]"
            : isTr
              ? "Sec ve Yaz"
              : "Select & Type",
        onActivate: () =>
          advanceOrPromptTextRow(2, d.user, isTr ? "Kullanici adini" : "SSH username")
      });

      items.push({
        num: 4,
        isTextField: true,
        label: `${(isTr ? "SSH Port" : "SSH Port").padEnd(25, " ")}: ${fmtTextVal(
          d.port,
          "22",
          3
        )}`,
        rightText:
          curRow === 3
            ? isTr
              ? "[YAZIN / BACKSPACE]"
              : "[TYPE / BACKSPACE]"
            : isTr
              ? "Sec ve Yaz"
              : "Select & Type",
        onActivate: () => advanceOrPromptTextRow(3, d.port, "SSH Port")
      });

      const keyDisplay = d.identityFile
        ? path.basename(d.identityFile)
        : keys.length === 0
          ? isTr
            ? "Anahtar Yok (Enter: Uret)"
            : "No Keys (Enter: Generate)"
          : isTr
            ? "Varsayilan / Parola"
            : "Default / Password";

      items.push({
        num: 5,
        label: `${(isTr ? "SSH Anahtari (Key)" : "SSH Key").padEnd(25, " ")}: < ${keyDisplay} >`,
        rightText:
          keys.length === 0
            ? isTr
              ? "Enter: Anahtar Olustur"
              : "Enter: Generate Key"
            : isTr
              ? "Enter/Sol/Sag: Sec"
              : "Enter/Left/Right: Cycle",
        onCycle: (dir) => {
          if (keys.length === 0) return;
          const options = ["", ...keys.map((k) => k.privateKeyPath)];
          const curIdx = Math.max(0, options.indexOf(d.identityFile));
          d.identityFile = options[(curIdx + dir + options.length) % options.length];
          const chosen = d.identityFile ? path.basename(d.identityFile) : (isTr ? "Varsayilan / Parola" : "Default / Password");
          setStatus(isTr ? `Secili SSH anahtari: ${chosen}` : `Selected SSH key: ${chosen}`, "info");
          render();
        },
        onActivate: () => {
          if (keys.length === 0) {
            try {
              const info = generateSshKey({ name: "id_ed25519", type: "ed25519" });
              d.identityFile = info.privateKeyPath;
              setStatus(
                isTr
                  ? `Yeni SSH anahtari olusturuldu ve secildi: ${path.basename(info.privateKeyPath)}`
                  : `Created and selected new SSH key: ${path.basename(info.privateKeyPath)}`,
                "ok"
              );
            } catch (err) {
              setStatus((err as Error).message, "err");
            }
            render();
            return;
          }
          const options = ["", ...keys.map((k) => k.privateKeyPath)];
          const curIdx = options.indexOf(d.identityFile);
          const nextIdx = (curIdx + 1) % options.length;
          d.identityFile = options[nextIdx];
          const chosen = d.identityFile ? path.basename(d.identityFile) : (isTr ? "Varsayilan / Parola" : "Default / Password");
          setStatus(
            isTr ? `Secili SSH anahtari: ${chosen}` : `Selected SSH key: ${chosen}`,
            "info"
          );
          render();
        }
      });

      items.push({
        num: 6,
        label: `${(isTr ? "Grup / Ortam" : "Group / Environment").padEnd(25, " ")}: < ${d.group} >`,
        rightText: isTr ? "Enter/Sol/Sag: Sec" : "Enter/Left/Right: Cycle",
        onCycle: (dir) => {
          const curIdx = Math.max(0, GROUPS_CYCLE.indexOf(d.group.toUpperCase()));
          d.group = GROUPS_CYCLE[(curIdx + dir + GROUPS_CYCLE.length) % GROUPS_CYCLE.length];
          render();
        },
        onActivate: () => {
          const curIdx = GROUPS_CYCLE.indexOf(d.group.toUpperCase());
          d.group = GROUPS_CYCLE[(curIdx + 1) % GROUPS_CYCLE.length];
          render();
        }
      });

      items.push({
        num: 7,
        isTextField: true,
        label: `${(isTr ? "ProxyJump / Port Yonl." : "ProxyJump / Forwards").padEnd(25, " ")}: ${fmtTextVal(
          d.proxyOrForwards,
          "opsiyonel: L:8080:localhost:80",
          6
        )}`,
        rightText:
          curRow === 6
            ? isTr
              ? "[KLAVYEDEN YAZIN]"
              : "[TYPE NOW]"
            : isTr
              ? "Opsiyonel"
              : "Optional",
        onActivate: () => {
          d.hasTypedInCurrentRow = false;
          state.cursorByTab.form = 7;
          render();
        }
      });

      items.push({
        num: 8,
        label: isTr ? "[ KAYDET VE LISTEYE EKLE ]" : "[ SAVE HOST TO LIST ]",
        rightText: isTr ? "Enter / Tikla" : "Enter / Click",
        isAction: true,
        onActivate: async () => {
          await saveFormAndOptionallyConnect(false);
        }
      });

      items.push({
        num: 9,
        label: isTr ? "[ KAYDET VE HEMEN BAGLAN ]" : "[ SAVE AND CONNECT NOW ]",
        rightText: isTr ? "Kaydet + Baglan" : "Save + Connect",
        isAction: true,
        onActivate: async () => {
          await saveFormAndOptionallyConnect(true);
        }
      });

      return items;
    }

    if (state.tab === "scan") {
      const subnets = detectLocalSubnets();
      const subnetStr = subnets[0] ? subnets[0].cidrBase : "LAN /24";
      const sshCfgPath = getSshConfigPath();

      items.push({
        num: 1,
        label: isTr
          ? "Onceki SSH Baglantilarini Ekle"
          : "Import Previous SSH Connections",
        rightText: "History/Config/PuTTY",
        isAction: true,
        onActivate: () => triggerHistoryImport()
      });

      items.push({
        num: 2,
        label: isTr
          ? `LAN'i (${subnetStr}) Tara ve Ekle`
          : `Scan LAN (${subnetStr}) and Add`,
        rightText: "Port 22 LAN Scan",
        isAction: true,
        onActivate: async () => {
          await triggerLanScan();
        }
      });

      items.push({
        num: 3,
        label: isTr
          ? "Kayitli Tum Sunucularda Toplu Erisim ve Gecikme (Ping) Testi Yap"
          : "Run Batch Reachability & Latency Check Across All Saved Hosts",
        rightText: "Batch TCP Check",
        isAction: true,
        onActivate: async () => {
          await triggerBatchHealthCheck();
        }
      });

      items.push({
        num: 4,
        label: isTr
          ? "Sunucu Listesini Sistemin ~/.ssh/config Dosyasina Esitle"
          : "Synchronize Host List to System ~/.ssh/config",
        rightText: truncateVisible(sshCfgPath, 24),
        isAction: true,
        onActivate: () => {
          const all = loadAllHosts();
          const p = syncToSshConfig(all);
          setStatus(
            isTr
              ? `${all.length} sunucu ${p} dosyasina esitlendi.`
              : `Synchronized ${all.length} host(s) to ${p}.`,
            "ok"
          );
          render();
        }
      });

      items.push({
        num: 5,
        label: isTr
          ? "Tum Sunucu Listesini Yedekle (~/.mssh/mssh-backup.json)"
          : "Backup All Saved Hosts to File (~/.mssh/mssh-backup.json)",
        rightText: "JSON Export",
        isAction: true,
        onActivate: () => {
          const backupPath = path.join(getMsshHome(), "mssh-backup.json");
          const count = exportProfilesToFile(backupPath);
          setStatus(
            isTr
              ? `${count} sunucu yedeklendi: ${backupPath}`
              : `Exported ${count} host(s) to ${backupPath}`,
            "ok"
          );
          render();
        }
      });

      items.push({
        num: 6,
        label: isTr
          ? "Yedek Dosyasindan Sunuculari Geri Yukle (~/.mssh/mssh-backup.json)"
          : "Restore Hosts from Backup File (~/.mssh/mssh-backup.json)",
        rightText: "JSON Import",
        isAction: true,
        onActivate: () => {
          const backupPath = path.join(getMsshHome(), "mssh-backup.json");
          try {
            const count = importProfilesFromFile(backupPath);
            setStatus(
              isTr
                ? `${count} sunucu yedekten geri yuklendi.`
                : `Restored ${count} host(s) from backup.`,
              "ok"
            );
          } catch (err) {
            setStatus((err as Error).message, "err");
          }
          render();
        }
      });

      return items;
    }

    if (state.tab === "keys") {
      const keys = discoverSshKeys();

      items.push({
        num: 1,
        label: isTr
          ? "[+] Yeni SSH Anahtari Olustur (Ed25519)"
          : "[+] Generate SSH Key (Ed25519)",
        rightText: "ssh-keygen",
        isAction: true,
        onActivate: () => {
          try {
            const existingNames = new Set(keys.map((k) => k.name));
            let keyName = "id_ed25519";
            let counter = 2;
            while (existingNames.has(keyName)) {
              keyName = `id_ed25519_mssh_${counter++}`;
            }
            const info = generateSshKey({ name: keyName, type: "ed25519" });
            setStatus(
              isTr
                ? `Yeni SSH anahtari uretildi ve izinleri kilitlendi: ${info.privateKeyPath}`
                : `Generated new SSH key and locked permissions: ${info.privateKeyPath}`,
              "ok"
            );
          } catch (err) {
            setStatus((err as Error).message, "err");
          }
          render();
        }
      });

      items.push({
        num: 2,
        label: isTr
          ? "[*] SSH Anahtar Izinlerini Duzelt (icacls / chmod)"
          : "[*] Fix SSH Key Permissions (icacls / chmod)",
        rightText: isTr ? "Izin Onarimi" : "Fix Permissions",
        isAction: true,
        onActivate: () => {
          const reports = fixAllDiscoveredKeyPermissions();
          setStatus(
            isTr
              ? `${reports.length} SSH anahtarinin dosya izinleri guvenli hale getirildi.`
              : `Locked down file permissions for ${reports.length} SSH key(s).`,
            "ok"
          );
          render();
        }
      });

      items.push({
        num: 3,
        label: isTr
          ? "[*] Secili Anahtarin Public Key (.pub) Metnini Panoya Kopyala"
          : "[*] Copy Selected Public Key (.pub) to Clipboard",
        rightText: "Clipboard",
        isAction: true,
        onActivate: () => {
          const targetKey = keys[state.selectedKeyIdx] || keys[0];
          if (!targetKey || !targetKey.publicKeyContent) {
            setStatus(isTr ? "Kopyalanacak public key bulunamadi." : "No public key found to copy.", "warn");
          } else {
            const ok = copyPublicKeyToClipboard(targetKey.publicKeyContent);
            setStatus(
              ok
                ? isTr
                  ? `'${targetKey.name}.pub' panoya kopyalandi!`
                  : `Copied '${targetKey.name}.pub' to clipboard!`
                : targetKey.publicKeyContent,
              ok ? "ok" : "info"
            );
          }
          render();
        }
      });

      items.push({
        num: 4,
        label: isTr
          ? "[*] Secili Anahtari Aktif Sunucuya Yukle (ssh-copy-id)"
          : "[*] Deploy Selected Public Key to Active Server (ssh-copy-id)",
        rightText: "authorized_keys",
        isAction: true,
        onActivate: () => {
          const targetKey = keys[state.selectedKeyIdx] || keys[0];
          const targetHost = getSelectedHost() || loadAllHosts()[0];
          if (!targetKey || !targetHost) {
            setStatus(
              isTr
                ? "Once en az bir sunucu ve bir SSH anahtari olusturun."
                : "Create at least one host and one SSH key first.",
              "warn"
            );
            render();
            return;
          }
          inExternalProcess = true;
          if (process.stdin.isTTY) process.stdin.setRawMode(false);
          disableMouseAndLeaveAltScreen();
          const res = deployPublicKeyToHost(targetHost, targetKey.name);
          enableMouseAndAltScreen();
          if (process.stdin.isTTY) {
            process.stdin.setRawMode(true);
            process.stdin.resume();
          }
          inExternalProcess = false;
          setStatus(res.message, res.success ? "ok" : "err");
          render();
        }
      });

      keys.forEach((k, idx) => {
        const isCurrentKey = idx === state.selectedKeyIdx;
        const permLabel = k.permissionsSecure
          ? isTr
            ? "IZIN: GUVENLI"
            : "PERM: SECURE"
          : isTr
            ? "IZIN: ACIK (Tikla Onar)"
            : "PERM: OPEN (Click Fix)";
        items.push({
          num: items.length + 1,
          label: `${isCurrentKey ? "(*)" : "( )"} ${k.name.padEnd(18, " ")} [${k.type}] ${k.fingerprint || ""
            }`,
          rightText: permLabel,
          onActivate: () => {
            state.selectedKeyIdx = idx;
            if (!k.permissionsSecure && k.hasPrivateKey) {
              const res = fixKeyPermissions(k.privateKeyPath);
              setStatus(res.message, res.success ? "ok" : "err");
            } else if (k.publicKeyContent) {
              const copied = copyPublicKeyToClipboard(k.publicKeyContent);
              setStatus(
                copied
                  ? isTr
                    ? `'${k.name}' secildi ve public key panoya kopyalandi.`
                    : `Selected '${k.name}' and copied public key to clipboard.`
                  : isTr
                    ? `'${k.name}' secildi: ${k.privateKeyPath}`
                    : `Selected '${k.name}': ${k.privateKeyPath}`,
                "ok"
              );
            }
            render();
          }
        });
      });

      return items;
    }

    items.push({
      num: 1,
      label: `${(isTr ? "Arayuz Dili / Language" : "Interface Language").padEnd(34, " ")}: < ${theme.accentBold(
        cfg.lang === "tr" ? "TURKCE (TR)" : "ENGLISH (EN)"
      )} >`,
      rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Toggle",
      onActivate: () => {
        const nextLang = cfg.lang === "tr" ? "en" : "tr";
        updateConfig({ lang: nextLang });
        setStatus(
          nextLang === "tr"
            ? "Arayuz dili Turkce (TR) olarak degistirildi."
            : "Interface language switched to English (EN).",
          "ok"
        );
        render();
      }
    });

    items.push({
      num: 2,
      label: `${(isTr ? "Baglanti Acilis Modu" : "Connection Launch Mode").padEnd(34, " ")}: < ${theme.accentBold(
        cfg.handoffMode === "inline"
          ? isTr
            ? "Mevcut Terminal (MSSH Kapanir)"
            : "Current Terminal (MSSH Closes)"
          : isTr
            ? "Yeni Terminal Penceresi"
            : "New Terminal Window"
      )} >`,
      rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Toggle",
      onActivate: () => {
        const nextMode: HandoffMode = cfg.handoffMode === "inline" ? "window" : "inline";
        updateConfig({ handoffMode: nextMode });
        setStatus(
          isTr
            ? `Baglanti modu degistirildi: ${nextMode === "inline" ? "Mevcut Terminal" : "Yeni Pencere"}`
            : `Connection mode set to: ${nextMode === "inline" ? "Current Terminal" : "New Window"}`,
          "ok"
        );
        render();
      }
    });

    items.push({
      num: 3,
      label: `${(isTr ? "Acilis Animasyonu" : "Startup Animation").padEnd(34, " ")}: < ${theme.accentBold(
        cfg.animations.toUpperCase()
      )} >`,
      rightText: "ON / FAST / OFF",
      onActivate: () => {
        const order: AnimationMode[] = ["on", "fast", "off"];
        const next = order[(order.indexOf(cfg.animations) + 1) % order.length];
        updateConfig({ animations: next });
        setStatus(`Animation: ${next.toUpperCase()}`, "ok");
        render();
      }
    });

    items.push({
      num: 4,
      label: `${(isTr ? "~/.ssh/config Esitleme" : "Sync ~/.ssh/config").padEnd(34, " ")}: < ${cfg.autoSyncSshConfig ? theme.success(isTr ? "ACIK" : "ON") : theme.warning(isTr ? "KAPALI" : "OFF")
        } >`,
      rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Toggle",
      onActivate: () => {
        const next = !cfg.autoSyncSshConfig;
        updateConfig({ autoSyncSshConfig: next });
        setStatus(`Auto-Sync ~/.ssh/config: ${next ? "ON" : "OFF"}`, "ok");
        render();
      }
    });

    items.push({
      num: 5,
      label: `${(isTr ? "Uzak Komut Calistirma (MCP)" : "Remote Command Exec (MCP)").padEnd(
        34,
        " "
      )}: < ${cfg.mcpPolicy.allowRemoteExec
          ? theme.success(isTr ? "ACIK" : "ENABLED")
          : theme.warning(isTr ? "KAPALI" : "DISABLED")
        } >`,
      rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Toggle",
      onActivate: () => {
        const next = !cfg.mcpPolicy.allowRemoteExec;
        updateConfig({
          mcpPolicy: {
            ...cfg.mcpPolicy,
            allowRemoteExec: next
          }
        });
        setStatus(`MCP Remote Command Execution: ${next ? "ON" : "OFF"}`, "ok");
        render();
      }
    });

    items.push({
      num: 6,
      label: isTr
        ? `[ GITHUB DEPOSUNDAN MSSH'I GUNCELLE (Surum: v${state.runtimeVersion}) ]`
        : `[ SELF-UPDATE MSSH FROM GITHUB REPOSITORY (Version: v${state.runtimeVersion}) ]`,
      rightText: "github.com/djtvyutube/Mssh",
      isAction: true,
      onActivate: async () => {
        if (isDocker()) {
          if (isDockerWrapperActive()) {
            setStatus(
              isTr
                ? "Docker imaji ana makinede guncelleniyor ve MSSH yeniden baslatiliyor..."
                : "Rebuilding Docker image on host and restarting MSSH...",
              "info"
            );
            render();
            cleanupAndExit(DOCKER_UPDATE_EXIT_CODE);
            return;
          }
          setStatus(dockerUpdateHelp(isTr), "warn");
          render();
          return;
        }
        setStatus(
          isTr
            ? "GitHub deposundan en guncel surum indiriliyor ve kuruluyor..."
            : "Downloading and installing the latest version from GitHub...",
          "info"
        );
        render();
        const res = await performSelfUpdate();
        if (res.success && res.newVersion) {
          state.runtimeVersion = res.newVersion;
        }
        setStatus(res.message, res.success ? "ok" : "err");
        render();
      }
    });

    return items;
  };

  const renderOnboardingScreen = (termCols: number, termRows: number): void => {
    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    const allHosts = loadAllHosts();
    const keys = discoverSshKeys();
    const cols = Math.max(38, termCols - 1);
    hitboxes.clear();

    const lines: string[] = [];
    const pushLine = (text = ""): number => {
      lines.push(text);
      return lines.length;
    };

    const bannerLines = renderBannerLines({
      version: state.runtimeVersion,
      lang: cfg.lang,
      sshVersion,
      hostsCount: allHosts.length,
      keysCount: keys.length,
      handoffMode: cfg.handoffMode
    });
    for (const bLine of bannerLines) {
      pushLine(bLine);
    }

    pushLine(" " + horizontalLine(cols - 2, "="));
    pushLine(
      ` ${theme.accentBold(
        isTr
          ? "ILK KURULUM: Onceki SSH baglantilarinizi ve yerel agi taramak ister misiniz?"
          : "FIRST SETUP: Would you like to scan and import your previous SSH connections?"
      )}`
    );
    pushLine(" " + horizontalLine(cols - 2, "-"));

    const options = [
      {
        num: 1,
        title: isTr
          ? "Onceki SSH Baglantilarini Ekle (Onerilen)"
          : "Import Previous SSH Connections (Recommended)",
        desc: isTr
          ? "PowerShell/Bash/Zsh gecmisi, ~/.ssh/config, known_hosts ve PuTTY kayitlarini ekler"
          : "Imports from PowerShell/Bash/Zsh history, ~/.ssh/config, known_hosts, and PuTTY",
        action: () => {
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          triggerHistoryImport();
        }
      },
      {
        num: 2,
        title: isTr
          ? "Onceki Baglantilari Al ve LAN'i Tara"
          : "Import Previous Connections and Scan LAN",
        desc: isTr
          ? "Gecmis baglantilari ekler ve LAN'i tarar"
          : "Imports history and scans the local /24 network",
        action: async () => {
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          triggerHistoryImport();
          await triggerLanScan();
        }
      },
      {
        num: 3,
        title: isTr ? "Atla ve Dogrudan Ana Menuye Gec" : "Skip and Open Main Menu",
        desc: isTr
          ? "Daha sonra Tarama sekmesinden istediginiz zaman tarama yapabilirsiniz"
          : "You can always scan later from the Scan & Sync tab",
        action: () => {
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          render();
        }
      }
    ];

    options.forEach((opt, idx) => {
      const selected = state.onboardingCursor === idx;
      const prefix = selected ? " > " : "   ";
      const rowText = `${prefix}[${opt.num}] ${opt.title}`;
      const rendered = selected
        ? " " + theme.selectedRow(padRightVisible(rowText, cols - 4))
        : ` ${prefix}${theme.accentBold(`[${opt.num}]`)} ${theme.white(opt.title)}`;

      const rowNum = pushLine(rendered);
      hitboxes.registerFullRow(`onboard-${idx}`, rowNum, cols, () => {
        state.onboardingCursor = idx;
        void opt.action();
      });

      const descRow = pushLine(`         ${theme.muted(opt.desc)}`);
      hitboxes.registerFullRow(`onboard-desc-${idx}`, descRow, cols, () => {
        state.onboardingCursor = idx;
        void opt.action();
      });
    });

    while (lines.length < termRows - 2) {
      pushLine("");
    }
    pushLine(" " + horizontalLine(cols - 2, "="));
    pushLine(
      ` ${theme.accentBold("ERISIM:")} ${theme.muted(
        isTr
          ? "[Fare Tiklama]  [Yukari/Asagi Ok + Enter]  [1, 2, 3 Rakamlari]  [Q: Cikis]"
          : "[Mouse Click]  [Up/Down Arrow + Enter]  [1, 2, 3 Number Keys]  [Q: Quit]"
      )}`
    );

    renderFrameAtomic(lines, termCols, termRows);
  };

  const render = (): void => {
    if (inExternalProcess) return;
    const rawCols = process.stdout.columns || 90;
    const termCols = Math.max(40, rawCols);
    const termRows = Math.max(20, process.stdout.rows || 25);
    const cols = Math.max(38, termCols - 1);

    if (state.showOnboarding) {
      renderOnboardingScreen(termCols, termRows);
      return;
    }

    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    const allHosts = loadAllHosts();
    const keys = discoverSshKeys();
    currentItems = buildScreenItems();

    let cursor = state.cursorByTab[state.tab] || 0;
    if (cursor >= currentItems.length) {
      cursor = Math.max(0, currentItems.length - 1);
      state.cursorByTab[state.tab] = cursor;
    }

    hitboxes.clear();
    const lines: string[] = [];
    const pushLine = (text = ""): number => {
      lines.push(text);
      return lines.length;
    };

    const bannerLines = renderBannerLines({
      version: state.runtimeVersion,
      lang: cfg.lang,
      sshVersion,
      hostsCount: allHosts.length,
      keysCount: keys.length,
      handoffMode: cfg.handoffMode
    });
    for (const bLine of bannerLines) {
      pushLine(bLine);
    }

    const tabLayout = buildTabBarLayout<ScreenTab>(
      [
        {
          id: "hosts",
          fullLabel: isTr ? "Sunucular" : "Servers",
          compactLabel: isTr ? "Sunucu" : "Hosts",
          minimalLabel: isTr ? "Sun" : "Hst"
        },
        {
          id: "form",
          fullLabel: isTr ? "+ Sunucu Ekle" : "+ Add Server",
          compactLabel: isTr ? "+Ekle" : "+Add",
          minimalLabel: "+"
        },
        {
          id: "scan",
          fullLabel: isTr ? "Tarama & Senk" : "Scan & Sync",
          compactLabel: isTr ? "Tarama" : "Scan",
          minimalLabel: isTr ? "Tar" : "Scn"
        },
        {
          id: "keys",
          fullLabel: isTr ? "SSH Anahtarlari" : "SSH Keys",
          compactLabel: isTr ? "Anahtar" : "Keys",
          minimalLabel: isTr ? "Key" : "Key"
        },
        {
          id: "settings",
          fullLabel: isTr ? "Ayarlar & Guncelle" : "Settings & Update",
          compactLabel: isTr ? "Ayar" : "Config",
          minimalLabel: isTr ? "Ayr" : "Cfg"
        }
      ],
      state.tab,
      {
        full: isTr ? "[Q: Cikis]" : "[Q: Quit]",
        compact: isTr ? "[Q:Cikis]" : "[Q:Quit]",
        minimal: "[Q]"
      },
      cols
    );

    pushLine(" " + horizontalLine(cols - 2, "="));
    const tabRowNum = pushLine(tabLayout.line);

    for (const sp of tabLayout.tabs) {
      hitboxes.register({
        id: `tab-${sp.id}`,
        row: tabRowNum,
        colStart: sp.colStart,
        colEnd: sp.colEnd,
        onClick: () => {
          if (sp.id === "form" && state.tab !== "form") {
            openAddForm();
            return;
          }
          state.tab = sp.id;
          render();
        }
      });
    }
    if (tabLayout.quit) {
      hitboxes.register({
        id: "tab-quit",
        row: tabRowNum,
        colStart: tabLayout.quit.colStart,
        colEnd: tabLayout.quit.colEnd,
        onClick: () => cleanupAndExit(0)
      });
    }

    if (state.tab === "hosts") {
      const grpText = `[Grup: ${state.selectedGroup}]`;
      const searchText = state.searchActive
        ? `[Ara: ${state.searchQuery}_]`
        : state.searchQuery
          ? `[Filtre: "${state.searchQuery}" (ESC)]`
          : isTr
            ? "[/: Hizli Ara]"
            : "[/: Quick Search]";
      const navHint = isTr
        ? "Tikla | Ok+Enter | 1-9"
        : "Click | Arrows+Enter | 1-9";

      const subBuilder = new InlineRowBuilder<() => void>(cols);
      subBuilder.appendText(" ");
      subBuilder.appendButton("filter-group", theme.accentBold(grpText), () => {
        const all = loadAllHosts();
        const groups = Array.from(
          new Set(["ALL", ...all.map((h) => (h.group || "DEFAULT").toUpperCase())])
        );
        const idx = groups.indexOf(state.selectedGroup);
        state.selectedGroup = groups[(idx + 1) % groups.length];
        state.cursorByTab.hosts = 0;
        render();
      });
      subBuilder.appendText("  ");
      subBuilder.appendButton(
        "filter-search",
        state.searchActive ? theme.highlight(searchText) : theme.muted(searchText),
        () => {
          state.searchActive = true;
          render();
        }
      );
      subBuilder.appendText("   ");
      subBuilder.appendText(theme.muted(navHint));

      const builtSub = subBuilder.build();
      const subRow = pushLine(builtSub.line);
      for (const sp of builtSub.spans) {
        hitboxes.register({
          id: sp.id,
          row: subRow,
          colStart: sp.colStart,
          colEnd: sp.colEnd,
          onClick: sp.data
        });
      }
    } else if (state.tab === "form") {
      const title = state.form.editingOriginalAlias
        ? isTr
          ? `SUNUCU DUZENLE: ${state.form.editingOriginalAlias} (Secili satira dogrudan yazin, Enter ile ilerleyin)`
          : `EDIT SERVER: ${state.form.editingOriginalAlias} (Type directly into selected field, press Enter for next)`
        : isTr
          ? "YENI SUNUCU EKLE (Secili satira dogrudan klavyeden yazin, Enter veya Ok ile ilerleyin)"
          : "ADD NEW SERVER (Type directly into the highlighted field, press Enter or Arrows for next)";
      pushLine(` ${theme.accentBold(title)}`);
    } else if (state.tab === "scan") {
      pushLine(
        ` ${theme.accentBold(
          isTr
            ? "OTOMATIK SSH TARAMA VE SENKRONIZASYON (Tikla, Ok+Enter veya 1-6)"
            : "AUTOMATIC SSH DISCOVERY & SYNC (Click, Arrows+Enter, or 1-6)"
        )}`
      );
    } else if (state.tab === "keys") {
      pushLine(
        ` ${theme.accentBold(
          isTr
            ? "SSH ANAHTAR YONETIMI VE IZIN ONARIMI (Tikla, Ok+Enter veya 1-9)"
            : "SSH KEY MANAGER & PERMISSION REPAIR (Click, Arrows+Enter, or 1-9)"
        )}`
      );
    } else {
      pushLine(
        ` ${theme.accentBold(
          isTr
            ? "MSSH AYARLARI VE GITHUB GUNCELLEME (Tikla, Ok+Enter veya 1-6)"
            : "MSSH SETTINGS & GITHUB SELF-UPDATE (Click, Arrows+Enter, or 1-6)"
        )}`
      );
    }

    pushLine(" " + horizontalLine(cols - 2, "-"));

    const footerLinesCount = 4;
    const maxListRows = Math.max(4, termRows - lines.length - footerLinesCount);
    const startIdx = Math.max(
      0,
      Math.min(cursor - Math.floor(maxListRows / 2), currentItems.length - maxListRows)
    );
    const visibleItems = currentItems.slice(startIdx, startIdx + maxListRows);

    visibleItems.forEach((item, vIdx) => {
      const actualIdx = startIdx + vIdx;
      const isSelected = actualIdx === cursor;
      const numTag = `[${item.num}]`.padEnd(4, " ");
      const pointer = isSelected ? " > " : "   ";
      const rightPart = item.rightText ? `  ${item.rightText}` : "";
      const innerWidth = cols - 4;

      const plainLeft = `${pointer}${numTag} ${stripAnsi(item.label)}`;
      const availForLeft = Math.max(18, innerWidth - stripAnsi(rightPart).length - 2);
      const clippedLeft = truncateVisible(plainLeft, availForLeft);

      let renderedLine: string;
      if (isSelected) {
        const padded =
          clippedLeft.padEnd(availForLeft, " ") +
          (rightPart ? ` ${stripAnsi(rightPart)}` : "");
        renderedLine = " " + theme.selectedRow(padRightVisible(padded, innerWidth));
      } else {
        const coloredNum = item.isAction
          ? theme.highlight(numTag)
          : theme.accentBold(numTag);
        const coloredLabel = item.isAction ? theme.accent(item.label) : theme.white(item.label);
        const leftColored = ` ${pointer}${coloredNum} ${coloredLabel}`;
        const padCount = Math.max(
          1,
          innerWidth - stripAnsi(leftColored).length - stripAnsi(rightPart).length + 1
        );
        renderedLine = `${leftColored}${" ".repeat(padCount)}${theme.muted(rightPart)}`;
      }

      const rNum = pushLine(renderedLine);
      hitboxes.registerFullRow(`item-${actualIdx}`, rNum, cols, (isDouble) => {
        state.cursorByTab[state.tab] = actualIdx;
        state.form.hasTypedInCurrentRow = false;

        if (state.tab === "form" && item.isTextField) {
          setStatus(
            isTr
              ? "Klavyeden yazabilirsiniz (Silmek icin Backspace, onaylamak icin Enter)."
              : "Type on your keyboard (Backspace to erase, Enter to confirm).",
            "info"
          );
          render();
          return;
        }

        void item.onActivate();
      });
    });

    while (lines.length < termRows - footerLinesCount) {
      pushLine("");
    }

    pushLine(" " + horizontalLine(cols - 2, "-"));

    if (state.tab === "hosts") {
      const actions: Array<{ id: string; label: string; run: () => void | Promise<void> }> = [
        {
          id: "act-connect",
          label: isTr ? "[Baglan:Enter]" : "[Connect:Enter]",
          run: async () => {
            const h = getSelectedHost();
            if (h) await connectToHost(h);
          }
        },
        ...(isDocker()
          ? []
          : [
              {
                id: "act-win",
                label: isTr ? "[Pencere:W]" : "[Window:W]",
                run: async () => {
                  const h = getSelectedHost();
                  if (h) await connectToHost(h, "window");
                }
              }
            ]),
        {
          id: "act-sftp",
          label: "[SFTP:F]",
          run: async () => {
            const h = getSelectedHost();
            if (h) await openSftpToHost(h);
          }
        },
        {
          id: "act-pin",
          label: isTr ? "[Sabitle:S]" : "[Pin:S]",
          run: () => {
            const h = getSelectedHost();
            if (!h) return;
            const pinned = togglePinHost(h.alias);
            setStatus(
              isTr
                ? `${h.alias} ${pinned ? "listenin en ustune sabitlendi [*]" : "sabitlemesi kaldirildi"}`
                : `${h.alias} ${pinned ? "pinned to top [*]" : "unpinned"}`,
              "ok"
            );
            render();
          }
        },
        {
          id: "act-clone",
          label: isTr ? "[Kopyala:C]" : "[Clone:C]",
          run: () => {
            const h = getSelectedHost();
            if (h) openAddForm(h, true);
          }
        },
        {
          id: "act-edit",
          label: isTr ? "[Duzenle:E]" : "[Edit:E]",
          run: () => {
            const h = getSelectedHost();
            if (h) openAddForm(h, false);
          }
        },
        {
          id: "act-test",
          label: "[Test:T]",
          run: async () => {
            await triggerHostTest();
          }
        },
        {
          id: "act-del",
          label: isTr ? "[Sil:D]" : "[Del:D]",
          run: () => {
            const h = getSelectedHost();
            if (!h) return;
            removeHost(h.alias);
            setStatus(
              isTr ? `Sunucu silindi: ${h.alias}` : `Deleted host: ${h.alias}`,
              "warn"
            );
            state.cursorByTab.hosts = Math.max(0, state.cursorByTab.hosts - 1);
            render();
          }
        }
      ];

      const btnBuilder = new InlineRowBuilder<() => void | Promise<void>>(cols);
      btnBuilder.appendText(" ");
      for (const act of actions) {
        if (!btnBuilder.appendButton(act.id, theme.inactiveTab(act.label), act.run)) {
          break;
        }
        btnBuilder.appendText(" ");
      }

      const builtBtns = btnBuilder.build();
      const btnRow = pushLine(builtBtns.line);
      for (const sp of builtBtns.spans) {
        hitboxes.register({
          id: sp.id,
          row: btnRow,
          colStart: sp.colStart,
          colEnd: sp.colEnd,
          onClick: () => sp.data()
        });
      }
    } else if (state.tab === "form") {
      const fBtns: Array<{ id: string; lbl: string; fn: () => void | Promise<void> }> = [
        {
          id: "f-save",
          lbl: isTr ? "[ KAYDET (F2) ]" : "[ SAVE (F2) ]",
          fn: () => saveFormAndOptionallyConnect(false)
        },
        {
          id: "f-conn",
          lbl: isTr ? "[ KAYDET VE BAGLAN ]" : "[ SAVE & CONNECT ]",
          fn: () => saveFormAndOptionallyConnect(true)
        },
        {
          id: "f-clr",
          lbl: isTr ? "[ ALANI TEMIZLE ]" : "[ CLEAR FIELD ]",
          fn: () => {
            const prop = getFormTextFieldProp(state.cursorByTab.form || 0);
            if (prop) {
              state.form[prop] = "";
              render();
            }
          }
        },
        {
          id: "f-back",
          lbl: isTr ? "[ <- VAZGEC (ESC) ]" : "[ <- CANCEL (ESC) ]",
          fn: () => {
            state.tab = "hosts";
            render();
          }
        }
      ];

      const fBuilder = new InlineRowBuilder<() => void | Promise<void>>(cols);
      fBuilder.appendText(" ");
      for (const b of fBtns) {
        if (!fBuilder.appendButton(b.id, theme.inactiveTab(b.lbl), b.fn)) {
          break;
        }
        fBuilder.appendText(" ");
      }
      const builtFormBtns = fBuilder.build();
      const fRow = pushLine(builtFormBtns.line);
      for (const sp of builtFormBtns.spans) {
        hitboxes.register({
          id: sp.id,
          row: fRow,
          colStart: sp.colStart,
          colEnd: sp.colEnd,
          onClick: () => sp.data()
        });
      }
    } else {
      const backLabel = isTr
        ? "[ <- Sunucu Listesine Don (ESC) ]"
        : "[ <- Back to Server List (ESC) ]";
      const backBuilder = new InlineRowBuilder<() => void>(cols);
      backBuilder.appendText(" ");
      backBuilder.appendButton("btn-back-hosts", theme.inactiveTab(backLabel), () => {
        state.tab = "hosts";
        render();
      });
      const builtBack = backBuilder.build();
      const backRow = pushLine(builtBack.line);
      for (const sp of builtBack.spans) {
        hitboxes.register({
          id: sp.id,
          row: backRow,
          colStart: sp.colStart,
          colEnd: sp.colEnd,
          onClick: sp.data
        });
      }
    }

    pushLine(" " + horizontalLine(cols - 2, "="));
    const badge =
      state.statusType === "ok"
        ? theme.okTag()
        : state.statusType === "warn"
          ? theme.warnTag()
          : state.statusType === "err"
            ? theme.errTag()
            : theme.infoTag();
    pushLine(` ${badge} ${truncateVisible(state.statusMessage, cols - 10)}`);

    renderFrameAtomic(lines, termCols, termRows);
  };

  const handleFormTabInput = async (ev: ParsedInputEvent): Promise<boolean> => {
    if (state.tab !== "form" || ev.type !== "key") return false;
    const curRow = state.cursorByTab.form || 0;
    const textProp = getFormTextFieldProp(curRow);

    if (ev.name === "up") {
      state.form.hasTypedInCurrentRow = false;
      state.cursorByTab.form = Math.max(0, curRow - 1);
      render();
      return true;
    }
    if (ev.name === "down") {
      state.form.hasTypedInCurrentRow = false;
      state.cursorByTab.form = Math.min(currentItems.length - 1, curRow + 1);
      render();
      return true;
    }

    if (ev.name === "left" || ev.name === "right") {
      const dir = ev.name === "right" ? 1 : -1;
      const cur = currentItems[curRow];
      if (cur && cur.onCycle) {
        cur.onCycle(dir);
        return true;
      }
      state.form.hasTypedInCurrentRow = false;
      state.cursorByTab.form = Math.max(0, Math.min(currentItems.length - 1, curRow + dir));
      render();
      return true;
    }

    if (curRow === 4 || curRow === 5) {
      if (ev.name === "enter" || ev.name === "space") {
        const item = currentItems[curRow];
        if (item) await item.onActivate();
        return true;
      }
    }

    if (textProp) {
      if (ev.name === "backspace" || ev.name === "delete") {
        state.form[textProp] = state.form[textProp].slice(0, -1);
        state.form.hasTypedInCurrentRow = true;
        render();
        return true;
      }

      if (ev.name === "clear-line") {
        state.form[textProp] = "";
        state.form.hasTypedInCurrentRow = true;
        render();
        return true;
      }

      if (ev.name === "enter") {
        const item = currentItems[curRow];
        if (item) await item.onActivate();
        return true;
      }

      if ((ev.name === "char" || ev.name === "space") && ev.char) {
        if (textProp === "port") {
          if (/^\d$/.test(ev.char)) {
            if (!state.form.hasTypedInCurrentRow && state.form.port === "22") {
              state.form.port = ev.char;
            } else {
              state.form.port += ev.char;
            }
            state.form.hasTypedInCurrentRow = true;
            render();
          }
          return true;
        }

        if (textProp === "alias" && ev.char === " ") {
          state.form.alias += "-";
          state.form.hasTypedInCurrentRow = true;
          render();
          return true;
        }

        if (
          textProp === "user" &&
          !state.form.hasTypedInCurrentRow &&
          !state.form.editingOriginalAlias
        ) {
          state.form.user = ev.char;
          state.form.hasTypedInCurrentRow = true;
          render();
          return true;
        }

        state.form[textProp] += ev.char;
        state.form.hasTypedInCurrentRow = true;
        render();
        return true;
      }

      if (ev.name === "escape") {
        state.tab = "hosts";
        render();
        return true;
      }

      if (ev.name === "f2") {
        await saveFormAndOptionallyConnect(false);
        return true;
      }
    }

    return false;
  };

  enableMouseAndAltScreen();
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdout.on("resize", () => {
    render();
  });

  render();

  const inputBuffer = new TerminalInputBuffer();

  process.stdin.on("data", async (chunk: Buffer) => {
    if (inExternalProcess) return;
    const events = inputBuffer.push(chunk);

    for (const ev of events) {
      if (ev.type === "key" && ev.name === "ctrl-c") {
        cleanupAndExit(0);
        return;
      }

      if (ev.type === "mouse-click") {
        hitboxes.handleMouseClick(ev.row, ev.col);
        continue;
      }

      if (ev.type === "mouse-wheel") {
        if (state.showOnboarding) {
          state.onboardingCursor =
            ev.direction === "up"
              ? Math.max(0, state.onboardingCursor - 1)
              : Math.min(2, state.onboardingCursor + 1);
          render();
          continue;
        }
        const cur = state.cursorByTab[state.tab] || 0;
        state.cursorByTab[state.tab] =
          ev.direction === "up"
            ? Math.max(0, cur - 1)
            : Math.min(Math.max(0, currentItems.length - 1), cur + 1);
        state.form.hasTypedInCurrentRow = false;
        render();
        continue;
      }

      if (ev.type !== "key") continue;

      if (state.showOnboarding) {
        if (ev.name === "up" || (ev.name === "char" && ev.char === "k")) {
          state.onboardingCursor = Math.max(0, state.onboardingCursor - 1);
          render();
          continue;
        }
        if (ev.name === "down" || (ev.name === "char" && ev.char === "j")) {
          state.onboardingCursor = Math.min(2, state.onboardingCursor + 1);
          render();
          continue;
        }
        if (ev.name === "char" && (ev.char === "1" || ev.char === "2" || ev.char === "3")) {
          state.onboardingCursor = Number(ev.char) - 1;
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          if (ev.char === "1") {
            triggerHistoryImport();
          } else if (ev.char === "2") {
            triggerHistoryImport();
            await triggerLanScan();
          } else {
            render();
          }
          continue;
        }
        if (ev.name === "enter" || ev.name === "space") {
          const choice = state.onboardingCursor;
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          if (choice === 0) {
            triggerHistoryImport();
          } else if (choice === 1) {
            triggerHistoryImport();
            await triggerLanScan();
          } else {
            render();
          }
          continue;
        }
        if (ev.name === "escape" || (ev.name === "char" && (ev.char === "q" || ev.char === "Q"))) {
          updateConfig({ firstRunCompleted: true });
          state.showOnboarding = false;
          render();
          continue;
        }
        continue;
      }

      if (state.searchActive) {
        if (ev.name === "escape" || ev.name === "enter") {
          if (ev.name === "escape") state.searchQuery = "";
          state.searchActive = false;
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        if (ev.name === "backspace" || ev.name === "delete") {
          state.searchQuery = state.searchQuery.slice(0, -1);
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        if (ev.name === "clear-line") {
          state.searchQuery = "";
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        if ((ev.name === "char" || ev.name === "space") && ev.char) {
          state.searchQuery += ev.char;
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        continue;
      }

      if (await handleFormTabInput(ev)) {
        continue;
      }

      const tabOrder: ScreenTab[] = ["hosts", "form", "scan", "keys", "settings"];
      if (ev.name === "tab" || ev.name === "right") {
        const nextIdx = (tabOrder.indexOf(state.tab) + 1) % tabOrder.length;
        state.tab = tabOrder[nextIdx];
        render();
        continue;
      }
      if (ev.name === "shift-tab" || ev.name === "left") {
        const prevIdx = (tabOrder.indexOf(state.tab) - 1 + tabOrder.length) % tabOrder.length;
        state.tab = tabOrder[prevIdx];
        render();
        continue;
      }
      if (ev.name === "f1") {
        state.tab = "hosts";
        render();
        continue;
      }
      if (ev.name === "f2") {
        openAddForm();
        continue;
      }
      if (ev.name === "f3") {
        state.tab = "scan";
        render();
        continue;
      }
      if (ev.name === "f4") {
        state.tab = "keys";
        render();
        continue;
      }
      if (ev.name === "f5") {
        state.tab = "settings";
        render();
        continue;
      }

      if (ev.name === "up" || (ev.name === "char" && ev.char === "k")) {
        state.cursorByTab[state.tab] = Math.max(0, (state.cursorByTab[state.tab] || 0) - 1);
        render();
        continue;
      }
      if (ev.name === "down" || (ev.name === "char" && ev.char === "j")) {
        state.cursorByTab[state.tab] = Math.min(
          Math.max(0, currentItems.length - 1),
          (state.cursorByTab[state.tab] || 0) + 1
        );
        render();
        continue;
      }
      if (ev.name === "home" || ev.name === "pageup") {
        state.cursorByTab[state.tab] = 0;
        render();
        continue;
      }
      if (ev.name === "end" || ev.name === "pagedown") {
        state.cursorByTab[state.tab] = Math.max(0, currentItems.length - 1);
        render();
        continue;
      }

      if (ev.name === "enter" || ev.name === "space") {
        const activeItem = currentItems[state.cursorByTab[state.tab] || 0];
        if (activeItem) {
          await activeItem.onActivate();
        }
        continue;
      }

      if (ev.name === "char" && ev.char && /^[1-9]$/.test(ev.char)) {
        const targetNum = Number(ev.char);
        const idx = currentItems.findIndex((it) => it.num === targetNum);
        if (idx !== -1) {
          state.cursorByTab[state.tab] = idx;
          state.form.hasTypedInCurrentRow = false;
          render();
        }
        continue;
      }

      if (ev.name === "escape") {
        if (state.searchQuery) {
          state.searchQuery = "";
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        if (state.tab !== "hosts") {
          state.tab = "hosts";
          render();
          continue;
        }
        cleanupAndExit(0);
        return;
      }

      if (ev.name === "char" && (ev.char === "q" || ev.char === "Q" || ev.char === "0")) {
        if (ev.char === "0" && state.tab !== "hosts") {
          state.tab = "hosts";
          render();
          continue;
        }
        cleanupAndExit(0);
        return;
      }

      if (state.tab === "hosts" && ev.name === "char" && ev.char) {
        const ch = ev.char.toLowerCase();
        if (ch === "/") {
          state.searchActive = true;
          render();
          continue;
        }
        if (ch === "a") {
          openAddForm();
          continue;
        }
        if (ch === "e") {
          const h = getSelectedHost();
          if (h) openAddForm(h, false);
          continue;
        }
        if (ch === "c") {
          const h = getSelectedHost();
          if (h) openAddForm(h, true);
          continue;
        }
        if (ch === "s") {
          const h = getSelectedHost();
          if (h) {
            const pinned = togglePinHost(h.alias);
            setStatus(
              getConfig().lang === "tr"
                ? `${h.alias} ${pinned ? "listenin en ustune sabitlendi [*]" : "sabitlemesi kaldirildi"}`
                : `${h.alias} ${pinned ? "pinned to top [*]" : "unpinned"}`,
              "ok"
            );
            render();
          }
          continue;
        }
        if (ch === "f") {
          const h = getSelectedHost();
          if (h) await openSftpToHost(h);
          continue;
        }
        if (ch === "w") {
          const h = getSelectedHost();
          if (h) await connectToHost(h, "window");
          continue;
        }
        if (ch === "t") {
          await triggerHostTest();
          continue;
        }
        if (ch === "n") {
          await triggerLanScan();
          continue;
        }
        if (ch === "i") {
          triggerHistoryImport();
          continue;
        }
        if (ch === "d") {
          const h = getSelectedHost();
          if (h) {
            removeHost(h.alias);
            setStatus(
              getConfig().lang === "tr" ? `Sunucu silindi: ${h.alias}` : `Deleted host: ${h.alias}`,
              "warn"
            );
            state.cursorByTab.hosts = Math.max(0, state.cursorByTab.hosts - 1);
            render();
          }
          continue;
        }
        if (ch === "g") {
          const all = loadAllHosts();
          const groups = Array.from(
            new Set(["ALL", ...all.map((h) => (h.group || "DEFAULT").toUpperCase())])
          );
          const idx = groups.indexOf(state.selectedGroup);
          state.selectedGroup = groups[(idx + 1) % groups.length];
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
      }
    }
  });
}
