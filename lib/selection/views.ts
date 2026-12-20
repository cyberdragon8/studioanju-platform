import { z } from "zod";
import { defaultListFields, financialColumns, MAX_LIST_FIELDS, resolveColumns, scheduleColumns, type ColumnDef } from "./columns";
import type { FieldDef } from "./custom-fields";
import { asScheduleType, categoryLabel, scheduleTypes, type ScheduleType } from "./schedule-types";
import { scheduleOrderBy } from "@/lib/planning/rules";
import { chosenOption, itemLines, itemStatus, roomLines, statusLabels, type ItemStatus, type Line, type RoomView, type SchedulePlanning, type ScheduleView } from "./view-model";

// Ways of looking at a schedule: the layout, which columns, how it is grouped and what is filtered out.
// Pure functions, shared by the page and by saved views.

export const layouts = ["schedule", "cards", "list", "financial"] as const;
export type Layout = (typeof layouts)[number];
export const layoutLabels: Record<Layout, string> = { schedule: "Schedule", cards: "Cards", list: "List", financial: "Financial" };

export const groupKeys = ["room", "supplier", "category", "status", "revision"] as const;
export type GroupKey = (typeof groupKeys)[number];
export const groupLabels: Record<GroupKey, string> = { room: "Room", supplier: "Supplier", category: "Category", status: "Status", revision: "Revision" };

export type Filters = { rooms: string[]; suppliers: string[]; categories: string[]; statuses: string[]; revisions: string[] };
export const noFilters = (): Filters => ({ rooms: [], suppliers: [], categories: [], statuses: [], revisions: [] });

export type ViewConfig = {
  layout: Layout;
  // Which schedule is shown: every one, or furniture, finishes, lighting or joinery alone.
  scheduleType: ScheduleType | "all";
  // Column keys in the order shown, for the Schedule and Financial layouts.
  columns: string[];
  // Up to six extra fields shown beside each item in the List layout.
  listFields: string[];
  groupBy: GroupKey;
  filters: Filters;
};

const keys = z.array(z.string().max(80)).max(40);
export const viewConfigSchema = z.object({
  layout: z.enum(layouts),
  scheduleType: z.enum(["all", ...scheduleTypes]),
  columns: keys,
  listFields: keys,
  groupBy: z.enum(groupKeys),
  filters: z.object({ rooms: keys, suppliers: keys, categories: keys, statuses: keys, revisions: keys }),
});

export const savedViewSchema = z.object({
  name: z.string().trim().min(2, "Name the view, like Lighting for the Electrician").max(60, "Keep the name under 60 characters"),
  scope: z.enum(["personal", "team"], "Choose who the view is for"),
  isDefault: z.boolean(),
});
export type SavedViewInput = z.infer<typeof savedViewSchema>;

/** The columns a layout starts with for a schedule. */
export function presetColumns(layout: Layout, scheduleType: ScheduleType | "all"): string[] {
  return layout === "financial" ? financialColumns : scheduleColumns[scheduleType];
}

/** A layout as it comes, before anyone changes it. */
export function presetConfig(layout: Layout = "schedule", scheduleType: ScheduleType | "all" = "all"): ViewConfig {
  return { layout, scheduleType, columns: presetColumns(layout, scheduleType), listFields: defaultListFields, groupBy: "room", filters: noFilters() };
}

/**
 * Reads a saved configuration back, forgiving anything that no longer makes sense: a bad shape falls back to the
 * standard Schedule view, and list fields are capped at six.
 */
export function readConfig(raw: unknown): ViewConfig {
  const parsed = viewConfigSchema.safeParse(raw);
  if (!parsed.success) return presetConfig();
  const config = parsed.data;
  return { ...config, scheduleType: config.scheduleType === "all" ? "all" : asScheduleType(config.scheduleType), columns: config.columns.length ? [...new Set(config.columns)] : presetColumns(config.layout, config.scheduleType), listFields: [...new Set(config.listFields)].slice(0, MAX_LIST_FIELDS) };
}

/** Switches layout. Schedule and Financial each bring their own columns. The rest of the view is kept. */
export function withLayout(config: ViewConfig, layout: Layout): ViewConfig {
  if (layout === config.layout) return config;
  const columns = layout === "financial" || config.layout === "financial" ? presetColumns(layout, config.scheduleType) : config.columns;
  return { ...config, layout, columns };
}

