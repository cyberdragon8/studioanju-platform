// The figures and checks behind the Rooms table: a room's size and floor area, how its selections sit against its
// budget, the chips that say where it is up to, and the checks for each value changed in place. Pure, so tests can
// check them without a browser or a database.

import { formatMoney, parseMoney } from "@/lib/pricing/money";

/** The room types offered in the type chip. A room can hold any other words too; those are kept and shown. */
export const roomTypes = ["Living", "Dining", "Kitchen", "Bedroom", "Bathroom", "Laundry", "Study", "Office", "Entry", "Media", "Outdoor", "Other"] as const;

/** The most a room budget can be set to in place. Anything higher is almost always a typo. */
export const maxRoomBudgetCents = 500_000_000; // $5,000,000

const metresPattern = /^\d{1,3}(\.\d{1,3})?$/;

/** A length in metres as typed, tidied: commas become points and a trailing "m" is dropped. */
export function tidyMetres(text: string): string {
  return text.trim().replace(",", ".").replace(/\s*m$/i, "").trim();
}

/** What is wrong with a length or width, or null when it is fine. Empty is fine: the size is left unset. */
export function metresError(text: string): string | null {
  const v = tidyMetres(text);
  if (v === "") return null;
  if (!metresPattern.test(v) || !Number.isFinite(Number(v))) return "Enter metres, like 4.2";
  const n = Number(v);
  if (n <= 0) return "Enter a size above zero";
  if (n < 0.1 || n > 100) return "Enter metres between 0.1 and 100";
  return null;
}

/**
 * Reads a size typed in one go, such as "4.2 x 3.6", "4.2 × 3.6 m" or "4.2 by 3.6". Null when it is not two
 * lengths. The lengths are not checked here; use metresError on each.
 */
export function parseSize(text: string): { length: string; width: string } | null {
  const parts = text
    .trim()
    .replace(/\s*m$/i, "")
    .split(/\s*(?:x|×|\*|by)\s*/i)
    .map((p) => tidyMetres(p));
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { length: parts[0], width: parts[1] };
}

const trim = (n: number, places: number) => String(Number(n.toFixed(places)));

/** The size as one short line, such as "4.2 × 3.6 m". Null when neither length nor width is known. */
export function formatSize(length: string, width: string): string | null {
  const l = length ? Number(length) : null;
  const w = width ? Number(width) : null;
  if (l && w) return `${trim(l, 2)} × ${trim(w, 2)} m`;
  if (l) return `${trim(l, 2)} m long`;
  if (w) return `${trim(w, 2)} m wide`;
  return null;
}

/** The floor area in square metres to one decimal place, or null without both length and width. */
export function areaM2(length: string, width: string): number | null {
  const l = Number(length);
  const w = Number(width);
  if (!length || !width || !Number.isFinite(l) || !Number.isFinite(w) || l <= 0 || w <= 0) return null;
  return Math.round(l * w * 10) / 10;
}

/** The floor area as words, such as "15.1 m²". */
export function formatArea(m2: number | null): string | null {
  return m2 == null ? null : `${m2.toFixed(1).replace(/\.0$/, "")} m²`;
}

/** The size and floor area as one pill, such as "4.2 × 3.6 m · 15.1 m²". Null without any size. */
export function sizeLabel(length: string, width: string): string | null {
  const size = formatSize(length, width);
  const area = formatArea(areaM2(length, width));
  return size && area ? `${size} · ${area}` : size;
}

/** A room is sized once its length and width are both known. */
export const isSized = (room: { length: string; width: string }) => Boolean(room.length && room.width);

/** What is wrong with a room budget as typed, or null when it is fine. Empty clears the budget. */
export function budgetError(text: string): string | null {
  const v = text.trim();
  if (v === "") return null;
  if (/^-/.test(v)) return "Enter an amount above zero";
  const cents = parseMoney(v);
  if (cents == null) return "Enter an amount like 6400 or 6,400.50";
  if (cents > maxRoomBudgetCents) return `Enter a room budget under ${formatMoney(maxRoomBudgetCents)}`;
  return null;
}

