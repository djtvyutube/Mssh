/**
 * MSSH Unified Mouse (SGR / X10) & Keyboard Input Engine
 * Provides clickable hitboxes, scroll wheel events, arrow keys, and number shortcuts
 * across Windows 10/11/Server (ConPTY / Windows Terminal / CMD / PowerShell) and Linux TTYs.
 */

export interface ClickHitbox {
  id: string;
  row: number;       // 1-based terminal row
  colStart: number;  // 1-based inclusive start column
  colEnd: number;    // 1-based inclusive end column
  onClick: (isDoubleClick: boolean) => void | Promise<void>;
}

export class HitboxRegistry {
  private boxes: ClickHitbox[] = [];
  private lastClickedId: string | null = null;
  private lastClickTime = 0;

  public clear(): void {
    this.boxes = [];
  }

  public register(box: ClickHitbox): void {
    this.boxes.push(box);
  }

  public registerFullRow(
    id: string,
    row: number,
    maxCols: number,
    onClick: (isDoubleClick: boolean) => void | Promise<void>
  ): void {
    this.boxes.push({
      id,
      row,
      colStart: 1,
      colEnd: Math.max(1, maxCols),
      onClick
    });
  }

  public handleMouseClick(row: number, col: number): boolean {
    // Search in reverse registration order so specific buttons on a row take precedence over full-row hitboxes
    for (let i = this.boxes.length - 1; i >= 0; i--) {
      const b = this.boxes[i];
      if (b.row === row && col >= b.colStart && col <= b.colEnd) {
        const now = Date.now();
        const isDouble = this.lastClickedId === b.id && now - this.lastClickTime < 500;
        this.lastClickedId = b.id;
        this.lastClickTime = now;
        void b.onClick(isDouble);
        return true;
      }
    }
    return false;
  }
}

export type ParsedInputEvent =
  | { type: "mouse-click"; row: number; col: number; button: "left" | "right" }
  | { type: "mouse-wheel"; direction: "up" | "down" }
  | {
      type: "key";
      name:
        | "up"
        | "down"
        | "left"
        | "right"
        | "enter"
        | "space"
        | "tab"
        | "shift-tab"
        | "escape"
        | "backspace"
        | "delete"
        | "pageup"
        | "pagedown"
        | "home"
        | "end"
        | "f1"
        | "f2"
        | "f3"
        | "f4"
        | "f5"
        | "ctrl-c"
        | "char";
      raw: string;
      char?: string;
    };

export function enableMouseAndAltScreen(): void {
  // Enter alternate screen, hide cursor, clear screen, enable mouse click & SGR extended coordinates
  process.stdout.write(
    "\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[2J\x1b[H"
  );
}

export function disableMouseAndLeaveAltScreen(): void {
  // Disable mouse modes, show cursor, restore normal terminal buffer
  process.stdout.write(
    "\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?25h\x1b[?1049l"
  );
}

export function parseTerminalInputChunk(chunk: Buffer): ParsedInputEvent[] {
  const str = chunk.toString("utf8");
  const events: ParsedInputEvent[] = [];

  // 1. Check for SGR mouse sequences: \x1b[<btn;col;rowM or m
  const sgrRegex = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = sgrRegex.exec(str)) !== null) {
    if (match.index > lastIndex) {
      events.push(...parseKeySegment(str.slice(lastIndex, match.index)));
    }
    lastIndex = sgrRegex.lastIndex;

    const btnCode = Number(match[1]);
    const col = Number(match[2]);
    const row = Number(match[3]);
    const isRelease = match[4] === "m";

    if (btnCode === 64) {
      events.push({ type: "mouse-wheel", direction: "up" });
    } else if (btnCode === 65) {
      events.push({ type: "mouse-wheel", direction: "down" });
    } else if (!isRelease) {
      // Ignore motion drag events (bit 32)
      if ((btnCode & 32) === 0) {
        const button = (btnCode & 3) === 2 ? "right" : "left";
        events.push({ type: "mouse-click", row, col, button });
      }
    }
  }

  if (lastIndex < str.length) {
    events.push(...parseKeySegment(str.slice(lastIndex)));
  }

  return events;
}