/** Switches schedule, bringing that schedule's own columns unless the layout is Financial. */
export function withScheduleType(config: ViewConfig, scheduleType: ScheduleType | "all"): ViewConfig {
  return { ...config, scheduleType, columns: config.layout === "financial" ? config.columns : presetColumns("schedule", scheduleType) };
}

/** Shows or hides a column. A column that is switched on goes to the end, and the Item column can never be hidden. */
export function toggleColumn(columns: string[], key: string): string[] {
  if (key === "item") return columns;
  return columns.includes(key) ? columns.filter((c) => c !== key) : [...columns, key];
}

/** Moves a column one place earlier (-1) or later (1). Does nothing at either end. */
export function moveColumn(columns: string[], key: string, direction: -1 | 1): string[] {
  const from = columns.indexOf(key);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= columns.length) return columns;
  const next = [...columns];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Ticks or unticks a List field. A seventh field is refused. */
export function toggleListField(fields: string[], key: string): string[] {
  if (fields.includes(key)) return fields.filter((f) => f !== key);
  return fields.length >= MAX_LIST_FIELDS ? fields : [...fields, key];
}

/** The columns a view shows, for someone who may or may not see costs. */
export function viewColumns(config: ViewConfig, input: { canSeeCosts: boolean; fields: FieldDef[] }): ColumnDef[] {
  if (config.layout === "list") return resolveColumns(["code", "item", ...config.listFields.slice(0, MAX_LIST_FIELDS), "qty", "price", "status"], input);
  const columns = resolveColumns(config.columns, input);
  return columns.some((c) => c.key === "item") ? columns : resolveColumns(["item", ...config.columns], input);
}

// ----- Grouping and filtering -----

const NONE = "";
export const supplierOf = (line: Pick<Line, "item">) => chosenOption(line.item)?.supplierName ?? NONE;

/** The value a line is grouped or filtered by. Empty when it has none, such as no supplier until something is chosen. */
export function lineValue(line: Line, key: GroupKey): string {
  switch (key) {
    case "room":
      return line.room.id;
    case "supplier":
      return supplierOf(line);
    case "category":
      return line.item.category ?? NONE;
    case "status":
      return itemStatus(line.item);
    case "revision":
      return line.item.revision ?? NONE;
  }
}

const emptyLabels: Record<GroupKey, string> = { room: "No Room", supplier: "No Supplier Yet", category: "No Category", status: "Not Chosen", revision: "No Revision" };

export function valueLabel(key: GroupKey, value: string, rooms: RoomView[] = []): string {
  if (value === NONE) return emptyLabels[key];
  if (key === "room") return rooms.find((r) => r.id === value)?.name ?? emptyLabels.room;
  if (key === "category") return categoryLabel(value) ?? value;
  if (key === "status") return statusLabels[value as ItemStatus] ?? value;
  if (key === "revision") return `Revision ${value}`;
  return value;
}

export const filterCount = (filters: Filters) => filters.rooms.length + filters.suppliers.length + filters.categories.length + filters.statuses.length + filters.revisions.length;

const filterKeys: [keyof Filters, GroupKey][] = [
  ["rooms", "room"],
  ["suppliers", "supplier"],
  ["categories", "category"],
  ["statuses", "status"],
  ["revisions", "revision"],
];

/** Whether a line passes the filters and belongs to the schedule being shown. A filter with nothing ticked lets everything through. */
export function lineMatches(line: Line, config: Pick<ViewConfig, "filters" | "scheduleType">): boolean {
  if (config.scheduleType !== "all" && asScheduleType(line.item.scheduleType) !== config.scheduleType) return false;
  return filterKeys.every(([name, key]) => config.filters[name].length === 0 || config.filters[name].includes(lineValue(line, key)));
}

/** The values that can be ticked in each filter, from what is on the schedule now, with their labels in order. */
export function filterChoices(view: ScheduleView): Record<keyof Filters, { value: string; label: string }[]> {
  const lines = itemLines(view);
  const choices = (key: GroupKey) => {
    const values = [...new Set(lines.map((l) => lineValue(l, key)))];
    return values.map((value) => ({ value, label: valueLabel(key, value, view.rooms) })).sort((a, b) => Number(a.value === NONE) - Number(b.value === NONE) || a.label.localeCompare(b.label));
  };
  return {
    rooms: view.rooms.map((r) => ({ value: r.id, label: r.name })),
    suppliers: choices("supplier"),
    categories: choices("category"),
    statuses: (Object.keys(statusLabels) as ItemStatus[]).map((s) => ({ value: s, label: statusLabels[s] })),
    revisions: choices("revision"),
  };
}

