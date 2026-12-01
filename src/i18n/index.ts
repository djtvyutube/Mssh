import { LanguageCode } from "../core/types";

export interface TranslationDictionary {
  tagline: string;
  platform: string;
  engine: string;
  profiles: string;
  handoff: string;
  hostsCount: string;
  keysCount: string;
  zeroResidency: string;
  windowMode: string;
  ready: string;
  missing: string;

  tabHosts: string;
  tabKeys: string;
  tabSync: string;
  tabSettings: string;
  tabHelp: string;
  searchPlaceholder: string;
  filterGroup: string;
  noHostsFound: string;
  hostInspector: string;
  resolvedSshCommand: string;
  statusReady: string;

  fieldAlias: string;
  fieldHostname: string;
  fieldUser: string;
  fieldPort: string;
  fieldIdentityFile: string;
  fieldProxyJump: string;
  fieldForwards: string;
  fieldGroup: string;
  fieldTags: string;
  fieldDescription: string;
  fieldKeepAlive: string;
  fieldStrictHostKey: string;
  fieldCompression: string;
  fieldRemoteCommand: string;
  fieldAllowMcpExec: string;
  fieldLastConnected: string;
  fieldConnectionCount: string;
  neverConnected: string;

  hintHostsBar: string;
  hintKeysBar: string;
  hintSyncBar: string;
  hintSettingsBar: string;

  connectingTo: string;
  launchingWindowTo: string;
  handoffComplete: string;
  preflightKeyCheck: string;
  preflightTcpProbe: string;
  preflightHandoff: string;
  hostAdded: string;
  hostUpdated: string;
  hostRemoved: string;
  hostNotFound: string;
  confirmDeletePrompt: string;
  cancelled: string;

  firstRunHeader: string;
  firstRunPrompt: string;
  scanningPreviousConnections: string;
  importedPreviousConnections: string;
  noPreviousConnectionsFound: string;
  scanningLanNetwork: string;
  lanScanCompleted: string;
  checkingForUpdates: string;
  updatingFromGithub: string;

  keyGenerated: string;
  keyPermissionsFixed: string;
  keyDeployed: string;
  noKeysFound: string;

  syncCompleted: string;
  importCompleted: string;

  mcpStarted: string;
  mcpExecDisabledErr: string;
  mcpBlockedCmdErr: string;
}

