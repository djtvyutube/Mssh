/**
 * MSSH Utilitarian Terminal Theme & Zero-Flicker Frame Renderer
 * Strictly zero emojis. Uses pure ANSI color escapes and ASCII / CP437 box drawing.
 */

const isNoColor = Boolean(process.env.NO_COLOR) || process.env.TERM === "dumb";

function wrap(code: string, resetCode: string, text: string): string {
  if (isNoColor) return text;
  return `\x1b[${code}m${text}\x1b[${resetCode}m`;
}

export const theme = {
  bold: (s: string) => wrap("1", "22", s),
  dim: (s: string) => wrap("2", "22", s),
  inverse: (s: string) => wrap("7", "27", s),

  accent: (s: string) => wrap("38;5;45", "39", s),        // High-contrast Cyan
  accentBold: (s: string) => wrap("1;38;5;45", "22;39", s),
  secondary: (s: string) => wrap("38;5;39", "39", s),     // Steel Blue
  highlight: (s: string) => wrap("1;38;5;214", "22;39", s), // Industrial Amber
  success: (s: string) => wrap("1;38;5;46", "22;39", s),  // Terminal Green
  warning: (s: string) => wrap("1;38;5;214", "22;39", s), // Amber
  danger: (s: string) => wrap("1;38;5;196", "22;39", s),  // Crimson Red
  muted: (s: string) => wrap("38;5;244", "39", s),        // Neutral Gray
  border: (s: string) => wrap("38;5;240", "39", s),       // Dark Frame Gray
  white: (s: string) => wrap("1;37", "22;39", s),

  selectedRow: (s: string) =>
    isNoColor ? `> ${s}` : `\x1b[48;5;24;38;5;255;1m${s}\x1b[0m`,
  activeTab: (s: string) =>
    isNoColor ? `[${s}]` : `\x1b[48;5;45;38;5;16;1m ${s} \x1b[0m`,
  inactiveTab: (s: string) =>
    isNoColor ? ` ${s} ` : `\x1b[48;5;236;38;5;250m ${s} \x1b[0m`,

  okTag: () => (isNoColor ? "[OK]" : "\x1b[1;38;5;46m[OK]\x1b[0m"),
  errTag: () => (isNoColor ? "[ERR]" : "\x1b[1;38;5;196m[ERR]\x1b[0m"),
  warnTag: () => (isNoColor ? "[WARN]" : "\x1b[1;38;5;214m[WARN]\x1b[0m"),
  infoTag: () => (isNoColor ? "[INFO]" : "\x1b[1;38;5;45m[INFO]\x1b[0m"),
  execTag: () => (isNoColor ? "[EXEC]" : "\x1b[1;38;5;45m[EXEC]\x1b[0m")
};

export function stripAnsi(input: string): string {
  return input.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

export function padRightVisible(input: string, width: number): string {
  const visibleLen = Array.from(stripAnsi(input)).length;
  if (visibleLen >= width) return input;
  return input + " ".repeat(width - visibleLen);
}

export function truncateVisible(input: string, maxLen: number): string {
  const plain = Array.from(stripAnsi(input));
  if (plain.length <= maxLen) return plain.join("");
  if (maxLen <= 3) return plain.slice(0, Math.max(0, maxLen)).join("");
  return plain.slice(0, maxLen - 3).join("") + "...";
}

/**
 * Clamps an ANSI-formatted string to at most `maxVisibleCols` visible characters
 * while preserving all color codes, preventing terminal line-wrapping.
 */
export function clampAnsi(input: string, maxVisibleCols: number): string {
  if (maxVisibleCols <= 0) return "";
  const tokenRegex = /\x1b\[[0-9;?]*[A-Za-z]|[\s\S]/gu;
  const tokens = input.match(tokenRegex);
  if (!tokens) return "";

  let visible = 0;
  let out = "";
  let hasAnsi = false;

  for (const tok of tokens) {
    if (tok.startsWith("\x1b[")) {
      out += tok;
      hasAnsi = true;
    } else {
      if (tok === "\r" || tok === "\n") continue;
      if (visible >= maxVisibleCols) break;
      out += tok;
      visible++;
    }
  }

  if (hasAnsi) {
    out += "\x1b[0m";
  }
  return out;
}

/**
 * Atomic, zero-flicker, zero-scroll terminal frame renderer.
 * Positions each row explicitly with \x1b[row;1H and clears to end of line (\x1b[K)
 * inside DEC 2026 Synchronized Output mode so the screen never flashes black
 * and never scrolls the top header off-screen.
 */
export function renderFrameAtomic(lines: string[], termCols: number, termRows: number): void {
  const safeCols = Math.max(20, termCols - 1);
  const safeRows = Math.max(10, termRows);

  let buf = "\x1b[?2026h\x1b[?25l"; // Begin synchronized frame update & keep cursor hidden
  for (let r = 1; r <= safeRows; r++) {
    const rawLine = r <= lines.length ? lines[r - 1] : "";
    const clamped = clampAnsi(rawLine, safeCols);
    buf += `\x1b[${r};1H${clamped}\x1b[K`;
  }
  buf += "\x1b[?2026l"; // End synchronized frame update (atomic GPU flush)
  process.stdout.write(buf);
}

export function horizontalLine(width: number, char = "-"): string {
  return theme.border(char.repeat(Math.max(1, width)));
}
