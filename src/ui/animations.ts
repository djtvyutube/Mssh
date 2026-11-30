import { AnimationMode, LanguageCode } from "../core/types";
import { t } from "../i18n";
import { BannerTelemetry, renderBannerLines } from "./banner";
import { stripAnsi, theme } from "./theme";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Plays a crisp, skippable scanline telemetry reveal animation for the MSSH ASCII emblem.
 * Pressing any key skips the remaining animation frames immediately.
 */
export async function playStartupAnimation(
  telemetry: BannerTelemetry,
  mode: AnimationMode
): Promise<void> {
  const lines = renderBannerLines(telemetry);
  if (mode === "off" || !process.stdout.isTTY) {
    process.stdout.write("\n" + lines.join("\n") + "\n\n");
    return;
  }

  const frameDelayMs = mode === "fast" ? 18 : 35;
  let skipped = false;

  const onKeypress = () => {
    skipped = true;
  };

  const wasRaw = process.stdin.isTTY ? process.stdin.isRaw : false;
  if (process.stdin.isTTY) {
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.once("data", onKeypress);
    } catch {
      // Ignore if stdin cannot enter raw mode
    }
  }

  try {
    process.stdout.write("\x1b[?25l\n"); // Hide cursor
    for (let i = 0; i < lines.length; i++) {
      if (skipped) {
        process.stdout.write(lines[i] + "\n");
        continue;
      }
      const plain = stripAnsi(lines[i]);
      // Brief high-tech telemetry sweep preview before locking line
      const preview = theme.accent(plain.slice(0, Math.min(plain.length, 42))) + theme.dim(plain.slice(42));
      process.stdout.write("\r" + preview);
      await sleep(frameDelayMs);
      process.stdout.write("\r\x1b[2K" + lines[i] + "\n");
    }
    process.stdout.write("\n");
  } finally {
    process.stdout.write("\x1b[?25h"); // Restore cursor
    if (process.stdin.isTTY) {
      process.stdin.removeListener("data", onKeypress);
      try {
        process.stdin.setRawMode(Boolean(wasRaw));
        process.stdin.pause();
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Renders a deterministic 3-stage connection pre-flight progress sequence before
 * MSSH terminates and hands control over to native OpenSSH.
 */
export async function playConnectionPreflightAnimation(
  alias: string,
  targetSpec: string,
  lang: LanguageCode,
  mode: AnimationMode
): Promise<void> {
  const dict = t(lang);
  if (mode === "off" || !process.stdout.isTTY) {
    process.stdout.write(`${theme.execTag()} ${dict.connectingTo}: ${theme.accentBold(alias)} (${targetSpec})\n`);
    return;
  }

  const stepDelay = mode === "fast" ? 30 : 65;
  const stages = [
    { pct: 33, bar: "[######------------]", label: dict.preflightKeyCheck },
    { pct: 66, bar: "[############------]", label: dict.preflightTcpProbe },
    { pct: 100, bar: "[##################]", label: dict.preflightHandoff }
  ];

  process.stdout.write("\x1b[?25l");
  try {
    for (const stage of stages) {
      const line = `${theme.execTag()} ${theme.accentBold(stage.bar)} ${theme.white(
        `${String(stage.pct).padStart(3, " ")}%`
      )} ${theme.muted("|")} ${theme.secondary(stage.label)} ${theme.muted("->")} ${theme.white(alias)}`;
      process.stdout.write(`\r\x1b[2K${line}`);
      await sleep(stepDelay);
    }
    process.stdout.write(
      `\r\x1b[2K${theme.okTag()} ${dict.connectingTo}: ${theme.accentBold(alias)} ${theme.muted(`(${targetSpec})`)}\n` +
      `${theme.infoTag()} ${theme.dim(dict.handoffComplete)}\n\n`
    );
  } finally {
    process.stdout.write("\x1b[?25h");
  }
}
