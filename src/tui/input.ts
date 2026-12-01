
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
        | "clear-line"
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
  process.stdout.write(
    "\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[2J\x1b[H"
  );
}

export function disableMouseAndLeaveAltScreen(): void {
  process.stdout.write(
    "\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?25h\x1b[?1049l"
  );
}

const INCOMPLETE_TAIL = /\x1b\[(?:<[\d;]*|M[\s\S]{0,2}|[\d;?]*)$/;

export class TerminalInputBuffer {
  private pending = "";

  public push(chunk: Buffer): ParsedInputEvent[] {
    let str = this.pending + chunk.toString("utf8");
    this.pending = "";
    const m = INCOMPLETE_TAIL.exec(str);
    if (m && m[0].length < 24) {
      this.pending = m[0];
      str = str.slice(0, m.index);
    }
    return str ? parseTerminalInputChunk(Buffer.from(str, "utf8")) : [];
  }
}

export function parseTerminalInputChunk(chunk: Buffer): ParsedInputEvent[] {
  const str = chunk
    .toString("utf8")
    .replace(/\x1b\[200~/g, "")
    .replace(/\x1b\[201~/g, "");
  const events: ParsedInputEvent[] = [];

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
      if ((btnCode & 32) === 0) {
        const low = btnCode & 3;
        if (low !== 1) {
          events.push({ type: "mouse-click", row, col, button: low === 2 ? "right" : "left" });
        }
      }
    }
  }

  if (lastIndex < str.length) {
    events.push(...parseKeySegment(str.slice(lastIndex)));
  }

  return events;
}

const KEY_TOKEN_REGEX =
  /\x1b\[M[\s\S]{3}|\x1b\[(?:[ABCDZHF]|11~|12~|13~|14~|15~|1~|3~|4~|5~|6~|\[\w)|\x1bO[ABCDPQRSFH]|\x1b\[[0-9;?]*[A-Za-z~]|\r\n|\r|\n|\t|\u0003|\u0015|\u0017|\u007f|\x08|\u001b|[\s\S]/gu;

function parseKeySegment(seg: string): ParsedInputEvent[] {
  if (!seg) return [];
  const events: ParsedInputEvent[] = [];
  const tokens = seg.match(KEY_TOKEN_REGEX) || [];

  for (const tok of tokens) {
    if (tok.startsWith("\x1b[M") && tok.length >= 6) {
      const cb = tok.charCodeAt(3) - 32;
      const cx = tok.charCodeAt(4) - 32;
      const cy = tok.charCodeAt(5) - 32;
      if (cb === 64) events.push({ type: "mouse-wheel", direction: "up" });
      else if (cb === 65) events.push({ type: "mouse-wheel", direction: "down" });
      else if ((cb & 3) !== 3 && (cb & 32) === 0) {
        events.push({
          type: "mouse-click",
          row: cy,
          col: cx,
          button: (cb & 3) === 2 ? "right" : "left"
        });
      }
      continue;
    }

    if (tok === "\u0003") {
      events.push({ type: "key", name: "ctrl-c", raw: tok });
    } else if (tok === "\u0015" || tok === "\u0017") {
      events.push({ type: "key", name: "clear-line", raw: tok });
    } else if (tok === "\r" || tok === "\n" || tok === "\r\n") {
      events.push({ type: "key", name: "enter", raw: tok });
    } else if (tok === "\t") {
      events.push({ type: "key", name: "tab", raw: tok });
    } else if (tok === "\x1b[Z") {
      events.push({ type: "key", name: "shift-tab", raw: tok });
    } else if (tok === "\u001b") {
      events.push({ type: "key", name: "escape", raw: tok });
    } else if (tok === "\u007f" || tok === "\b") {
      events.push({ type: "key", name: "backspace", raw: tok });
    } else if (tok === "\x1b[3~") {
      events.push({ type: "key", name: "delete", raw: tok });
    } else if (tok === "\x1b[A" || tok === "\x1bOA") {
      events.push({ type: "key", name: "up", raw: tok });
    } else if (tok === "\x1b[B" || tok === "\x1bOB") {
      events.push({ type: "key", name: "down", raw: tok });
    } else if (tok === "\x1b[C" || tok === "\x1bOC") {
      events.push({ type: "key", name: "right", raw: tok });
    } else if (tok === "\x1b[D" || tok === "\x1bOD") {
      events.push({ type: "key", name: "left", raw: tok });
    } else if (tok === "\x1b[5~") {
      events.push({ type: "key", name: "pageup", raw: tok });
    } else if (tok === "\x1b[6~") {
      events.push({ type: "key", name: "pagedown", raw: tok });
    } else if (tok === "\x1b[H" || tok === "\x1bOH" || tok === "\x1b[1~") {
      events.push({ type: "key", name: "home", raw: tok });
    } else if (tok === "\x1b[F" || tok === "\x1bOF" || tok === "\x1b[4~") {
      events.push({ type: "key", name: "end", raw: tok });
    } else if (tok === "\x1bOP" || tok === "\x1b[11~" || tok === "\x1b[[A") {
      events.push({ type: "key", name: "f1", raw: tok });
    } else if (tok === "\x1bOQ" || tok === "\x1b[12~" || tok === "\x1b[[B") {
      events.push({ type: "key", name: "f2", raw: tok });
    } else if (tok === "\x1bOR" || tok === "\x1b[13~" || tok === "\x1b[[C") {
      events.push({ type: "key", name: "f3", raw: tok });
    } else if (tok === "\x1bOS" || tok === "\x1b[14~" || tok === "\x1b[[D") {
      events.push({ type: "key", name: "f4", raw: tok });
    } else if (tok === "\x1b[15~" || tok === "\x1b[[E") {
      events.push({ type: "key", name: "f5", raw: tok });
    } else if (tok === " ") {
      events.push({ type: "key", name: "space", raw: tok, char: " " });
    } else if (!tok.startsWith("\x1b") && tok >= " ") {
      events.push({ type: "key", name: "char", raw: tok, char: tok });
    }
  }

  return events;
}
