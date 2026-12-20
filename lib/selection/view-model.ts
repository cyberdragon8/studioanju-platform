import { splitGst } from "@/lib/pricing/money";
import type { FitNote } from "@/lib/sourcing/fit-notes";
import type { FieldValues } from "./custom-fields";
import { fitPlacements, homeQuantity, quantitiesByRoom, type Placement } from "./locations";

// What the Selections page works from in the browser: plain data, so a change can be shown the moment it is made
// and the totals worked out again without waiting for the server. Pure functions, integer cents.
// Trade cost and margin are left out (null) for people who may not see costs.

export type ItemStatus = "not_chosen" | "chosen" | "locked" | "approved" | "ordered";
export const statusLabels: Record<ItemStatus, string> = { not_chosen: "Not Chosen", chosen: "Chosen", locked: "Locked", approved: "Approved", ordered: "Ordered" };

export type OptionView = {
  id: string;
  productId: string;
  variantId: string;
  title: string;
  brand: string | null;
  category: string | null;
  supplierName: string;
  // Used to open the supplier's stock check on the Orders page, for a Price on Application product.
  supplierId?: string;
  sku: string | null;
  leadTimeDays: number | null;
  imageUrl: string | null;
  // For one, including GST. Cost and margin are null for people who may not see costs.
  sellCents: number | null;
  costCents: number | null;
  marginCents: number | null;
  // Whether it has both a price and a cost, so it counts towards totals. Worked out on the server.
  priced: boolean;
  fitScore: number;
  reason: string | null;
  selected: boolean;
  locked: boolean;
  warning: string | null;
  // Set when, ordered today, it would arrive after the project's target date. Says when it would arrive.
  late: string | null;
  // Set when the product is tight, will not fit through an opening on the way in, or has no size to check.
  fit: FitNote | null;
};

export type ItemView = {
  id: string;
  roomId: string;
  name: string;
  quantity: number;
  searchTerms: string;
  notes: string;
  // The exact client price typed on the item, as form text. Empty when the project's pricing applies.
  clientPrice: string;
  // The client approved what is selected. Swapping or removing it asks whether to raise a variation first.
  approved: boolean;
  // A purchase order holding this item has gone to the supplier.
  ordered: boolean;
  options: OptionView[];
  // "ffe", "finishes", "lighting" or "joinery".
  scheduleType: string;
  category: string | null;
  docCode: string | null;
  revision: string | null;
  // Values of specification fields and the studio's own fields, keyed by field key.
  custom: FieldValues;
  // How many of the quantity sit in rooms other than the item's own. The quantity is the total across every room.
  placements: Placement[];
  components: ComponentView[];
  // Form text. Empty when there is no making cost, and for people who may not see costs.
  makingCost: string;
  // What parts and making add to the cost of one finished item. Null for people who may not see costs.
  buildUpCents: number | null;
  // Days a late client approval has moved the order by date later.
  orderByShift?: number;
};

export type ComponentView = { id: string; name: string; kind: string; variantId: string | null; productName: string | null; supplierName: string | null; quantityMilli: number; unit: string; unitCostCents: number | null; typedCost: string };

export type RoomView = { id: string; name: string; budgetCents: number | null; items: ItemView[] };
// What the Order By column counts back from: the project's installation day and the studio's default lead time.
export type SchedulePlanning = { installDate: string | null; defaultLeadDays: number; today: string };
export type ScheduleView = { projectId: string; budgetCents: number | null; gstInclusive: boolean; targetMarginBps: number; rooms: RoomView[]; planning?: SchedulePlanning };

// unpriced counts chosen items left out of the money because their supplier price is Price on Application.
export type Sums = { items: number; chosen: number; units: number; sellCents: number; sellExGstCents: number; costCents: number; marginCents: number; unpriced: number };
export const emptySums = (): Sums => ({ items: 0, chosen: 0, units: 0, sellCents: 0, sellExGstCents: 0, costCents: 0, marginCents: 0, unpriced: 0 });

export const chosenOption = (item: ItemView): OptionView | null => item.options.find((o) => o.selected) ?? null;

// Where an item is up to. Ordered beats approved, approved beats locked, locked beats chosen.
export function itemStatus(item: ItemView): ItemStatus {
  const chosen = chosenOption(item);
  if (!chosen) return "not_chosen";
  if (item.ordered) return "ordered";
  if (item.approved) return "approved";
  return chosen.locked ? "locked" : "chosen";
}

// One row of a schedule: an item, in a room, with how many of it are there. An item used in several rooms has a
// line in each, and the lines' quantities add up to the item's quantity, so nothing is counted twice.
export type Line = { key: string; item: ItemView; room: RoomView; quantity: number; home: boolean };

/** The lines of one room: its own items, then items that belong to another room but are also used here. */
export function roomLines(view: ScheduleView, room: RoomView): Line[] {
  const own = room.items.map((item): Line => ({ key: item.id, item, room, quantity: homeQuantity(item.quantity, item.placements), home: true }));
  const placed: Line[] = [];
  for (const other of view.rooms) {
    if (other.id === room.id) continue;
    for (const item of other.items) {
      const here = item.placements.find((p) => p.roomId === room.id);
      if (here && here.quantity > 0) placed.push({ key: `${item.id}:${room.id}`, item, room, quantity: here.quantity, home: false });
    }
  }
  return [...own, ...placed];
}