const TR: TranslationDictionary = {
  tagline: "SSH BAGLANTI MENUSU",
  platform: "SISTEM",
  engine: "SSH",
  profiles: "KAYITLAR",
  handoff: "MOD",
  hostsCount: "SUNUCU",
  keysCount: "ANAHTAR",
  zeroResidency: "Mevcut Terminal",
  windowMode: "Yeni Pencere",
  ready: "HAZIR",
  missing: "YOK",

  tabHosts: "1:SUNUCULAR",
  tabKeys: "2:SSH ANAHTARLARI",
  tabSync: "3:TARAMA & SENK",
  tabSettings: "4:AYARLAR",
  tabHelp: "?:YARDIM",
  searchPlaceholder: "Ara (Ad, IP, Kullanici, Etiket)...",
  filterGroup: "GRUP",
  noHostsFound: "Sunucu yok. [A] ekle, [N] ag tara, [I] gecmisi al.",
  hostInspector: "SUNUCU BILGISI",
  resolvedSshCommand: "SSH KOMUTU",
  statusReady: "Enter: Baglan | W: Yeni Pencere | A: Ekle | E: Duzenle | D: Sil | N: Ag Tarama | T: Test | Q: Cikis",

  fieldAlias: "Sunucu Adi",
  fieldHostname: "IP / Adres",
  fieldUser: "Kullanici",
  fieldPort: "Port",
  fieldIdentityFile: "SSH Anahtari",
  fieldProxyJump: "Atlama Sunucusu",
  fieldForwards: "Port Yonlendirme",
  fieldGroup: "Grup",
  fieldTags: "Etiketler",
  fieldDescription: "Aciklama",
  fieldKeepAlive: "KeepAlive (sn)",
  fieldStrictHostKey: "Host Key Kontrolu",
  fieldCompression: "Sikistirma (-C)",
  fieldRemoteCommand: "Uzak Komut",
  fieldAllowMcpExec: "MCP Komut Izni",
  fieldLastConnected: "Son Baglanti",
  fieldConnectionCount: "Baglanti Sayisi",
  neverConnected: "Yok",

  hintHostsBar: "[Enter] Baglan  [W] Yeni Pencere  [/] Ara  [A] Ekle  [E] Duzenle  [D] Sil  [N] Ag Tarama  [T] Test  [Q] Cikis",
  hintKeysBar: "[G] Yeni Anahtar  [F] Izinleri Onar  [C] Public Key Kopyala  [P] Sunucuya Yukle  [Q] Cikis",
  hintSyncBar: "[I] Gecmis SSH'lari Tara  [N] Agdaki SSH'lari Tara  [S] ~/.ssh/config Kaydet  [B] Yedekle  [Q] Cikis",
  hintSettingsBar: "[U] GitHub'dan Guncelle  [L] Dil (TR/EN)  [M] Baglanti Modu  [A] Animasyon  [X] MCP Izni  [Q] Cikis",

  connectingTo: "SSH baglantisi baslatiliyor",
  launchingWindowTo: "Yeni pencerede SSH baglantisi aciliyor",
  handoffComplete: "MSSH kapandi, baglanti SSH istemcisine devredildi.",
  preflightKeyCheck: "SSH anahtari kontrol ediliyor",
  preflightTcpProbe: "Sunucu kontrol ediliyor",
  preflightHandoff: "SSH oturumu aciliyor",
  hostAdded: "Sunucu eklendi",
  hostUpdated: "Sunucu guncellendi",
  hostRemoved: "Sunucu silindi",
  hostNotFound: "Sunucu bulunamadi",
  confirmDeletePrompt: "Sunucu silinsin mi? (e/H): ",
  cancelled: "Iptal edildi.",

  firstRunHeader: "MSSH ILK ACILIS",
  firstRunPrompt: "Onceki SSH baglantilari (gecmis, config, known_hosts) eklensin mi? (E/h): ",
  scanningPreviousConnections: "Onceki SSH baglantilari taraniyor...",
  importedPreviousConnections: "Onceki SSH baglantilari eklendi",
  noPreviousConnectionsFound: "Onceki SSH baglantisi bulunamadi.",
  scanningLanNetwork: "LAN taraniyor...",
  lanScanCompleted: "LAN taramasi bitti",
  checkingForUpdates: "Guncelleme kontrol ediliyor...",
  updatingFromGithub: "Guncelleme indiriliyor...",

  keyGenerated: "Yeni SSH anahtari olusturuldu",
  keyPermissionsFixed: "SSH anahtar izinleri duzeltildi",
  keyDeployed: "Public key sunucuya yuklendi",
  noKeysFound: "~/.ssh icinde anahtar yok. [G] ile olusturun.",

  syncCompleted: "Sunucu listesi ~/.ssh/config dosyasina kaydedildi",
  importCompleted: "Onceki SSH baglantilari eklendi",

  mcpStarted: "MSSH MCP sunucusu baslatildi",
  mcpExecDisabledErr: "Bu sunucuda MCP komut izni kapali.",
  mcpBlockedCmdErr: "Komut engellendi."
};

