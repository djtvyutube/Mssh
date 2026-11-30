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
import {
  HitboxRegistry,
  ParsedInputEvent,
  disableMouseAndLeaveAltScreen,
  enableMouseAndAltScreen,
  parseTerminalInputChunk
} from "./input";

type ScreenTab = "hosts" | "form" | "scan" | "keys" | "settings";

interface HostFormDraft {
  editingOriginalAlias?: string;
  alias: string;
  hostname: string;
  user: string;
  port: string;
  identityFile: string;
  group: string;
  proxyOrForwards: string;
  activeEditField: number | null;
}

interface UiItem {
  num: number;
  label: string;
  rightText?: string;
  isAction?: boolean;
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

function createDefaultFormDraft(existing?: HostProfile, isClone = false): HostFormDraft {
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
    activeEditField: null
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
          state.statusMessage = isTr
            ? `Yeni surum mevcut: v${up.latestVersion} (Ayarlar sekmesinden [6] ile guncelleyin)`
            : `New version available: v${up.latestVersion} (Update in Settings tab via [6])`;
          state.statusType = "warn";
          render();
        }
      })
      .catch(() => {});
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
        // Ignore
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
        // Ignore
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
        // Ignore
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
    state.form = createDefaultFormDraft(existing, isClone);
    state.tab = "form";
    state.cursorByTab.form = existing && !isClone ? 7 : 0;
    render();
  };

  const saveFormAndOptionallyConnect = async (connectNow: boolean): Promise<void> => {
    const isTr = getConfig().lang === "tr";
    const draft = state.form;
    const alias = draft.alias.trim() || draft.hostname.trim().replace(/[^A-Za-z0-9._-]/g, "-");
    const hostname = draft.hostname.trim();

    if (!hostname) {
      setStatus(
        isTr
          ? "Lutfen [2] IP Adresi veya Hostname alanini doldurun (Enter basip yazin)."
          : "Please fill in [2] IP Address or Hostname (Press Enter to type).",
        "warn"
      );
      state.cursorByTab.form = 1;
      state.form.activeEditField = 1;
      render();
      return;
    }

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
        hostname,
        user: draft.user.trim() || "root",
        port: Number(draft.port) || 22,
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
          ? "[*] Yerel Agdaki (LAN) Acik SSH Sunucularini Otomatik Bul"
          : "[*] Scan Local Network (LAN) for Active SSH Servers",
        rightText: isTr ? "Otomatik Tarama" : "Auto LAN Scan",
        isAction: true,
        onActivate: async () => {
          await triggerLanScan();
        }
      });
      items.push({
        num: items.length + 1,
        label: isTr
          ? "[*] Bilgisayardaki Onceki SSH Baglantilarini Otomatik Al"
          : "[*] Import Previous SSH Connections from This Computer",
        rightText: isTr ? "Gecmis & Config" : "History & Config",
        isAction: true,
        onActivate: () => triggerHistoryImport()
      });

      return items;
    }

    if (state.tab === "form") {
      const keys = discoverSshKeys();
      const d = state.form;
      const isEditingField = (fIdx: number) => d.activeEditField === fIdx;
      const fmtVal = (val: string, placeholder: string, fIdx: number) => {
        if (isEditingField(fIdx)) {
          return theme.highlight(`[ ${val}_ ]`);
        }
        return val ? theme.white(val) : theme.muted(`(${placeholder})`);
      };

      items.push({
        num: 1,
        label: `${(isTr ? "Sunucu Adi (Alias)" : "Server Name (Alias)").padEnd(26, " ")}: ${fmtVal(
          d.alias,
          isTr ? "ornek: prod-sunucu" : "e.g. prod-server",
          0
        )}`,
        rightText: isTr ? "Enter: Yaz" : "Enter: Type",
        onActivate: () => {
          d.activeEditField = d.activeEditField === 0 ? null : 0;
          render();
        }
      });

      items.push({
        num: 2,
        label: `${(isTr ? "IP Adresi veya Hostname" : "IP Address or Hostname").padEnd(26, " ")}: ${fmtVal(
          d.hostname,
          isTr ? "ornek: 192.168.1.50" : "e.g. 192.168.1.50",
          1
        )}`,
        rightText: isTr ? "Enter: Yaz" : "Enter: Type",
        onActivate: () => {
          d.activeEditField = d.activeEditField === 1 ? null : 1;
          render();
        }
      });

      items.push({
        num: 3,
        label: `${(isTr ? "Kullanici Adi (User)" : "SSH Username").padEnd(26, " ")}: ${fmtVal(
          d.user,
          "root",
          2
        )}`,
        rightText: isTr ? "Enter: Yaz" : "Enter: Type",
        onActivate: () => {
          d.activeEditField = d.activeEditField === 2 ? null : 2;
          render();
        }
      });

      items.push({
        num: 4,
        label: `${(isTr ? "SSH Port" : "SSH Port").padEnd(26, " ")}: ${fmtVal(d.port, "22", 3)}`,
        rightText: isTr ? "Enter: Yaz" : "Enter: Type",
        onActivate: () => {
          d.activeEditField = d.activeEditField === 3 ? null : 3;
          render();
        }
      });

      const keyDisplay = d.identityFile
        ? path.basename(d.identityFile)
        : isTr
        ? "Varsayilan / Parola"
        : "Default / Password";

      items.push({
        num: 5,
        label: `${(isTr ? "SSH Anahtari (Key)" : "SSH Key").padEnd(26, " ")}: < ${theme.accentBold(
          keyDisplay
        )} >`,
        rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Cycle",
        onActivate: () => {
          d.activeEditField = null;
          const options = ["", ...keys.map((k) => k.privateKeyPath)];
          const curIdx = options.indexOf(d.identityFile);
          d.identityFile = options[(curIdx + 1) % options.length];
          render();
        }
      });

      items.push({
        num: 6,
        label: `${(isTr ? "Grup / Ortam" : "Group / Environment").padEnd(26, " ")}: < ${theme.accentBold(
          d.group
        )} >`,
        rightText: isTr ? "Tikla/Enter: Degistir" : "Click/Enter: Cycle",
        onActivate: () => {
          d.activeEditField = null;
          const curIdx = GROUPS_CYCLE.indexOf(d.group.toUpperCase());
          d.group = GROUPS_CYCLE[(curIdx + 1) % GROUPS_CYCLE.length];
          render();
        }
      });

      items.push({
        num: 7,
        label: `${(isTr ? "ProxyJump / Port Yonl." : "ProxyJump / Forwards").padEnd(26, " ")}: ${fmtVal(
          d.proxyOrForwards,
          "L:8080:localhost:80",
          6
        )}`,
        rightText: isTr ? "Enter: Yaz" : "Enter: Type",
        onActivate: () => {
          d.activeEditField = d.activeEditField === 6 ? null : 6;
          render();
        }
      });

      items.push({
        num: 8,
        label: isTr ? "[ KAYDET VE LISTEYE EKLE ]" : "[ SAVE HOST TO LIST ]",
        rightText: isTr ? "Kaydet" : "Save",
        isAction: true,
        onActivate: async () => {
          d.activeEditField = null;
          await saveFormAndOptionallyConnect(false);
        }
      });

      items.push({
        num: 9,
        label: isTr ? "[ KAYDET VE HEMEN BAGLAN ]" : "[ SAVE AND CONNECT NOW ]",
        rightText: isTr ? "Kaydet + Baglan" : "Save + Connect",
        isAction: true,
        onActivate: async () => {
          d.activeEditField = null;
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
          ? "Onceki SSH Baglantilarini Otomatik Tara ve Listeye Ekle"
          : "Scan and Import Previous SSH Connections on This Computer",
        rightText: "History/Config/PuTTY",
        isAction: true,
        onActivate: () => triggerHistoryImport()
      });

      items.push({
        num: 2,
        label: isTr
          ? `Yerel Agdaki (${subnetStr}) Acik SSH Sunucularini Otomatik Bul ve Ekle`
          : `Scan Local Network (${subnetStr}) for Active SSH Servers and Add`,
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
          ? "[+] Yeni SSH Anahtari Olustur (Ed25519 - Tek Tikla Otomatik)"
          : "[+] Generate New SSH Key Pair (Ed25519 - One-Click Auto)",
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
          ? "[*] Tum SSH Anahtar Izinlerini Otomatik Duzelt (Windows icacls / Linux chmod)"
          : "[*] Repair All SSH Key Permissions Automatically (Windows icacls / Linux chmod)",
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
          label: `${isCurrentKey ? "(*)" : "( )"} ${k.name.padEnd(18, " ")} [${k.type}] ${
            k.fingerprint || ""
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

    // SETTINGS TAB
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
      label: `${(isTr ? "Otomatik ~/.ssh/config Esitleme" : "Auto-Sync ~/.ssh/config").padEnd(34, " ")}: < ${
        cfg.autoSyncSshConfig ? theme.success(isTr ? "ACIK" : "ON") : theme.warning(isTr ? "KAPALI" : "OFF")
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
      label: `${(isTr ? "Yapay Zeka (MCP) Uzak Komut Izni" : "AI (MCP) Remote Command Exec").padEnd(
        34,
        " "
      )}: < ${
        cfg.mcpPolicy.allowRemoteExec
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
        setStatus(`MCP AI Remote Command Execution: ${next ? "ON" : "OFF"}`, "ok");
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

  /**
   * Renders the First-Time Setup screen using the full 6-line MSSH emblem and atomic zero-flicker output.
   */
  const renderOnboardingScreen = (termCols: number, termRows: number): void => {
    const cfg = getConfig();
    const isTr = cfg.lang === "tr";
    const allHosts = loadAllHosts();
    const keys = discoverSshKeys();
    const cols = Math.max(60, termCols - 1);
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
          ? "Onceki SSH Baglantilarimi Otomatik Tara ve Ekle (Onerilen)"
          : "Scan & Import My Previous SSH Connections (Recommended)",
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
          ? "Hem Onceki Baglantilari Al Hem de Yerel Agdaki (LAN) SSH Sunucularini Tara"
          : "Import Previous Connections AND Scan Local Network (LAN) for SSH Servers",
        desc: isTr
          ? "Gecmis baglantilari ekler ve yerel agdaki acik SSH sunucularini otomatik bulur"
          : "Imports history and scans your local /24 network for open SSH servers",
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

  /**
   * Main Zero-Flicker, Zero-Scroll Frame Renderer.
   * Always pins the full 6-line MSSH ASCII logo at Rows 1..6 and dynamically sizes the list area.
   */
  const render = (): void => {
    if (inExternalProcess) return;
    const termCols = Math.max(60, process.stdout.columns || 90);
    const termRows = Math.max(20, process.stdout.rows || 25);
    const cols = termCols - 1;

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

    // 1. Full 6-Line MSSH ASCII Emblem Pinned at Rows 1..6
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

    // 2. Clickable & Arrow-Navigable Top Tabs Bar (Row 7 & 8)
    const tabDefs: Array<{ id: ScreenTab; label: string }> = [
      { id: "hosts", label: isTr ? "Sunucular" : "Servers" },
      { id: "form", label: isTr ? "+ Sunucu Ekle" : "+ Add Server" },
      { id: "scan", label: isTr ? "Tarama & Senk" : "Scan & Sync" },
      { id: "keys", label: isTr ? "SSH Anahtarlari" : "SSH Keys" },
      { id: "settings", label: isTr ? "Ayarlar & Guncelle" : "Settings & Update" }
    ];

    let tabLine = " ";
    let currentCol = 2;
    const tabSpans: Array<{ id: ScreenTab; colStart: number; colEnd: number }> = [];

    for (const tb of tabDefs) {
      const plainLabel = ` ${tb.label} `;
      const styled =
        state.tab === tb.id ? theme.activeTab(tb.label) : theme.inactiveTab(tb.label);
      const spanWidth = plainLabel.length + 2;
      tabSpans.push({
        id: tb.id,
        colStart: currentCol,
        colEnd: currentCol + spanWidth - 1
      });
      tabLine += styled + " ";
      currentCol += spanWidth + 1;
    }

    const quitPlain = isTr ? " [Q: Cikis] " : " [Q: Quit] ";
    const quitColStart = currentCol;
    const quitColEnd = currentCol + quitPlain.length;
    tabLine += theme.danger(quitPlain);

    pushLine(" " + horizontalLine(cols - 2, "="));
    const tabRowNum = pushLine(tabLine);

    for (const sp of tabSpans) {
      hitboxes.register({
        id: `tab-${sp.id}`,
        row: tabRowNum,
        colStart: sp.colStart,
        colEnd: sp.colEnd,
        onClick: () => {
          if (sp.id === "form" && state.tab !== "form") {
            state.form = createDefaultFormDraft();
          }
          state.tab = sp.id;
          render();
        }
      });
    }
    hitboxes.register({
      id: "tab-quit",
      row: tabRowNum,
      colStart: quitColStart,
      colEnd: quitColEnd,
      onClick: () => cleanupAndExit(0)
    });

    // 3. Compact Sub-Header Row (Row 9)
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

      const subRow = pushLine(
        ` ${theme.accentBold(grpText)}  ${
          state.searchActive ? theme.highlight(searchText) : theme.muted(searchText)
        }   ${theme.muted(navHint)}`
      );
      hitboxes.register({
        id: "filter-group",
        row: subRow,
        colStart: 2,
        colEnd: 2 + grpText.length + 1,
        onClick: () => {
          const all = loadAllHosts();
          const groups = Array.from(
            new Set(["ALL", ...all.map((h) => (h.group || "DEFAULT").toUpperCase())])
          );
          const idx = groups.indexOf(state.selectedGroup);
          state.selectedGroup = groups[(idx + 1) % groups.length];
          state.cursorByTab.hosts = 0;
          render();
        }
      });
      hitboxes.register({
        id: "filter-search",
        row: subRow,
        colStart: 5 + grpText.length,
        colEnd: 5 + grpText.length + searchText.length + 2,
        onClick: () => {
          state.searchActive = !state.searchActive;
          render();
        }
      });
    } else if (state.tab === "form") {
      const title = state.form.editingOriginalAlias
        ? isTr
          ? `SUNUCU DUZENLE: ${state.form.editingOriginalAlias} (Tikla, Ok+Enter veya 1-9)`
          : `EDIT SERVER: ${state.form.editingOriginalAlias} (Click, Arrows+Enter, or 1-9)`
        : isTr
        ? "YENI SUNUCU EKLE (Tikla, Ok+Enter veya 1-9 ile sec)"
        : "ADD NEW SERVER (Click, Arrows+Enter, or press 1-9)";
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

    // 4. Main Interactive Numbered List Area
    // Reserve exactly 4 footer lines at the bottom so lines.length NEVER exceeds termRows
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
        const alreadySelected = state.cursorByTab[state.tab] === actualIdx;
        state.cursorByTab[state.tab] = actualIdx;
        if (state.tab !== "hosts" || item.isAction || alreadySelected || isDouble) {
          void item.onActivate();
        } else {
          render();
        }
      });
    });

    while (lines.length < termRows - footerLinesCount) {
      pushLine("");
    }

    // 5. Footer Area (Strictly 4 lines: divider, buttons, divider, status)
    pushLine(" " + horizontalLine(cols - 2, "-"));

    if (state.tab === "hosts") {
      const actions: Array<{ id: string; label: string; run: () => void | Promise<void> }> = [
        {
          id: "act-connect",
          label: isTr ? " [Baglan:Enter] " : " [Connect:Enter] ",
          run: async () => {
            const h = getSelectedHost();
            if (h) await connectToHost(h);
          }
        },
        {
          id: "act-win",
          label: isTr ? " [Pencere:W] " : " [Window:W] ",
          run: async () => {
            const h = getSelectedHost();
            if (h) await connectToHost(h, "window");
          }
        },
        {
          id: "act-sftp",
          label: " [SFTP:F] ",
          run: async () => {
            const h = getSelectedHost();
            if (h) await openSftpToHost(h);
          }
        },
        {
          id: "act-pin",
          label: isTr ? " [Sabitle:S] " : " [Pin:S] ",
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
          label: isTr ? " [Kopyala:C] " : " [Clone:C] ",
          run: () => {
            const h = getSelectedHost();
            if (h) openAddForm(h, true);
          }
        },
        {
          id: "act-edit",
          label: isTr ? " [Duzenle:E] " : " [Edit:E] ",
          run: () => {
            const h = getSelectedHost();
            if (h) openAddForm(h, false);
          }
        },
        {
          id: "act-test",
          label: " [Test:T] ",
          run: async () => {
            await triggerHostTest();
          }
        },
        {
          id: "act-del",
          label: isTr ? " [Sil:D] " : " [Del:D] ",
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

      let btnLine = " ";
      let bCol = 2;
      const btnSpans: Array<{
        id: string;
        colStart: number;
        colEnd: number;
        run: () => void | Promise<void>;
      }> = [];

      for (const act of actions) {
        const w = act.label.length;
        if (bCol + w > cols - 1) break;
        btnSpans.push({ id: act.id, colStart: bCol, colEnd: bCol + w - 1, run: act.run });
        btnLine += theme.inactiveTab(act.label.trim()) + " ";
        bCol += w + 1;
      }

      const btnRow = pushLine(btnLine);
      for (const sp of btnSpans) {
        hitboxes.register({
          id: sp.id,
          row: btnRow,
          colStart: sp.colStart,
          colEnd: sp.colEnd,
          onClick: () => sp.run()
        });
      }
    } else {
      const backLabel = isTr
        ? " [ <- Sunucu Listesine Don (ESC) ] "
        : " [ <- Back to Server List (ESC) ] ";
      const backRow = pushLine(` ${theme.inactiveTab(backLabel.trim())}`);
      hitboxes.register({
        id: "btn-back-hosts",
        row: backRow,
        colStart: 2,
        colEnd: 2 + backLabel.length,
        onClick: () => {
          state.form.activeEditField = null;
          state.tab = "hosts";
          render();
        }
      });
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

  const handleFormFieldEditInput = (ev: ParsedInputEvent): boolean => {
    const fIdx = state.form.activeEditField;
    if (fIdx === null || state.tab !== "form") return false;
    if (ev.type !== "key") return false;

    const getFieldKey = (
      idx: number
    ): "alias" | "hostname" | "user" | "port" | "proxyOrForwards" | null => {
      if (idx === 0) return "alias";
      if (idx === 1) return "hostname";
      if (idx === 2) return "user";
      if (idx === 3) return "port";
      if (idx === 6) return "proxyOrForwards";
      return null;
    };

    const prop = getFieldKey(fIdx);
    if (!prop) {
      state.form.activeEditField = null;
      return false;
    }

    if (ev.name === "escape" || ev.name === "enter" || ev.name === "down" || ev.name === "up") {
      state.form.activeEditField = null;
      if (ev.name === "down" || ev.name === "enter") {
        state.cursorByTab.form = Math.min(currentItems.length - 1, state.cursorByTab.form + 1);
      } else if (ev.name === "up") {
        state.cursorByTab.form = Math.max(0, state.cursorByTab.form - 1);
      }
      render();
      return true;
    }

    if (ev.name === "backspace" || ev.name === "delete") {
      state.form[prop] = state.form[prop].slice(0, -1);
      render();
      return true;
    }

    if ((ev.name === "char" || ev.name === "space") && ev.char) {
      state.form[prop] += ev.char;
      render();
      return true;
    }

    return true;
  };

  enableMouseAndAltScreen();
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdout.on("resize", () => {
    render();
  });

  render();

  process.stdin.on("data", async (chunk: Buffer) => {
    if (inExternalProcess) return;
    const events = parseTerminalInputChunk(chunk);

    for (const ev of events) {
      if (ev.type === "key" && ev.name === "ctrl-c") {
        cleanupAndExit(0);
        return;
      }

      if (ev.type === "mouse-click") {
        if (state.form.activeEditField !== null) {
          state.form.activeEditField = null;
        }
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

      if (handleFormFieldEditInput(ev)) {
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
        if ((ev.name === "char" || ev.name === "space") && ev.char) {
          state.searchQuery += ev.char;
          state.cursorByTab.hosts = 0;
          render();
          continue;
        }
        continue;
      }

      const tabOrder: ScreenTab[] = ["hosts", "form", "scan", "keys", "settings"];
      if (ev.name === "right" || ev.name === "tab") {
        const nextIdx = (tabOrder.indexOf(state.tab) + 1) % tabOrder.length;
        state.tab = tabOrder[nextIdx];
        render();
        continue;
      }
      if (ev.name === "left" || ev.name === "shift-tab") {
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
          const item = currentItems[idx];
          state.cursorByTab[state.tab] = idx;
          await item.onActivate();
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