/** What is wrong with a room name, or null when it is fine. */
export function nameError(text: string): string | null {
  const v = text.trim();
  if (v.length < 2) return "Enter a room name, like Living Room";
  if (v.length > 80) return "Keep the name under 80 characters";
  return null;
}

/**
 * How a room's selections sit against its budget, for the bar's colour: under 90 percent is "under" (sage),
 * 90 to 100 percent is "near" (ochre) and above the budget is "over" (clay). "none" when there is no budget.
 */
export type BudgetTone = "none" | "under" | "near" | "over";

export function budgetTone(selectedCents: number, budgetCents: number | null | undefined): BudgetTone {
  if (budgetCents == null) return "none";
  if (budgetCents <= 0) return selectedCents > 0 ? "over" : "none";
  if (selectedCents > budgetCents) return "over";
  return selectedCents / budgetCents >= 0.9 ? "near" : "under";
}

/** The share of the budget used, as a whole percentage (can go above 100), or null when there is no budget. */
export function budgetPercent(selectedCents: number, budgetCents: number | null | undefined): number | null {
  if (budgetCents == null || budgetCents <= 0) return null;
  return Math.round((selectedCents / budgetCents) * 100);
}

/** The Tailwind classes for each tone: the bar's fill and the words beside it. */
export const toneClasses: Record<BudgetTone, { bar: string; text: string }> = {
  none: { bar: "bg-foreground/30", text: "text-muted-foreground" },
  under: { bar: "bg-sage", text: "text-sage" },
  near: { bar: "bg-ochre", text: "text-ochre" },
  over: { bar: "bg-clay", text: "text-clay" },
};

/** The figures in the strip above the table. */
export type RoomsSummary = { rooms: number; sized: number; budgetCents: number; selectedCents: number; over: number };

export function summariseRooms(rooms: { length: string; width: string; budgetCents: number | null; selectedCents: number }[]): RoomsSummary {
  return {
    rooms: rooms.length,
    sized: rooms.filter(isSized).length,
    budgetCents: rooms.reduce((n, r) => n + (r.budgetCents ?? 0), 0),
    selectedCents: rooms.reduce((n, r) => n + r.selectedCents, 0),
    over: rooms.filter((r) => budgetTone(r.selectedCents, r.budgetCents) === "over").length,
  };
}

/** The order of rooms after moving one up or down, or null when it is already at that end. */
export function moveInOrder(ids: string[], id: string, direction: "up" | "down"): string[] | null {
  const at = ids.indexOf(id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** The name for a copy of a room, such as "Bedroom 2 Copy", kept under the 80 character limit. */
export function copyName(name: string): string {
  return `${name.trim().slice(0, 75)} Copy`;
}

/**
 * The five steps a room goes through, as short segments for the progress meter, and what to do next in a few
 * words, such as "Next: Add Size", or "Ready" when every step is done.
 */
export type RoomStep = { key: "size" | "inspiration" | "schemes" | "choose" | "render"; label: string; done: boolean };

const stepNext: Record<RoomStep["key"], string> = {
  size: "Add Size",
  inspiration: "Add Inspiration",
  schemes: "Propose Schemes",
  choose: "Choose Products",
  render: "Make a Render",
};

export function roomSteps(f: { sized: boolean; steps: { key: string; done: boolean }[] }): { steps: RoomStep[]; next: string } {
  const done = (key: string) => f.steps.some((s) => s.key === key && s.done);
  const steps: RoomStep[] = [
    { key: "size", label: "Size", done: f.sized },
    { key: "inspiration", label: "Inspiration", done: done("inspiration") },
    { key: "schemes", label: "Scheme", done: done("schemes") },
    { key: "choose", label: "Products", done: done("choose") },
    { key: "render", label: "Render", done: done("render") },
  ];
  const first = steps.find((s) => !s.done);
  return { steps, next: first ? `Next: ${stepNext[first.key]}` : "Ready" };
}

/** "3 of 8 items chosen", or a plain line when the room has no items yet. */
export function chosenLine(chosen: number, total: number): string {
  if (total === 0) return "No items listed yet";
  return `${chosen} of ${total} ${total === 1 ? "item" : "items"} chosen`;
}
