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

  // TUI Tabs & Headers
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

  // Host fields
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

  // Hotkey hints
  hintHostsBar: string;
  hintKeysBar: string;
  hintSyncBar: string;
  hintSettingsBar: string;

  // Actions & Prompts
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

  // Key Manager
  keyGenerated: string;
  keyPermissionsFixed: string;
  keyDeployed: string;
  noKeysFound: string;

  // Sync
  syncCompleted: string;
  importCompleted: string;

  // MCP
  mcpStarted: string;
  mcpExecDisabledErr: string;
  mcpBlockedCmdErr: string;
}

const TR: TranslationDictionary = {
  tagline: "SIFIR KALINTILI SSH BAGLANTI ORKESTRATORU",
  platform: "PLATFORM",
  engine: "MOTOR",
  profiles: "ENVANTER",
  handoff: "DEVIR MODU",
  hostsCount: "SUNUCU",
  keysCount: "ANAHTAR",
  zeroResidency: "DOGRUDAN TERMINAL DEVRI [0 MB RAM]",
  windowMode: "YENI TERMINAL PENCERESI",
  ready: "HAZIR",
  missing: "YOK",

  tabHosts: "1:SUNUCULAR",
  tabKeys: "2:SSH ANAHTARLARI",
  tabSync: "3:SSH CONFIG SENK",
  tabSettings: "4:AYARLAR & MCP",
  tabHelp: "?:YARDIM",
  searchPlaceholder: "Ara (Takma ad, IP, Kullanici, Etiket)...",
  filterGroup: "GRUP",
  noHostsFound: "Kayitli sunucu bulunamadi. Yeni sunucu eklemek icin [A] tusuna basin.",
  hostInspector: "SUNUCU DETAYLARI VE BAGLANTI PROFILI",
  resolvedSshCommand: "URETILEN DOGRAL OPENSSH KOMUTU",
  statusReady: "Baglanti icin Enter, Yeni pencere icin W, Ekle: A, Duzenle: E, Sil: D, Test: T, Cikis: Q",

  fieldAlias: "Takma Ad (Alias)",
  fieldHostname: "Sunucu Adresi (IP/Host)",
  fieldUser: "Kullanici (User)",
  fieldPort: "Port",
  fieldIdentityFile: "SSH Anahtari (Key)",
  fieldProxyJump: "Atlama Sunucusu (ProxyJump)",
  fieldForwards: "Port Yonlendirme (-L/-R/-D)",
  fieldGroup: "Grup / Ortam",
  fieldTags: "Etiketler",
  fieldDescription: "Aciklama",
  fieldKeepAlive: "KeepAlive (sn)",
  fieldStrictHostKey: "Host Key Kontrolu",
  fieldCompression: "Sikistirma (-C)",
  fieldRemoteCommand: "Uzak Komut",
  fieldAllowMcpExec: "MCP AI Komut Izni",
  fieldLastConnected: "Son Baglanti",
  fieldConnectionCount: "Baglanti Sayisi",
  neverConnected: "Hic baglanilmadi",

  hintHostsBar: "[Enter] Baglan  [W] Yeni Pencere  [/] Ara  [G] Grup  [A] Ekle  [E] Duzenle  [D] Sil  [T] Test  [Q] Cikis",
  hintKeysBar: "[G] Yeni Anahtar Uret  [F] Izinleri Onar (chmod/icacls)  [C] Public Key Kopyala  [P] Sunucuya Yukle  [Q] Cikis",
  hintSyncBar: "[S] ~/.ssh/config Senkronize Et  [I] ~/.ssh/config Iceri Aktar  [B] JSON Yedekle  [Q] Cikis",
  hintSettingsBar: "[L] Dil Degistir (TR/EN)  [M] Devir Modu (Inline/Window)  [A] Animasyon  [X] MCP Uzak Komut Izni  [Q] Cikis",

  connectingTo: "Sunucuya dogal OpenSSH uzerinden baglaniliyor",
  launchingWindowTo: "Yeni terminal penceresinde OpenSSH oturumu baslatiliyor",
  handoffComplete: "MSSH bellekten tamamen kapatiliyor, kontrol OpenSSH istemcisine devredildi.",
  preflightKeyCheck: "ANAHTAR VE IZIN DOGRULAMASI",
  preflightTcpProbe: "HEDEF SOKET ERISIM KONTROLU",
  preflightHandoff: "DOGAL OPENSSH SUREC DEVRI",
  hostAdded: "Sunucu profili kaydedildi",
  hostUpdated: "Sunucu profili guncellendi",
  hostRemoved: "Sunucu profili silindi",
  hostNotFound: "Belirtilen takma ada sahip sunucu bulunamadi",
  confirmDeletePrompt: "Bu sunucu profilini silmek istediginize emin misiniz? (y/N): ",
  cancelled: "Islem iptal edildi.",

  keyGenerated: "Yeni SSH anahtar cifti basariyla olusturuldu ve dosya izinleri kilitlendi",
  keyPermissionsFixed: "SSH anahtar dosya izinleri isletim sistemi guvenlik politikasina gore onarildi",
  keyDeployed: "Public key hedef sunucunun ~/.ssh/authorized_keys dosyasina islendi",
  noKeysFound: "~/.ssh dizininde SSH anahtari bulunamadi. [G] ile yeni bir Ed25519 anahtari uretebilirsiniz.",

  syncCompleted: "Tum MSSH sunucu profilleri ~/.ssh/config dosyasina senkronize edildi",
  importCompleted: "~/.ssh/config dosyasindaki mevcut sunucular MSSH envanterine aktarildi",

  mcpStarted: "MSSH Model Context Protocol (MCP) sunucusu stdio uzerinde dinlemede",
  mcpExecDisabledErr: "Guvenlik Politikasi: Bu sunucu icin MCP uzerinden dogrudan komut calistirma izni kapali.",
  mcpBlockedCmdErr: "Guvenlik Politikasi: Tehlikeli kalip iceren komut engellendi."
};

