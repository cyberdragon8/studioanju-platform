import type { FieldDef } from "./custom-fields";
import type { ScheduleType } from "./schedule-types";

// The columns a schedule can show. Pure data, shared by the page, saved views, the PDF and the Excel export.
// A column for a specification field or one of the studio's own fields has the key "f:" followed by the field's key.

export type ColumnDef = {
  key: string;
  label: string;
  // Width in the table, in rem. The Item column has none and takes what is left.
  width: number | null;
  align?: "right" | "center";
  // Only for people who may see trade cost and margin.
  costOnly?: boolean;
  // The heading is read out but not shown, for a column whose content explains itself.
  hideLabel?: boolean;
  // Money columns add up in group totals.
  money?: boolean;
};

const defs: ColumnDef[] = [
  { key: "image", label: "Picture", width: 3.75, hideLabel: true },
  { key: "code", label: "Code", width: 4 },
  { key: "item", label: "Item", width: null },
  { key: "room", label: "Room", width: 7.5 },
  { key: "supplier", label: "Supplier", width: 7 },
  { key: "brand", label: "Brand", width: 6.5 },
  { key: "sku", label: "Supplier Code", width: 5.5 },
  { key: "category", label: "Category", width: 6.5 },
  { key: "type", label: "Schedule", width: 6 },
  { key: "revision", label: "Revision", width: 5 },
  { key: "lead", label: "Lead Time", width: 5 },
  { key: "orderBy", label: "Order By", width: 6.5 },
  { key: "notes", label: "Note", width: 10 },
  { key: "options", label: "Options", width: 3.75, align: "center" },
  { key: "qty", label: "Qty", width: 4, align: "center" },
  { key: "each", label: "Client Each", width: 6, align: "right" },
  { key: "price", label: "Client Price", width: 6, align: "right", money: true },
  { key: "costEach", label: "Cost Each", width: 5.5, align: "right", costOnly: true },
  { key: "cost", label: "Cost", width: 5.25, align: "right", costOnly: true, money: true },
  { key: "margin", label: "Margin", width: 5.25, align: "right", costOnly: true, money: true },
  { key: "marginRate", label: "Margin Rate", width: 5, align: "right", costOnly: true },
  { key: "budgetShare", label: "Of Room Budget", width: 5.5, align: "right" },
  { key: "status", label: "Status", width: 6.25 },
];

export const columnDefs: Record<string, ColumnDef> = Object.fromEntries(defs.map((d) => [d.key, d]));
export const builtInColumnKeys = defs.map((d) => d.key);

export const fieldColumnKey = (fieldKey: string) => `f:${fieldKey}`;
export const fieldKeyOfColumn = (columnKey: string) => (columnKey.startsWith("f:") ? columnKey.slice(2) : null);

const fieldWidths = { text: 6, choice: 5.5, number: 4.5, yes_no: 4.5, link: 5 } as const;

/** Every column that can be chosen, in a sensible order: the built in ones, then one for each extra field. */
export function availableColumns(input: { canSeeCosts: boolean; fields: FieldDef[] }): ColumnDef[] {
  const fieldColumns = input.fields.map((f): ColumnDef => ({ key: fieldColumnKey(f.key), label: f.label, width: fieldWidths[f.kind] }));
  return [...defs, ...fieldColumns].filter((c) => input.canSeeCosts || !c.costOnly);
}

/** Turns chosen column keys into columns, in the order chosen. Unknown keys and columns a person may not see are dropped. */
export function resolveColumns(keys: string[], input: { canSeeCosts: boolean; fields: FieldDef[] }): ColumnDef[] {
  const byKey = new Map(availableColumns(input).map((c) => [c.key, c]));
  const seen = new Set<string>();
  const out: ColumnDef[] = [];
  for (const key of keys) {
    const column = byKey.get(key);
    if (column && !seen.has(key)) out.push(column);
    seen.add(key);
  }
  return out;
}

const f = (key: string) => fieldColumnKey(key);

/** The columns each schedule starts with. */
export const scheduleColumns: Record<ScheduleType | "all", string[]> = {
  all: ["image", "item", "options", "qty", "price", "cost", "margin", "orderBy", "status"],
  ffe: ["image", "item", "options", "qty", "price", "cost", "margin", "orderBy", "status"],
  lighting: ["image", "item", f("spec.lighting.lamp_type"), f("spec.lighting.wattage"), f("spec.lighting.colour_temperature"), "qty", "price", "orderBy", "status"],
  finishes: ["image", "item", f("spec.finish.finish"), f("spec.finish.colour"), "supplier", "qty", "price", "orderBy", "status"],
  joinery: ["image", "item", f("spec.joinery.material"), f("spec.joinery.hardware"), "qty", "price", "cost", "margin", "orderBy", "status"],
};

/** The Financial view: money across the row, with each line's share of its room's budget. */
export const financialColumns = ["code", "item", "qty", "price", "cost", "margin", "marginRate", "budgetShare"];

/** The fields a List view can show beside each item. At most six are shown at once. */
export const MAX_LIST_FIELDS = 6;
export const defaultListFields = ["supplier", "lead"];
export const listFieldKeys = ["room", "supplier", "brand", "sku", "category", "type", "revision", "lead", "orderBy", "notes", "each", "costEach", "cost", "margin", "marginRate"];

// The Item column never squashes below this, and the last column holds the row's actions. Both in rem.
export const ITEM_MIN_WIDTH = 9.5;
export const ACTIONS_WIDTH = 9.25;

/** The width a table needs before its columns start to squash, in rem. */
export const tableMinWidth = (columns: ColumnDef[]) => columns.reduce((sum, c) => sum + (c.width ?? ITEM_MIN_WIDTH), 0) + ACTIONS_WIDTH;
