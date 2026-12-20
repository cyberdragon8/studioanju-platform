// Similar but cheaper or faster: from products that look close to this one and are the same type, the ones with a
// lower price, and the ones in stock or at least two weeks quicker to arrive. Pure, so the filters can be tested;
// the query that finds the look-alikes is in alternatives-query.ts.

import { formatMoney } from "@/lib/pricing/money";
import { supplierPrice } from "@/lib/pricing/poa";

/** How many tiles each row shows. */
export const MAX_ALTERNATIVES = 6;
/** How much shorter a lead time must be to count as faster. */
export const FASTER_BY_DAYS = 14;

export type AlternativeBase = {
  /** The lowest retail price, including GST, in cents. */
  priceCents: number | null;
  leadDays: number | null;
  inStock: boolean;
};

export type AlternativeCandidate = AlternativeBase & {
  id: string;
  /** Cosine distance between the two looks. Smaller is closer. */
  distance: number;
  /** At least one of its options is shown as available by the supplier. */
  available: boolean;
};

const byCloseness = <T extends { distance: number; id: string }>(a: T, b: T) => a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Look-alikes with a lower price, closest first, each with how much less it is. */
export function similarForLess<T extends AlternativeCandidate>(base: AlternativeBase, candidates: T[], limit = MAX_ALTERNATIVES): (T & { savingCents: number })[] {
  // A Price on Application product ($0 or no price) is never "cheaper", and nothing is cheaper than one.
  const price = supplierPrice(base.priceCents);
  if (price == null) return [];
  return candidates
    .filter((c) => supplierPrice(c.priceCents) != null && c.priceCents! < price)
    .sort(byCloseness)
    .slice(0, limit)
    .map((c) => ({ ...c, savingCents: price - c.priceCents! }));
}

/**
 * Look-alikes that arrive sooner, closest first: in stock when this one is not, or a lead time at least two weeks
 * shorter. Only products with an available option count.
 */
export function similarFaster<T extends AlternativeCandidate>(base: AlternativeBase, candidates: T[], limit = MAX_ALTERNATIVES): (T & { soonerDays: number | null })[] {
  return candidates
    .filter((c) => c.available && ((c.inStock && !base.inStock) || (base.leadDays != null && c.leadDays != null && !c.inStock && c.leadDays <= base.leadDays - FASTER_BY_DAYS)))
    .sort(byCloseness)
    .slice(0, limit)
    .map((c) => ({ ...c, soonerDays: c.inStock ? null : base.leadDays! - c.leadDays! }));
}

/** "$640 less". */
export const savingText = (cents: number) => `${formatMoney(cents)} less`;

/** "In stock", or "3 weeks sooner" from the days saved, in whole weeks. */
export const soonerText = (days: number | null) => (days == null ? "In stock" : `${Math.floor(days / 7)} weeks sooner`);

/**
 * A lead time in days from words a designer noted, such as "6 to 8 weeks" or "10 days" (the longer end of a range).
 * "In stock" and "ready to ship" are 0. Null when the words give no time.
 */
export function leadDaysFromText(text: string | null | undefined): number | null {
  if (!text) return null;
  if (/\b(in stock|ready to ship|available now)\b/i.test(text)) return 0;
  const match = text.match(/(\d+)(?:\s*(?:-|to)\s*(\d+))?\s*(weeks?|wks?|days?)/i);
  if (!match) return null;
  const n = Number(match[2] ?? match[1]);
  return /^d/i.test(match[3]) ? n : n * 7;
}

/** A product's lead time: the one noted on it, otherwise its supplier's. In stock when that is no time at all. */
export function leadTimeOf(input: { noted: string | null | undefined; supplierDays: number | null | undefined }): { leadDays: number | null; inStock: boolean } {
  const leadDays = leadDaysFromText(input.noted) ?? input.supplierDays ?? null;
  return { leadDays, inStock: leadDays === 0 };
}
