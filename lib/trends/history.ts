// The History tab's table: each theme down the side, each month across the top, and its momentum in each month it
// appeared. The same idea under a slightly different name is one row (sameTheme). Pure, so it is tested.

import type { TrendMomentum, TrendThemeKind } from "@/lib/db/schema/trends";
import { sameTheme } from "./rules";

export type HistoryBrief = { id: string; month: string; themes: { name: string; kind: TrendThemeKind; momentum: TrendMomentum; strength: number }[] };
export type HistoryRow = { name: string; kind: TrendThemeKind; cells: ({ momentum: TrendMomentum; strength: number } | null)[]; months: number };

/** One brief a month, newest first, at most `months`, then the rows, most months seen first. */
export function momentumTable(briefs: HistoryBrief[], months = 6): { months: string[]; rows: HistoryRow[] } {
  const perMonth: HistoryBrief[] = [];
  for (const b of briefs) if (!perMonth.some((p) => p.month === b.month)) perMonth.push(b);
  const shown = perMonth.slice(0, months);
  const rows: HistoryRow[] = [];
  shown.forEach((brief, col) => {
    for (const t of brief.themes) {
      let row = rows.find((r) => sameTheme({ name: r.name, kind: r.kind, strength: 0 }, { name: t.name, kind: t.kind, strength: 0 }));
      if (!row) {
        row = { name: t.name, kind: t.kind, cells: shown.map(() => null), months: 0 };
        rows.push(row);
      }
      if (!row.cells[col]) {
        row.cells[col] = { momentum: t.momentum, strength: t.strength };
        row.months += 1;
      }
    }
  });
  rows.sort((a, b) => b.months - a.months || (a.cells.findIndex(Boolean) - b.cells.findIndex(Boolean)) || a.name.localeCompare(b.name));
  return { months: shown.map((b) => b.month), rows };
}
