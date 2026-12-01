import os from "node:os";
import { isDocker } from "../core/runtime";
import { HandoffMode, LanguageCode } from "../core/types";
import { t } from "../i18n";
import { theme } from "./theme";

export interface BannerTelemetry {
  version: string;
  lang: LanguageCode;
  sshVersion: string | null;
  hostsCount: number;
  keysCount: number;
  handoffMode: HandoffMode;
}

const ASCII_LOGO = [
  "███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗",
  "████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║",
  "██╔████╔██║ ███████╗ ███████╗ ███████║",
  "██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║",
  "██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║",
  "╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝"
];

export function renderBannerLines(telemetry: BannerTelemetry): string[] {
  const dict = t(telemetry.lang);
  const platformStr = `${os.type().toUpperCase()} ${os.release()} (${os.arch()})${isDocker() ? " [DOCKER]" : ""}`;
  const engineStr = telemetry.sshVersion
    ? `${telemetry.sshVersion} ${theme.success(`[${dict.ready}]`)}`
    : `OpenSSH ${theme.danger(`[${dict.missing}]`)}`;
  const profileStr = `${theme.white(String(telemetry.hostsCount))} ${dict.hostsCount} / ${theme.white(String(telemetry.keysCount))} ${dict.keysCount}`;
  const handoffStr =
    telemetry.handoffMode === "inline"
      ? theme.accent(dict.zeroResidency)
      : theme.highlight(dict.windowMode);

  const rightPanel = [
    `${theme.accentBold("MSSH")} ${theme.muted("//")} ${theme.white(`v${telemetry.version}`)} ${theme.muted("-")} ${theme.secondary(dict.tagline)}`,
    `${theme.muted(dict.platform.padEnd(10, " "))}: ${theme.white(platformStr)}`,
    `${theme.muted(dict.engine.padEnd(10, " "))}: ${engineStr}`,
    `${theme.muted(dict.profiles.padEnd(10, " "))}: ${profileStr}`,
    `${theme.muted(dict.handoff.padEnd(10, " "))}: ${handoffStr}`,
    theme.border("--------------------------------------------------------")
  ];

  const gradientColors = [
    (s: string) => theme.accentBold(s),
    (s: string) => theme.accentBold(s),
    (s: string) => theme.accent(s),
    (s: string) => theme.secondary(s),
    (s: string) => theme.secondary(s),
    (s: string) => theme.muted(s)
  ];

  const lines: string[] = [];
  for (let i = 0; i < ASCII_LOGO.length; i++) {
    const colorize = gradientColors[i] || theme.accent;
    const left = colorize(ASCII_LOGO[i]);
    const sep = i === 5 ? theme.border("  +--") : theme.border("  |  ");
    const right = rightPanel[i] || "";
    lines.push(`  ${left}${sep}${right}`);
  }

  return lines;
}

export function renderCompactBanner(version: string, lang: LanguageCode): string {
  const dict = t(lang);
  return [
    theme.border("========================================================================"),
    ` ${theme.accentBold("MSSH")} ${theme.white(`v${version}`)} ${theme.muted("|")} ${theme.secondary(dict.tagline)}`,
    theme.border("========================================================================")
  ].join("\n");
}