function parseKeySegment(seg: string): ParsedInputEvent[] {
  if (!seg) return [];

  // Legacy X10 mouse sequence: \x1b[M + 3 bytes
  if (seg.startsWith("\x1b[M") && seg.length >= 6) {
    const cb = seg.charCodeAt(3) - 32;
    const cx = seg.charCodeAt(4) - 32;
    const cy = seg.charCodeAt(5) - 32;
    if (cb === 64) return [{ type: "mouse-wheel", direction: "up" }];
    if (cb === 65) return [{ type: "mouse-wheel", direction: "down" }];
    if ((cb & 3) !== 3 && (cb & 32) === 0) {
      return [
        {
          type: "mouse-click",
          row: cy,
          col: cx,
          button: (cb & 3) === 2 ? "right" : "left"
        }
      ];
    }
    return [];
  }

  if (seg === "\u0003") {
    return [{ type: "key", name: "ctrl-c", raw: seg }];
  }
  if (seg === "\r" || seg === "\n" || seg === "\r\n") {
    return [{ type: "key", name: "enter", raw: seg }];
  }
  if (seg === "\t") {
    return [{ type: "key", name: "tab", raw: seg }];
  }
  if (seg === "\x1b[Z") {
    return [{ type: "key", name: "shift-tab", raw: seg }];
  }
  if (seg === "\u001b") {
    return [{ type: "key", name: "escape", raw: seg }];
  }
  if (seg === "\u007f" || seg === "\b") {
    return [{ type: "key", name: "backspace", raw: seg }];
  }
  if (seg === "\x1b[3~") {
    return [{ type: "key", name: "delete", raw: seg }];
  }

  // Arrow keys (ANSI & Application Cursor mode)
  if (seg === "\x1b[A" || seg === "\x1bOA") {
    return [{ type: "key", name: "up", raw: seg }];
  }
  if (seg === "\x1b[B" || seg === "\x1bOB") {
    return [{ type: "key", name: "down", raw: seg }];
  }
  if (seg === "\x1b[C" || seg === "\x1bOC") {
    return [{ type: "key", name: "right", raw: seg }];
  }
  if (seg === "\x1b[D" || seg === "\x1bOD") {
    return [{ type: "key", name: "left", raw: seg }];
  }

  // Page / Home / End
  if (seg === "\x1b[5~") {
    return [{ type: "key", name: "pageup", raw: seg }];
  }
  if (seg === "\x1b[6~") {
    return [{ type: "key", name: "pagedown", raw: seg }];
  }
  if (seg === "\x1b[H" || seg === "\x1bOH" || seg === "\x1b[1~") {
    return [{ type: "key", name: "home", raw: seg }];
  }
  if (seg === "\x1b[F" || seg === "\x1bOF" || seg === "\x1b[4~") {
    return [{ type: "key", name: "end", raw: seg }];
  }

  // F1 - F5
  if (seg === "\x1bOP" || seg === "\x1b[11~" || seg === "\x1b[[A") {
    return [{ type: "key", name: "f1", raw: seg }];
  }
  if (seg === "\x1bOQ" || seg === "\x1b[12~" || seg === "\x1b[[B") {
    return [{ type: "key", name: "f2", raw: seg }];
  }
  if (seg === "\x1bOR" || seg === "\x1b[13~" || seg === "\x1b[[C") {
    return [{ type: "key", name: "f3", raw: seg }];
  }
  if (seg === "\x1bOS" || seg === "\x1b[14~" || seg === "\x1b[[D") {
    return [{ type: "key", name: "f4", raw: seg }];
  }
  if (seg === "\x1b[15~" || seg === "\x1b[[E") {
    return [{ type: "key", name: "f5", raw: seg }];
  }

  if (seg === " ") {
    return [{ type: "key", name: "space", raw: seg, char: " " }];
  }

  // Ignore other unrecognized escape sequences
  if (seg.startsWith("\x1b")) {
    return [];
  }

  // Printable character(s) (handles single keystrokes and pasted strings)
  const chars: ParsedInputEvent[] = [];
  for (const ch of Array.from(seg)) {
    if (ch >= " ") {
      chars.push({ type: "key", name: "char", raw: ch, char: ch });
    }
  }
  return chars;
}
