// Searching the catalogue for a room: whether a product fits the room's floor, whether it is within what is left of
// the budget, how close its look is to the room's style, and one score that blends the three. Pure, so the card
// lines and the ordering can be tested on their own. The database version of the same sums is in room-context.ts.

import { isFlat, WALKWAY_MM } from "@/lib/plans/layout";
import { tradeCost, type PricingRule } from "@/lib/pricing/trade";
import { againstBudget, sellPrice, type SellPolicy } from "@/lib/selection/figures";

/** A room's floor and ceiling in millimetres. Length and width are both needed for a size check. */
export type RoomSize = { lengthMm: number | null; widthMm: number | null; heightMm: number | null };
export type ProductSize = { widthMm: number | null; depthMm: number | null; heightMm: number | null };

/** "fits", "too_big", or null when the room's or the product's size is not on file. */
export type SizeFit = "fits" | "too_big" | null;

/**
 * The space a piece needs in front of it, by the same rules as laying it out on a plan: a walkway's depth in front
 * of anything that stands on the floor, and nothing for a rug, which lies under the furniture.
 */
export const clearanceFor = (hint: string) => (isFlat(hint) ? 0 : WALKWAY_MM);

const known = (n: number | null | undefined): n is number => n != null && n > 0;

/**
 * Whether a product fits the room. Its width must fit along one wall and its depth plus the walkway in front of it
 * along the other, turned either way, and it must be no taller than the ceiling when both heights are known.
 */
export function sizeFit(product: ProductSize, room: RoomSize, hint: string): SizeFit {
  if (!known(room.lengthMm) || !known(room.widthMm) || !known(product.widthMm) || !known(product.depthMm)) return null;
  const need = product.depthMm + clearanceFor(hint);
  const floor = (product.widthMm <= room.lengthMm && need <= room.widthMm) || (product.widthMm <= room.widthMm && need <= room.lengthMm);
  const ceiling = !known(room.heightMm) || !known(product.heightMm) || product.heightMm <= room.heightMm;
  return floor && ceiling ? "fits" : "too_big";
}

/** The words a product's clearance is read from: its type and its name. */
export const fitHint = (p: { productType: string | null; name: string }) => `${p.productType ?? ""} ${p.name}`.trim();

// ----- Budget -----

/**
 * What is left to spend on the item, on the budget's own GST basis: the room's budget less what is chosen in the
 * room, with what is chosen for this item added back, since a new product would take its place. Null with no budget.
 */
export function remainingBudget(input: { roomBudgetCents: number | null; roomSpentCents: number; itemSpentCents?: number }): number | null {
  if (input.roomBudgetCents == null) return null;
  return input.roomBudgetCents - input.roomSpentCents + (input.itemSpentCents ?? 0);
}

export type BudgetLimit = { remainingCents: number; includesGst: boolean; quantity: number };

/** What the client would pay for one, including GST, under the project's pricing. Null with no price. */
export function clientPrice(
  p: { minRetailCents: number | null; minTradeCents: number | null; brand: string | null; category: string | null; supplierDiscountBps: number },
  rules: PricingRule[],
  policy: SellPolicy,
): number | null {
  const retailCents = p.minRetailCents == null ? null : Number(p.minRetailCents);
  const tradeCents = p.minTradeCents == null ? null : Number(p.minTradeCents);
  const cost = tradeCost({ retailCents, tradeCents, brand: p.brand, category: p.category, supplierDiscountBps: p.supplierDiscountBps, rules });
  return sellPrice({ retailCents, costCents: cost.costCents, policy, overrideCents: null });
}

/** Within what is left, or over it and by how much. Null when there is no budget or no price. */
export type BudgetFit = { within: true } | { within: false; overByCents: number } | null;

export function budgetFit(sellCents: number | null, limit: BudgetLimit | null): BudgetFit {
  if (sellCents == null || !limit) return null;
  const spend = againstBudget(sellCents * Math.max(1, limit.quantity), limit.includesGst);
  const over = spend - limit.remainingCents;
  return over <= 0 ? { within: true } : { within: false, overByCents: over };
}

// ----- Style -----

/**
 * How close each product's look is to the room's style, from 0 to 1, out of the nearest looks the vector index
 * found. The nearest is 1 and the furthest of them 0, so a product outside the list scores the same as its tail.
 */
export function styleCloseness(pool: { id: string; distance: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!pool.length) return out;
  const distances = pool.map((p) => p.distance);
  const head = Math.min(...distances);
  const tail = Math.max(...distances);
  const span = tail - head;
  for (const p of pool) out.set(p.id, span > 0 ? Math.max(0, Math.min(1, (tail - p.distance) / span)) : 1);
  return out;
}

