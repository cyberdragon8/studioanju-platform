import { formatFieldValue, visibleTo, type FieldDef } from "./custom-fields";
import { asScheduleType, categoryLabel, scheduleTypeLabels, type ScheduleType } from "./schedule-types";
import { itemStatus, lineFigures, roomLines, spentAgainstBudget, statusLabels, sumLines, type ScheduleView } from "./view-model";

// Shapes a schedule for a spreadsheet: one sheet for each room and a summary sheet. Pure, so it can be tested.
// Money is in dollars as numbers here, since a spreadsheet wants to add it up. Cost and margin only appear when the
// view was built for someone who may see costs, and only when asked for.

export type Cell = string | number | null;
export type SheetColumn = { header: string; width: number; money?: boolean };
export type Sheet = { name: string; title: string; columns: SheetColumn[]; rows: Cell[][]; totals: Cell[] | null };

const dollars = (cents: number | null) => (cents == null ? null : cents / 100);

/** A sheet name Excel accepts: none of \ / ? * [ ] :, at most 31 characters, and not one already used. */
export function sheetName(name: string, used: Set<string>): string {
  const clean = name.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").replace(/^'+|'+$/g, "").trim() || "Sheet";
  let candidate = clean.slice(0, 31);
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    const suffix = ` ${n}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

const leadText = (days: number | null) => (days == null ? null : days % 7 === 0 && days >= 14 ? `${days / 7} weeks` : days === 1 ? "1 day" : `${days} days`);

export function buildWorkbook(view: ScheduleView, options: { costs: boolean; fields: FieldDef[]; scheduleType: ScheduleType | "all" }): Sheet[] {
  const { costs } = options;
  const used = new Set<string>(["summary"]);
  const wanted = (type: string) => options.scheduleType === "all" || asScheduleType(type) === options.scheduleType;
  const shown = options.fields.filter((f) => visibleTo(f, "studio"));

  const roomSheets = view.rooms.flatMap((room): Sheet[] => {
    const lines = roomLines(view, room).filter((l) => wanted(l.item.scheduleType));
    if (!lines.length) return [];
    // Only specification columns that hold something in this room are included.
    const extra = shown.filter((f) => lines.some((l) => l.item.custom[f.key] != null && l.item.custom[f.key] !== ""));
    const columns: SheetColumn[] = [
      { header: "Code", width: 10 },
      { header: "Item", width: 26 },
      { header: "Product", width: 34 },
      { header: "Supplier", width: 22 },
      { header: "Supplier Code", width: 16 },
      { header: "Qty", width: 7 },
      { header: "Client Each", width: 14, money: true },
      { header: "Client Total", width: 14, money: true },
      ...(costs ? [{ header: "Cost Each", width: 14, money: true }, { header: "Cost Total", width: 14, money: true }, { header: "Margin Before GST", width: 18, money: true }] : []),
      { header: "Status", width: 13 },
      { header: "Lead Time", width: 12 },
      { header: "Schedule", width: 12 },
      { header: "Category", width: 16 },
      { header: "Revision", width: 10 },
      ...extra.map((f) => ({ header: f.unit ? `${f.label} (${f.unit})` : f.label, width: 18 })),
      { header: "Note", width: 40 },
    ];
    const rows = lines.map((line): Cell[] => {
      const f = lineFigures(line.item, line.quantity);
      const chosen = f.chosen;
      return [
        line.item.docCode,
        line.home ? line.item.name : `${line.item.name} (also used here)`,
        chosen?.title ?? null,
        chosen?.supplierName ?? null,
        chosen?.sku ?? null,
        line.quantity,
        dollars(f.eachCents),
        dollars(f.totalCents),
        ...(costs ? [dollars(f.costEachCents), dollars(f.costCents), dollars(f.marginCents)] : []),
        statusLabels[itemStatus(line.item)],
        leadText(chosen?.leadTimeDays ?? null),
        scheduleTypeLabels[asScheduleType(line.item.scheduleType)],
        categoryLabel(line.item.category),
        line.item.revision,
        ...extra.map((field) => {
          const value = line.item.custom[field.key];
          return field.kind === "number" && typeof value === "number" ? value : formatFieldValue({ ...field, unit: undefined }, value) || null;
        }),
        line.item.notes || null,
      ];
    });
    const sums = sumLines(lines);
    const totals: Cell[] = columns.map((c) => (c.header === "Item" ? "Total" : c.header === "Qty" ? sums.units : c.header === "Client Total" ? dollars(sums.sellCents) : c.header === "Cost Total" ? dollars(sums.costCents) : c.header === "Margin Before GST" ? dollars(sums.marginCents) : null));
    return [{ name: sheetName(room.name, used), title: room.name, columns, rows, totals }];
  });

  const basis = view.gstInclusive ? "Including GST" : "Before GST";
  const summaryColumns: SheetColumn[] = [
    { header: "Room", width: 26 },
    { header: "Items", width: 9 },
    { header: "Chosen", width: 9 },
    { header: `Selected ${basis}`, width: 20, money: true },
    { header: `Budget ${basis}`, width: 20, money: true },
    { header: "Budget Left", width: 14, money: true },
    { header: "Client Total Including GST", width: 24, money: true },
    ...(costs ? [{ header: "Trade Cost Including GST", width: 24, money: true }, { header: "Margin Before GST", width: 18, money: true }] : []),
  ];
  let all = sumLines([]);
  const summaryRows = view.rooms.map((room): Cell[] => {
    const lines = roomLines(view, room).filter((l) => wanted(l.item.scheduleType));
    const sums = sumLines(lines);
    all = { items: all.items + sums.items, chosen: all.chosen + sums.chosen, units: all.units + sums.units, sellCents: all.sellCents + sums.sellCents, sellExGstCents: all.sellExGstCents + sums.sellExGstCents, costCents: all.costCents + sums.costCents, marginCents: all.marginCents + sums.marginCents, unpriced: all.unpriced + sums.unpriced };
    const spent = spentAgainstBudget(sums, view.gstInclusive);
    return [room.name, sums.items, sums.chosen, dollars(spent), dollars(room.budgetCents), room.budgetCents == null ? null : dollars(room.budgetCents - spent), dollars(sums.sellCents), ...(costs ? [dollars(sums.costCents), dollars(sums.marginCents)] : [])];
  });
  const spentAll = spentAgainstBudget(all, view.gstInclusive);
  const summary: Sheet = {
    name: "Summary",
    title: options.scheduleType === "all" ? "Summary" : `${scheduleTypeLabels[options.scheduleType]} Summary`,
    columns: summaryColumns,
    rows: summaryRows,
    totals: ["Project", all.items, all.chosen, dollars(spentAll), dollars(view.budgetCents), view.budgetCents == null ? null : dollars(view.budgetCents - spentAll), dollars(all.sellCents), ...(costs ? [dollars(all.costCents), dollars(all.marginCents)] : [])],
  };
  return [summary, ...roomSheets];
}
