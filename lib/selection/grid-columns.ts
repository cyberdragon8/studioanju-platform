import { formatMoney, formatPercent } from "@/lib/pricing/money";
import type { ColumnDef } from "./columns";

// How the schedule's columns sit on screen. The schedule is a fluid grid, never a table wider than the page: the
// Item column takes what is left, and when the columns would not fit, the least needed ones move under the item's
// name instead. Pure, so it is tested on its own. The column widths in columns.ts stay as they are for the exports.

/** Space between columns, the padding at each end of a row, the Item column's least width and the actions, in rem. */
export const GRID_GAP = 0.75;
export const GRID_PAD = 1;
export const GRID_ITEM_MIN = 9;
export const GRID_ACTIONS = 7.5;

// Tighter than the export widths: figures are short and the headings are small.
const compact: Record<string, number> = {
  image: 2.5,
  code: 3.5,
  room: 7,
  supplier: 7,
  brand: 6,
  sku: 5.5,
  category: 6,
  type: 5.5,
  revision: 4.5,
  lead: 4.75,
  orderBy: 5.75,
  notes: 9,
  options: 3.5,
  qty: 4.5,
  each: 5.25,
  price: 5.5,
  costEach: 5.25,
  cost: 5,
  margin: 5,
  marginRate: 4.5,
  budgetShare: 5,
  status: 6,
};

/** A column's width on screen, in rem. The Item column has none: it takes what is left. */
export const gridWidth = (column: ColumnDef): number | null => (column.key === "item" ? null : (compact[column.key] ?? Math.min(column.width ?? 6, 6)));

// The order columns are kept in when space runs short: the item and its picture, then what it costs the client and
// where it is up to. Columns not listed here, such as specification fields, move under the name first.
const keepOrder = ["item", "image", "price", "status", "qty", "margin", "cost", "orderBy", "options", "code"];

/** The room a set of columns needs, in rem, with the actions and padding. */
export function gridNeed(columns: ColumnDef[]): number {
  const widths = columns.reduce((sum, c) => sum + (gridWidth(c) ?? GRID_ITEM_MIN), 0);
  return GRID_PAD * 2 + widths + GRID_ACTIONS + GRID_GAP * columns.length;
}

/**
 * Splits the columns into those shown across the row and those tucked under the item's name, for a schedule this
 * many rem wide. Before the width is known every column is shown, squeezed to fit.
 */
export function fitColumns(columns: ColumnDef[], available: number | null): { shown: ColumnDef[]; tucked: ColumnDef[] } {
  if (available == null) return { shown: columns, tucked: [] };
  const rank = (c: ColumnDef) => {
    const at = keepOrder.indexOf(c.key);
    // Unlisted columns go first, the right-most of them before the others.
    return at >= 0 ? at : keepOrder.length + (columns.length - columns.indexOf(c));
  };
  const dropOrder = [...columns].filter((c) => c.key !== "item").sort((a, b) => rank(b) - rank(a));
  const dropped = new Set<string>();
  let shown = columns;
  for (const column of dropOrder) {
    if (gridNeed(shown) <= available) break;
    dropped.add(column.key);
    shown = columns.filter((c) => !dropped.has(c.key));
  }
  return { shown, tucked: columns.filter((c) => dropped.has(c.key)) };
}

/** The grid-template-columns for a row: each column's width, the Item column as the flexible one, then the actions. */
export function gridTemplate(columns: ColumnDef[], measured: boolean): string {
  const tracks = columns.map((c) => {
    const width = gridWidth(c);
    if (width == null) return `minmax(${measured ? GRID_ITEM_MIN : 0}rem, 1fr)`;
    // Until the width is known, columns may squeeze rather than push the row wider than the page.
    return measured ? `${width}rem` : `minmax(0, ${width}rem)`;
  });
  return [...tracks, measured ? `${GRID_ACTIONS}rem` : `minmax(0, ${GRID_ACTIONS}rem)`].join(" ");
}

// ----- Figures in a cell -----

/** Money in a cell, or an empty string when there is none, so the cell shows its quiet mark instead of a dash. */
export const moneyCell = (cents: number | null | undefined): string => (cents == null ? "" : formatMoney(cents));

/** A rate in a cell, or an empty string when there is none. */
export const percentCell = (bps: number | null | undefined): string => (bps == null ? "" : formatPercent(bps));

/** Whether a cell has nothing to show. A dash, a lone hyphen or blank space counts as nothing. */
export const isEmptyCell = (text: string | null | undefined): boolean => text == null || /^[\s–—-]*$/.test(text);

// ----- A room's spend against its budget -----

export type BudgetTone = "sage" | "ochre" | "clay";

/**
 * How much of a budget is used: the share for the bar (never past full), the whole percentage, and its colour.
 * Under 85 percent is sage, up to the budget is ochre, past it is clay. No budget gives no bar.
 */
export function budgetMeter(spentCents: number, budgetCents: number | null): { share: number | null; percent: number | null; tone: BudgetTone | null; over: boolean } {
  if (budgetCents == null) return { share: null, percent: null, tone: null, over: false };
  if (budgetCents <= 0) return spentCents > 0 ? { share: 100, percent: null, tone: "clay", over: true } : { share: 0, percent: 0, tone: "sage", over: false };
  const percent = Math.round((spentCents / budgetCents) * 100);
  const over = spentCents > budgetCents;
  return { share: Math.min(100, percent), percent, tone: over ? "clay" : percent >= 85 ? "ochre" : "sage", over };
}