const EN: TranslationDictionary = {
  tagline: "SSH CONNECTION MENU",
  platform: "SYSTEM",
  engine: "SSH",
  profiles: "SAVED",
  handoff: "MODE",
  hostsCount: "HOSTS",
  keysCount: "KEYS",
  zeroResidency: "Current Terminal",
  windowMode: "New Window",
  ready: "READY",
  missing: "MISSING",

  tabHosts: "1:HOSTS",
  tabKeys: "2:SSH KEYS",
  tabSync: "3:SCAN & SYNC",
  tabSettings: "4:SETTINGS",
  tabHelp: "?:HELP",
  searchPlaceholder: "Search (Name, IP, User, Tag)...",
  filterGroup: "GROUP",
  noHostsFound: "No hosts. [A] add, [N] scan LAN, [I] import history.",
  hostInspector: "HOST DETAILS",
  resolvedSshCommand: "SSH COMMAND",
  statusReady: "Enter: Connect | W: New Window | A: Add | E: Edit | D: Delete | N: LAN Scan | T: Test | Q: Quit",

  fieldAlias: "Host Name",
  fieldHostname: "Hostname / IP",
  fieldUser: "User",
  fieldPort: "Port",
  fieldIdentityFile: "SSH Key",
  fieldProxyJump: "Jump Host",
  fieldForwards: "Port Forwards",
  fieldGroup: "Group",
  fieldTags: "Tags",
  fieldDescription: "Description",
  fieldKeepAlive: "KeepAlive (sec)",
  fieldStrictHostKey: "Host Key Check",
  fieldCompression: "Compression (-C)",
  fieldRemoteCommand: "Remote Command",
  fieldAllowMcpExec: "MCP Exec Allowed",
  fieldLastConnected: "Last Connected",
  fieldConnectionCount: "Connections",
  neverConnected: "Never",

  hintHostsBar: "[Enter] Connect  [W] New Window  [/] Search  [A] Add  [E] Edit  [D] Delete  [N] LAN Scan  [T] Test  [Q] Quit",
  hintKeysBar: "[G] Generate Key  [F] Fix Permissions  [C] Copy Public Key  [P] Deploy to Host  [Q] Quit",
  hintSyncBar: "[I] Scan Previous SSH  [N] Scan LAN Network  [S] Save ~/.ssh/config  [B] Backup  [Q] Quit",
  hintSettingsBar: "[U] Update from GitHub  [L] Language (TR/EN)  [M] Connect Mode  [A] Animation  [X] MCP Exec  [Q] Quit",

  connectingTo: "Starting SSH connection to",
  launchingWindowTo: "Opening SSH connection in a new window to",
  handoffComplete: "MSSH exited; connection handed to ssh.",
  preflightKeyCheck: "Checking SSH key",
  preflightTcpProbe: "Checking host",
  preflightHandoff: "Opening SSH session",
  hostAdded: "Host saved",
  hostUpdated: "Host updated",
  hostRemoved: "Host deleted",
  hostNotFound: "Host not found",
  confirmDeletePrompt: "Delete this host? (y/N): ",
  cancelled: "Cancelled.",

  firstRunHeader: "MSSH FIRST RUN",
  firstRunPrompt: "Import previous SSH connections (history, config, known_hosts)? (Y/n): ",
  scanningPreviousConnections: "Scanning previous SSH connections...",
  importedPreviousConnections: "Imported previous SSH connections",
  noPreviousConnectionsFound: "No previous SSH connections found.",
  scanningLanNetwork: "Scanning LAN...",
  lanScanCompleted: "LAN scan finished",
  checkingForUpdates: "Checking for updates...",
  updatingFromGithub: "Downloading update...",

  keyGenerated: "New SSH key generated",
  keyPermissionsFixed: "SSH key permissions fixed",
  keyDeployed: "Public key deployed to host",
  noKeysFound: "No keys in ~/.ssh. Press [G] to generate one.",

  syncCompleted: "Host list saved to ~/.ssh/config",
  importCompleted: "Imported previous SSH connections",

  mcpStarted: "MSSH MCP server started",
  mcpExecDisabledErr: "MCP command execution is disabled for this host.",
  mcpBlockedCmdErr: "Command blocked."
};

export function detectDefaultLanguage(): LanguageCode {
  const explicit = (process.env.MSSH_LANG || "").trim().toLowerCase();
  if (explicit === "tr" || explicit.startsWith("tr_") || explicit.startsWith("tr-")) {
    return "tr";
  }
  if (explicit === "en" || explicit.startsWith("en_") || explicit.startsWith("en-")) {
    return "en";
  }

  const envLang = (
    process.env.LC_ALL ||
    process.env.LC_MESSAGES ||
    process.env.LANG ||
    process.env.LANGUAGE ||
    ""
  ).toLowerCase();

  if (envLang.startsWith("tr")) {
    return "tr";
  }
  if (envLang.startsWith("en")) {
    return "en";
  }

  try {
    const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
    if (intlLocale.startsWith("tr")) {
      return "tr";
    }
  } catch {
  }

  return "en";
}

export function t(lang: LanguageCode): TranslationDictionary {
  return lang === "tr" ? TR : EN;
}
