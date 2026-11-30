export type LanguageCode = "tr" | "en";
export type AnimationMode = "on" | "fast" | "off";
export type HandoffMode = "inline" | "window";
export type StrictHostKeyMode = "accept-new" | "yes" | "no" | "ask";

export interface PortForwardRule {
  type: "local" | "remote" | "dynamic";
  spec: string; // e.g. "8080:localhost:80" for -L/-R, or "1080" for -D
}

export interface HostProfile {
  alias: string;
  hostname: string;
  user: string;
  port: number;
  identityFile?: string;
  proxyJump?: string;
  forwards: PortForwardRule[];
  serverAliveInterval?: number;
  strictHostKeyChecking?: StrictHostKeyMode;
  compression?: boolean;
  requestTty?: boolean;
  remoteCommand?: string;
  extraFlags?: string[];
  group: string;
  tags: string[];
  description?: string;
  pinned?: boolean;
  allowMcpExec?: boolean;
  createdAt: string;
  updatedAt: string;
  lastConnectedAt?: string;
  connectionCount: number;
}

export interface SshKeyInfo {
  name: string;
  privateKeyPath: string;
  publicKeyPath?: string;
  hasPrivateKey: boolean;
  hasPublicKey: boolean;
  type: string; // ED25519, RSA, ECDSA, UNKNOWN
  fingerprint?: string;
  comment?: string;
  publicKeyContent?: string;
  permissionsSecure: boolean;
  permissionDetail: string;
}

export interface McpSecurityPolicy {
  allowRemoteExec: boolean;
  commandTimeoutMs: number;
  blockedPatterns: string[];
}

export interface MsshConfig {
  version: number;
  lang: LanguageCode;
  animations: AnimationMode;
  handoffMode: HandoffMode;
  autoSyncSshConfig: boolean;
  defaultUser: string;
  defaultPort: number;
  connectTimeoutSec: number;
  firstRunCompleted: boolean;
  autoCheckUpdates: boolean;
  mcpPolicy: McpSecurityPolicy;
}

export interface ConnectionDiagnosticResult {
  alias: string;
  hostname: string;
  port: number;
  dnsResolved: boolean;
  resolvedIp?: string;
  tcpReachable: boolean;
  latencyMs?: number;
  keyPath?: string;
  keyExists: boolean;
  keyPermissionsOk: boolean;
  sshBinaryFound: boolean;
  sshVersion?: string;
  resolvedCommand: string;
  errors: string[];
  warnings: string[];
}

export interface DiscoveredSshConnection {
  alias: string;
  hostname: string;
  user: string;
  port: number;
  identityFile?: string;
  proxyJump?: string;
  source: "ssh-config" | "shell-history" | "known-hosts" | "putty";
}

export interface LanScannedSshHost {
  ip: string;
  port: number;
  latencyMs: number;
  banner?: string;
  hostname?: string;
}