/** One line for each item, with its total quantity, in the room it belongs to. For lists that are not by room. */
export const itemLines = (view: ScheduleView): Line[] => view.rooms.flatMap((room) => room.items.map((item): Line => ({ key: item.id, item, room, quantity: item.quantity, home: true })));

/** The rooms an item is in with how many are in each, its own room first. */
export function itemRooms(view: ScheduleView, item: ItemView): { room: RoomView; quantity: number; home: boolean }[] {
  return quantitiesByRoom(item.roomId, item.quantity, item.placements).flatMap((q) => {
    const room = view.rooms.find((r) => r.id === q.roomId);
    return room ? [{ room, quantity: q.quantity, home: q.home }] : [];
  });
}

// The figures for one line: what is chosen, times how many. Null where there is nothing to show.
export function lineFigures(item: ItemView, quantity: number) {
  const chosen = chosenOption(item);
  const times = (cents: number | null | undefined) => (cents == null ? null : cents * quantity);
  return {
    chosen,
    eachCents: chosen?.sellCents ?? null,
    totalCents: times(chosen?.sellCents),
    costEachCents: chosen?.costCents ?? null,
    costCents: times(chosen?.costCents),
    marginCents: times(chosen?.marginCents),
    marginBps: marginRate(chosen?.marginCents ?? null, chosen?.sellCents ?? null),
  };
}

/** The figures for an item across every room it is in. */
export const itemFigures = (item: ItemView) => lineFigures(item, item.quantity);

// Margin as a share of the sale before GST, in basis points.
export function marginRate(marginCents: number | null, sellCents: number | null): number | null {
  if (marginCents == null || sellCents == null) return null;
  const exGst = splitGst(sellCents, true).exGst;
  return exGst > 0 ? Math.round((marginCents * 10000) / exGst) : null;
}

export function addLine(sums: Sums, line: Pick<Line, "item" | "quantity" | "home">) {
  // An item is counted once, in the room it belongs to. Its money counts wherever it is used.
  if (line.home) sums.items += 1;
  const chosen = chosenOption(line.item);
  if (!chosen) return;
  if (line.home) sums.chosen += 1;
  // An option with no price or no cost on file is left out of the money, as it is everywhere else.
  if (!chosen.priced || chosen.sellCents == null) {
    if (line.home) sums.unpriced += 1;
    return;
  }
  sums.units += line.quantity;
  sums.sellCents += chosen.sellCents * line.quantity;
  sums.sellExGstCents += splitGst(chosen.sellCents, true).exGst * line.quantity;
  sums.costCents += (chosen.costCents ?? 0) * line.quantity;
  sums.marginCents += (chosen.marginCents ?? 0) * line.quantity;
}

export function sumLines(lines: Pick<Line, "item" | "quantity" | "home">[]): Sums {
  const sums = emptySums();
  for (const line of lines) addLine(sums, line);
  return sums;
}

/** What one room adds up to, counting only how many of each item are in it. */
export const roomSums = (view: ScheduleView, room: RoomView): Sums => sumLines(roomLines(view, room));

/** What the whole project adds up to. Every item counts once, with its total quantity. */
export const scheduleSums = (view: ScheduleView): Sums => sumLines(itemLines(view));

// The amount that counts against a budget. Budgets entered before GST are compared with prices before GST.
export const spentAgainstBudget = (sums: Sums, gstInclusive: boolean) => (gstInclusive ? sums.sellCents : sums.sellExGstCents);

export const sumsMarginBps = (sums: Sums) => (sums.sellExGstCents > 0 ? Math.round((sums.marginCents * 10000) / sums.sellExGstCents) : null);

// A change made on the page, applied here first so the screen answers at once. The server then confirms it.
export type ScheduleChange =
  | { kind: "choose"; itemId: string; optionId: string | null; locked: boolean }
  | { kind: "quantity"; itemId: string; quantity: number; placements?: Placement[] }
  | { kind: "removeOption"; itemId: string; optionId: string }
  | { kind: "removeItem"; itemId: string };

export function applyChange(view: ScheduleView, change: ScheduleChange): ScheduleView {
  const eachItem = (fn: (item: ItemView) => ItemView | null): ScheduleView => ({
    ...view,
    rooms: view.rooms.map((room) => {
      if (!room.items.some((i) => i.id === change.itemId)) return room;
      return { ...room, items: room.items.flatMap((item) => (item.id === change.itemId ? (fn(item) ?? []) : [item])) };
    }),
  });
  switch (change.kind) {
    case "choose":
      return eachItem((item) => ({ ...item, options: item.options.map((o) => ({ ...o, selected: o.id === change.optionId, locked: o.id === change.optionId && change.locked })) }));
    case "quantity":
      // A new total keeps what is placed in other rooms, trimmed if the total no longer covers it.
      return eachItem((item) => ({ ...item, quantity: change.quantity, placements: change.placements ?? fitPlacements(change.quantity, item.placements) }));
    case "removeOption":
      return eachItem((item) => ({ ...item, options: item.options.filter((o) => o.id !== change.optionId) }));
    case "removeItem":
      return eachItem(() => null);
  }
}

export const findItem = (view: ScheduleView, itemId: string | null): { room: RoomView; item: ItemView } | null => {
  if (!itemId) return null;
  for (const room of view.rooms) {
    const item = room.items.find((i) => i.id === itemId);
    if (item) return { room, item };
  }
  return null;
};

// A whole number of items between 1 and 200, or null when the text is not one.
export function parseQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 200 ? n : null;
}