// ----- One score -----

/** Everything a product is compared with for a room, ready for the queries. */
export type RoomRanking = {
  size: RoomSize;
  budget: BudgetLimit | null;
  policy: SellPolicy;
  /** The studio's discount rules, each with its supplier. */
  rules: (PricingRule & { supplierId: string })[];
  /** How close each of the nearest looks is to the room's style, from 0 to 1. */
  closeness: Map<string, number>;
  /** Show Only What Fits. */
  fitsOnly: boolean;
};

const SIZE_WEIGHT = 0.35;
const BUDGET_WEIGHT = 0.35;
const STYLE_WEIGHT = 0.3;

/**
 * How well a product suits the room, from -0.7 to 1. Fitting and being within budget each add, being too big or over
 * budget each take away, and an unknown size or price counts as neither. A close look adds up to 0.3.
 */
export function fitScore(input: { size: SizeFit; budget: BudgetFit; style: number | null }): number {
  const size = input.size === "fits" ? 1 : input.size === "too_big" ? -1 : 0;
  const budget = input.budget == null ? 0 : input.budget.within ? 1 : -1;
  return SIZE_WEIGHT * size + BUDGET_WEIGHT * budget + STYLE_WEIGHT * (input.style ?? 0);
}

/** How much the room's score counts in a search's Best Match, next to how well the words match (0 to 2). */
export const ROOM_BOOST = 0.5;

/** Show Only What Fits keeps products that are not too big and not over budget. Unknown sizes and prices stay. */
export const keepWhenFitsOnly = (input: { size: SizeFit; budget: BudgetFit }) => input.size !== "too_big" && !(input.budget && !input.budget.within);

type RoomCandidate = {
  id: string;
  name: string;
  score: number;
  productType: string | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  price: number | null;
  minTradeCents: number | null;
  brand: string | null;
  category: string | null;
  supplierId: string;
  supplierDiscountBps: number;
};

/**
 * Searching for a room: Show Only What Fits leaves out what is too big or over budget, and Best Match adds how well
 * each product suits the room to how well it matches the words, so the closest matches that suit the room come first.
 */
export function forRoom<T extends RoomCandidate>(items: T[], room: RoomRanking | null, boost: boolean): T[] {
  if (!room) return items;
  const judged = items.map((item) => {
    const size = sizeFit(item, room.size, fitHint(item));
    const sell = clientPrice({ minRetailCents: item.price, minTradeCents: item.minTradeCents, brand: item.brand, category: item.category, supplierDiscountBps: item.supplierDiscountBps }, room.rules.filter((r) => r.supplierId === item.supplierId), room.policy);
    const budget = budgetFit(sell, room.budget);
    return { item, size, budget, score: item.score + (boost ? ROOM_BOOST * fitScore({ size, budget, style: room.closeness.get(item.id) ?? null }) : 0) };
  });
  const kept = room.fitsOnly ? judged.filter(keepWhenFitsOnly) : judged;
  if (!boost) return kept.map((j) => j.item);
  return kept
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name) || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0))
    .map((j) => ({ ...j.item, score: j.score }));
}

// ----- Words on the card and the bar -----

export type FitLine = { text: string; good: boolean };

/** The small lines on a result card: "Fits the room" or "Too big for the room", and "Within budget" or "Over budget by $1,200". */
export function fitLines(input: { size: SizeFit; budget: BudgetFit }, money: (cents: number) => string): FitLine[] {
  const lines: FitLine[] = [];
  if (input.size) lines.push(input.size === "fits" ? { text: "Fits the room", good: true } : { text: "Too big for the room", good: false });
  if (input.budget) lines.push(input.budget.within ? { text: "Within budget", good: true } : { text: `Over budget by ${money(input.budget.overByCents)}`, good: false });
  return lines;
}

/** "6.2 x 4.5 m", or null without both a length and a width. */
export function roomSizeText(room: RoomSize): string | null {
  if (!known(room.lengthMm) || !known(room.widthMm)) return null;
  const m = (mm: number) => (Math.round(mm / 100) / 10).toLocaleString("en-AU", { maximumFractionDigits: 1 });
  return `${m(room.lengthMm)} x ${m(room.widthMm)} m`;
}

const title = (word: string) => (word ? word[0].toUpperCase() + word.slice(1) : word);

/** "Relaxed Coastal, Soft Hamptons" from a style profile's first two keywords. Null without any. */
export function styleLabel(keywords: string[] | null | undefined): string | null {
  const picked = (keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 2);
  if (!picked.length) return null;
  return picked.map((k) => k.split(/\s+/).map(title).join(" ")).join(", ");
}
