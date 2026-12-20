// Counting the studio's own signals for a Trend Brief: which styles, materials and colour families turn up most in
// new catalogue arrivals, in what designers chose and saved, and in synced Pinterest pins. Pure, so it is tested.

import type { BriefSignals, SignalCount, SignalGroup, ThemeAttributes } from "@/lib/db/schema/trends";

export type SignalRow = { styles: string[]; materials: string[]; colours: string[] };

export const emptyGroup = (): SignalGroup => ({ total: 0, styles: [], materials: [], colours: [] });

const tidy = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);

function tally(rows: SignalRow[], pick: (r: SignalRow) => string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) for (const v of new Set(pick(r).map(tidy).filter((x) => x.length >= 3 && x !== "multi"))) out.set(v, (out.get(v) ?? 0) + 1);
  return out;
}

/**
 * The top names in each group, with how many rows have each. When earlier rows are given, change is a name's share
 * now over its share then (1.5 means half as common again), or null when it was not there before.
 */
export function countSignals(rows: SignalRow[], earlier: SignalRow[] = [], top = 8): SignalGroup {
  const group = (pick: (r: SignalRow) => string[]): SignalCount[] => {
    const now = tally(rows, pick);
    const then = tally(earlier, pick);
    return [...now.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, top)
      .map(([name, n]) => {
        const before = then.get(name) ?? 0;
        const change = earlier.length && rows.length ? (before ? Math.round((n / rows.length / (before / earlier.length)) * 10) / 10 : null) : undefined;
        return change === undefined ? { name, n } : { name, n, change };
      });
  };
  return { total: rows.length, styles: group((r) => r.styles), materials: group((r) => r.materials), colours: group((r) => r.colours) };
}

/** How many of a group's rows share a theme's styles, materials or colour families (the best of the three). */
export function groupAgreement(group: SignalGroup, a: ThemeAttributes): number {
  const hits = (list: SignalCount[], wanted: string[]) => {
    const w = wanted.map(tidy);
    return list.filter((c) => w.some((x) => x && (c.name === x || c.name.includes(x) || x.includes(c.name)))).reduce((n, c) => Math.max(n, c.n), 0);
  };
  return Math.max(hits(group.styles, a.styles), hits(group.materials, [...a.materials, ...a.words]), hits(group.colours, a.colourFamilies));
}

/** How far the studio's own signals agree with a theme: catalogue arrivals, studio choices and saves, and Pinterest. */
export function themeAgreement(signals: Pick<BriefSignals, "catalogue" | "chosen" | "inspiration" | "pinterest">, a: ThemeAttributes) {
  return { catalogue: groupAgreement(signals.catalogue, a), studio: groupAgreement(signals.chosen, a) + groupAgreement(signals.inspiration, a), pinterest: groupAgreement(signals.pinterest, a) };
}

/** A group in a few words for the brief's prompt and page, such as "oak (14, up 1.6 times), boucle (9)". */
export const describeCounts = (list: SignalCount[]) => list.map((c) => `${c.name} (${c.n}${c.change ? (c.change >= 1.2 ? `, up ${c.change} times` : c.change <= 0.8 ? ", down" : "") : c.change === null ? ", new" : ""})`).join(", ");