const EN: TranslationDictionary = {
  tagline: "ZERO-RESIDENCY SSH CONNECTION ORCHESTRATOR",
  platform: "PLATFORM",
  engine: "ENGINE",
  profiles: "INVENTORY",
  handoff: "HANDOFF",
  hostsCount: "HOSTS",
  keysCount: "KEYS",
  zeroResidency: "DIRECT TERMINAL HANDOFF [0 MB RAM]",
  windowMode: "DETACHED TERMINAL WINDOW",
  ready: "READY",
  missing: "MISSING",

  tabHosts: "1:HOSTS",
  tabKeys: "2:SSH KEYS",
  tabSync: "3:SSH CONFIG SYNC",
  tabSettings: "4:SETTINGS & MCP",
  tabHelp: "?:HELP",
  searchPlaceholder: "Search (Alias, IP, User, Tag)...",
  filterGroup: "GROUP",
  noHostsFound: "No hosts configured yet. Press [A] to register a new SSH host.",
  hostInspector: "HOST INSPECTOR & CONNECTION PROFILE",
  resolvedSshCommand: "RESOLVED NATIVE OPENSSH COMMAND",
  statusReady: "Press Enter to connect, W for new window, A: Add, E: Edit, D: Delete, T: Test, Q: Quit",

  fieldAlias: "Alias",
  fieldHostname: "Hostname / IP",
  fieldUser: "User",
  fieldPort: "Port",
  fieldIdentityFile: "SSH Identity Key",
  fieldProxyJump: "Jump Host (ProxyJump)",
  fieldForwards: "Port Forwards (-L/-R/-D)",
  fieldGroup: "Group / Env",
  fieldTags: "Tags",
  fieldDescription: "Description",
  fieldKeepAlive: "KeepAlive (sec)",
  fieldStrictHostKey: "StrictHostKeyChecking",
  fieldCompression: "Compression (-C)",
  fieldRemoteCommand: "Remote Command",
  fieldAllowMcpExec: "MCP AI Exec Allowed",
  fieldLastConnected: "Last Connected",
  fieldConnectionCount: "Connection Count",
  neverConnected: "Never connected",

  hintHostsBar: "[Enter] Connect  [W] New Window  [/] Search  [G] Group  [A] Add  [E] Edit  [D] Delete  [T] Test  [Q] Quit",
  hintKeysBar: "[G] Generate Key  [F] Fix Permissions (chmod/icacls)  [C] Copy Public Key  [P] Deploy to Host  [Q] Quit",
  hintSyncBar: "[S] Sync to ~/.ssh/config  [I] Import ~/.ssh/config  [B] Export JSON Backup  [Q] Quit",
  hintSettingsBar: "[L] Toggle Language (TR/EN)  [M] Handoff Mode (Inline/Window)  [A] Animations  [X] MCP Remote Exec  [Q] Quit",

  connectingTo: "Connecting via native OpenSSH client to",
  launchingWindowTo: "Launching detached OpenSSH terminal session to",
  handoffComplete: "Terminating MSSH process completely; terminal control handed off to OpenSSH.",
  preflightKeyCheck: "SSH KEY & PERMISSION VERIFICATION",
  preflightTcpProbe: "TARGET TCP SOCKET REACHABILITY",
  preflightHandoff: "NATIVE OPENSSH PROCESS HANDOFF",
  hostAdded: "Host profile saved",
  hostUpdated: "Host profile updated",
  hostRemoved: "Host profile removed",
  hostNotFound: "No host found matching alias",
  confirmDeletePrompt: "Are you sure you want to delete this host profile? (y/N): ",
  cancelled: "Operation cancelled.",

  keyGenerated: "New SSH key pair generated and file permissions locked down",
  keyPermissionsFixed: "SSH key file permissions repaired according to OS security policy",
  keyDeployed: "Public key deployed to target host ~/.ssh/authorized_keys",
  noKeysFound: "No SSH keys discovered in ~/.ssh. Press [G] to generate a new Ed25519 key pair.",

  syncCompleted: "All MSSH host profiles synchronized to ~/.ssh/config",
  importCompleted: "Existing host blocks imported from ~/.ssh/config into MSSH inventory",

  mcpStarted: "MSSH Model Context Protocol (MCP) server listening on stdio",
  mcpExecDisabledErr: "Security Policy: Remote command execution via MCP is disabled for this host.",
  mcpBlockedCmdErr: "Security Policy: Command blocked due to restricted pattern match."
};

export function detectDefaultLanguage(): LanguageCode {
  const envLang = (
    process.env.MSSH_LANG ||
    process.env.LC_ALL ||
    process.env.LC_MESSAGES ||
    process.env.LANG ||
    ""
  ).toLowerCase();
  if (envLang.startsWith("tr")) {
    return "tr";
  }
  try {
    const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
    if (intlLocale.startsWith("tr")) {
      return "tr";
    }
  } catch {
    // Fallback
  }
  return "tr"; // Default to Turkish with instant switch to English via config/TUI
}

export function t(lang: LanguageCode): TranslationDictionary {
  return lang === "en" ? EN : TR;
}