export type Group = {
  key: string;
  label: string;
  // Set when the schedule is grouped by room, so the room's budget and actions can be shown.
  room: RoomView | null;
  lines: Line[];
};

/**
 * The schedule as groups of lines. By room, an item used in several rooms has a line in each with that room's
 * quantity. Grouped any other way each item appears once with its total, so nothing is counted twice either way.
 * Rooms with nothing in them are kept while nothing is filtered, so items can be added to them.
 */
export function groupLines(view: ScheduleView, config: Pick<ViewConfig, "groupBy" | "filters" | "scheduleType">): Group[] {
  const narrowed = filterCount(config.filters) > 0;
  if (config.groupBy === "room") {
    return view.rooms
      .filter((room) => config.filters.rooms.length === 0 || config.filters.rooms.includes(room.id))
      .map((room): Group => ({ key: room.id, label: room.name, room, lines: roomLines(view, room).filter((line) => lineMatches(line, config)) }))
      .filter((group) => group.lines.length > 0 || !narrowed);
  }
  const groups = new Map<string, Group>();
  for (const line of itemLines(view)) {
    if (!lineMatches(line, config)) continue;
    const value = lineValue(line, config.groupBy);
    const group = groups.get(value) ?? { key: `${config.groupBy}-${value || "none"}`, label: valueLabel(config.groupBy, value, view.rooms), room: null, lines: [] };
    group.lines.push(line);
    groups.set(value, group);
  }
  const order = config.groupBy === "status" ? (Object.keys(statusLabels) as string[]) : null;
  return [...groups.entries()]
    .sort(([a, ga], [b, gb]) => (order ? order.indexOf(a) - order.indexOf(b) : Number(a === NONE) - Number(b === NONE) || ga.label.localeCompare(gb.label)))
    .map(([, group]) => group);
}

// ----- Quick filters -----

// The row of quick filters above the schedule. Not saved with a view, like the search box.
export const quickFilters = ["all", "not_chosen", "chosen", "at_risk"] as const;
export type QuickFilter = (typeof quickFilters)[number];
export const quickFilterLabels: Record<QuickFilter, string> = { all: "All", not_chosen: "Not Chosen", chosen: "Chosen", at_risk: "At Risk" };

/**
 * What needs a second look on a line: the chosen product is discontinued or out of stock, will not fit, would
 * arrive after the target date, or its order by day has passed or is within a week. Empty when all is well.
 */
export function lineRisks(line: Pick<Line, "item">, planning?: SchedulePlanning | null): string[] {
  const chosen = chosenOption(line.item);
  if (!chosen) return [];
  const risks: string[] = [];
  if (chosen.warning) risks.push(chosen.warning);
  if (chosen.fit) risks.push(chosen.fit.text);
  if (chosen.late) risks.push("Arrives after the target date");
  const orderBy = scheduleOrderBy({ chosen: true, ordered: line.item.ordered, leadTimeDays: chosen.leadTimeDays, shiftDays: line.item.orderByShift, planning });
  if (orderBy.state === "passed") risks.push("Order by day has passed");
  else if (orderBy.state === "soon") risks.push("Order within a week");
  return risks;
}

/** Whether a line passes the quick filter. */
export function quickMatch(line: Pick<Line, "item">, quick: QuickFilter, planning?: SchedulePlanning | null): boolean {
  if (quick === "all") return true;
  if (quick === "not_chosen") return itemStatus(line.item) === "not_chosen";
  if (quick === "chosen") return itemStatus(line.item) !== "not_chosen";
  return lineRisks(line, planning).length > 0;
}

// ----- Saved views -----

export type SavedView = { id: string; name: string; scope: "personal" | "team"; isDefault: boolean; mine: boolean; config: ViewConfig };

/** The view a person lands on: their own default, then the team's default, then the standard Schedule. */
export function initialView(views: SavedView[]): SavedView | null {
  return views.find((v) => v.scope === "personal" && v.mine && v.isDefault) ?? views.find((v) => v.scope === "team" && v.isDefault) ?? null;
}

/** Whether two configurations show the same thing, so a view can say when it has unsaved changes. */
export const sameConfig = (a: ViewConfig, b: ViewConfig) => JSON.stringify(a) === JSON.stringify(b);
