import { stripAnsi, theme } from "../ui/theme";

export interface InlineButtonSpan<T = unknown> {
  id: string;
  colStart: number; // 1-based inclusive
  colEnd: number;   // 1-based inclusive
  data: T;
}

export interface InlineRowResult<T = unknown> {
  line: string;
  spans: Array<InlineButtonSpan<T>>;
  visibleLength: number;
}

export function visibleWidth(text: string): number {
  return Array.from(stripAnsi(text)).length;
}

/**
 * Builds a single terminal row while tracking exact 1-based column ranges
 * for clickable segments from the rendered characters themselves.
 */
export class InlineRowBuilder<T = unknown> {
  private parts: string[] = [];
  private col = 1;
  private spans: Array<InlineButtonSpan<T>> = [];
  private readonly maxCols: number;

  constructor(maxCols: number) {
    this.maxCols = Math.max(1, maxCols);
  }

  public get currentCol(): number {
    return this.col;
  }

  public appendText(styled: string): boolean {
    const w = visibleWidth(styled);
    if (w === 0) {
      this.parts.push(styled);
      return true;
    }
    if (this.col + w - 1 > this.maxCols) {
      return false;
    }
    this.parts.push(styled);
    this.col += w;
    return true;
  }

  public appendButton(id: string, styled: string, data: T): boolean {
    const w = visibleWidth(styled);
    if (w <= 0) return false;
    const colStart = this.col;
    const colEnd = colStart + w - 1;
    if (colEnd > this.maxCols) {
      return false;
    }
    this.parts.push(styled);
    this.spans.push({ id, colStart, colEnd, data });
    this.col = colEnd + 1;
    return true;
  }

  public build(): InlineRowResult<T> {
    return {
      line: this.parts.join(""),
      spans: this.spans,
      visibleLength: this.col - 1
    };
  }
}

export interface TabBarItem<Id extends string = string> {
  id: Id;
  fullLabel: string;
  compactLabel: string;
  minimalLabel: string;
}

export interface TabBarLayout<Id extends string = string> {
  line: string;
  tabs: Array<{ id: Id; colStart: number; colEnd: number }>;
  quit: { colStart: number; colEnd: number } | null;
  tier: "full" | "compact" | "minimal";
}

/**
 * Computes the top tab bar line and exact 1-based click hitboxes so every
 * rendered button matches its clickable column range across all terminal widths.
 */
export function buildTabBarLayout<Id extends string>(
  items: Array<TabBarItem<Id>>,
  activeId: Id,
  quitLabels: { full: string; compact: string; minimal: string },
  maxCols: number
): TabBarLayout<Id> {
  const tiers: Array<{
    name: "full" | "compact" | "minimal";
    pickTab: (item: TabBarItem<Id>) => string;
    quitLabel: string;
  }> = [
    { name: "full", pickTab: (i) => i.fullLabel, quitLabel: quitLabels.full },
    { name: "compact", pickTab: (i) => i.compactLabel, quitLabel: quitLabels.compact },
    { name: "minimal", pickTab: (i) => i.minimalLabel, quitLabel: quitLabels.minimal }
  ];

  const renderTier = (
    tier: (typeof tiers)[number],
    enforceFit: boolean
  ): TabBarLayout<Id> | null => {
    const builder = new InlineRowBuilder<Id | "__quit__">(maxCols);
    builder.appendText(" ");

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const label = tier.pickTab(item);
      const styled = item.id === activeId ? theme.activeTab(label) : theme.inactiveTab(label);
      if (!builder.appendButton(`tab-${item.id}`, styled, item.id)) {
        if (enforceFit) return null;
        break;
      }
      if (i < items.length - 1 || tier.quitLabel) {
        builder.appendText(" ");
      }
    }

    const quitStyled = theme.danger(tier.quitLabel);
    const quitFit = builder.appendButton("tab-quit", quitStyled, "__quit__");
    if (!quitFit && enforceFit) {
      return null;
    }

    const built = builder.build();
    const tabs: Array<{ id: Id; colStart: number; colEnd: number }> = [];
    let quit: { colStart: number; colEnd: number } | null = null;

    for (const sp of built.spans) {
      if (sp.data === "__quit__") {
        quit = { colStart: sp.colStart, colEnd: sp.colEnd };
      } else {
        tabs.push({ id: sp.data as Id, colStart: sp.colStart, colEnd: sp.colEnd });
      }
    }

    return {
      line: built.line,
      tabs,
      quit,
      tier: tier.name
    };
  };

  for (const tier of tiers) {
    const fitted = renderTier(tier, true);
    if (fitted) return fitted;
  }

  // Extremely narrow terminal fallback: still exact for every button that fits
  return renderTier(tiers[tiers.length - 1], false)!;
}
