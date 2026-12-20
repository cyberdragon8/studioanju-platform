import { splitGst } from "@/lib/pricing/money";
import type { OptionFigures } from "@/lib/selection/figures";

// Who a scheme's products come from: one line per supplier with its items, trade cost, client price, margin, lead
// time and stock, plus the totals. Pure, so the Schemes page and its tests share it. Costs and margins are studio
// only: redactMix takes them out before the figures reach anyone who may not see costs.

/** One priced piece of a scheme, as the mix needs it. */
export type MixPiece = { supplierId: string; supplierName: string; quantity: number; figures: Pick<OptionFigures, "sellCents" | "costCents" | "marginExGstCents">; available: boolean; discontinued: boolean };

/** What is known about a supplier beyond its pieces. location is null when addresses are not set up. */
export type SupplierFacts = { location: string | null; leadTimeDays: number | null };

export type SupplierMixRow = {
  supplierId: string;
  name: string;
  location: string | null;
  /** How many items, counting each piece's quantity. */
  items: number;
  /** Trade cost including GST. Null when no cost is known or costs are hidden. */
  costCents: number | null;
  /** What the client pays including GST. */
  sellCents: number;
  /** Margin before GST, in basis points. Null when it cannot be worked out or costs are hidden. */
  marginBps: number | null;
  leadTimeDays: number | null;
  /** Items no longer in stock on the supplier's site. */
  outOfStock: number;
  /** Items the supplier no longer sells. */
  discontinued: number;
};

export type MixTotals = { items: number; costCents: number | null; sellCents: number; marginBps: number | null };
export type SupplierMix = { rows: SupplierMixRow[]; totals: MixTotals };

type Sum = { items: number; sell: number; cost: number; costKnown: boolean; marginEx: number; sellEx: number; outOfStock: number; discontinued: number };
const emptySum = (): Sum => ({ items: 0, sell: 0, cost: 0, costKnown: false, marginEx: 0, sellEx: 0, outOfStock: 0, discontinued: 0 });

function addPiece(sum: Sum, p: MixPiece) {
  const q = p.quantity;
  sum.items += q;
  if (p.figures.sellCents != null) sum.sell += p.figures.sellCents * q;
  if (p.figures.costCents != null) {
    sum.cost += p.figures.costCents * q;
    sum.costKnown = true;
  }
  // The margin counts only pieces with both a price and a cost, so an unknown cost never looks like pure profit.
  if (p.figures.sellCents != null && p.figures.costCents != null && p.figures.marginExGstCents != null) {
    sum.marginEx += p.figures.marginExGstCents * q;
    sum.sellEx += splitGst(p.figures.sellCents, true).exGst * q;
  }
  if (p.discontinued) sum.discontinued += q;
  else if (!p.available) sum.outOfStock += q;
}

const margin = (s: Sum) => (s.sellEx > 0 ? Math.round((s.marginEx * 10000) / s.sellEx) : null);

/** The supplier mix of some pieces: biggest share of the client price first, then by name. */
export function supplierMix(pieces: MixPiece[], facts: Record<string, SupplierFacts> = {}): SupplierMix {
  const bySupplier = new Map<string, { name: string; sum: Sum }>();
  const total = emptySum();
  for (const p of pieces) {
    const entry = bySupplier.get(p.supplierId) ?? { name: p.supplierName, sum: emptySum() };
    addPiece(entry.sum, p);
    addPiece(total, p);
    bySupplier.set(p.supplierId, entry);
  }
  const rows = [...bySupplier.entries()]
    .map(([supplierId, { name, sum }]): SupplierMixRow => ({
      supplierId,
      name,
      location: facts[supplierId]?.location ?? null,
      items: sum.items,
      costCents: sum.costKnown ? sum.cost : null,
      sellCents: sum.sell,
      marginBps: margin(sum),
      leadTimeDays: facts[supplierId]?.leadTimeDays ?? null,
      outOfStock: sum.outOfStock,
      discontinued: sum.discontinued,
    }))
    .sort((a, b) => b.sellCents - a.sellCents || a.name.localeCompare(b.name));
  return { rows, totals: { items: total.items, costCents: total.costKnown ? total.cost : null, sellCents: total.sell, marginBps: margin(total) } };
}

/** The same mix with every cost and margin taken out, for people who may not see costs. */
export function redactMix(mix: SupplierMix): SupplierMix {
  return { rows: mix.rows.map((r) => ({ ...r, costCents: null, marginBps: null })), totals: { ...mix.totals, costCents: null, marginBps: null } };
}

/** Whether a margin is under the studio's figure, the same rule as the catalogue cards: shown in clay when it is. */
export const marginIsLow = (marginBps: number | null, floorBps: number) => marginBps != null && marginBps < floorBps;

export type SchemeFlag = "Best Margin" | "Lowest Cost" | "Lowest Price";

/**
 * Small flags for a room's schemes when there are two or more to compare: the one with the best margin and the one
 * that costs least. A flag is left off when schemes tie or the figure is unknown. Without costs, the scheme with the
 * lowest client price is flagged instead, and there is no margin flag.
 */
export function schemeFlags(schemes: { id: string; sellCents: number; costCents: number | null; marginBps: number | null }[], showCosts: boolean): Record<string, SchemeFlag[]> {
  const flags: Record<string, SchemeFlag[]> = Object.fromEntries(schemes.map((s) => [s.id, []]));
  if (schemes.length < 2) return flags;
  const pick = (value: (s: (typeof schemes)[number]) => number | null, best: "high" | "low") => {
    const known = schemes.filter((s) => value(s) != null);
    if (known.length < 2) return null;
    const top = known.reduce((a, b) => ((best === "high" ? value(b)! > value(a)! : value(b)! < value(a)!) ? b : a));
    return known.filter((s) => value(s) === value(top)).length === 1 ? top.id : null;
  };
  if (showCosts) {
    const margin = pick((s) => s.marginBps, "high");
    const cost = pick((s) => s.costCents, "low");
    if (margin) flags[margin].push("Best Margin");
    if (cost) flags[cost].push("Lowest Cost");
  } else {
    const price = pick((s) => s.sellCents, "low");
    if (price) flags[price].push("Lowest Price");
  }
  return flags;
}

/** "25%" for 2500, "12.5%" for 1250. */
export const percentText = (bps: number) => `${Number((bps / 100).toFixed(1))}%`;

/** A supplier's usual lead time in a few words: "5 days", or "6 weeks" from two weeks on. */
export function leadTimeText(days: number) {
  if (days < 14) return days === 1 ? "1 day" : `${days} days`;
  const weeks = Math.round(days / 7);
  return `${weeks} weeks`;
}

/** The stock warnings for a supplier's items, such as "1 out of stock" and "2 discontinued". */
export function stockFlags(row: Pick<SupplierMixRow, "outOfStock" | "discontinued">): string[] {
  return [row.outOfStock ? `${row.outOfStock} out of stock` : null, row.discontinued ? `${row.discontinued} discontinued` : null].filter((f): f is string => f != null);
}

/**
 * Cost and margin short enough for a narrow price column: "$4.5k · 30%". The margin is a whole percent here, so the
 * pair stays about ten characters even for a five figure cost. money formats the cost, such as "$12.3k".
 */
export function compactCostMargin(costCents: number | null, marginBps: number | null, money: (cents: number) => string): string {
  return [costCents != null ? money(costCents) : null, marginBps != null ? `${Math.round(marginBps / 100)}%` : null].filter(Boolean).join(" · ");
}
