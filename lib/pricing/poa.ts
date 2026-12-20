import { formatMoney } from "./money";

// Some suppliers list a product at $0, or give no price at all, when the real price is only given on request.
// Such a price is treated as unknown everywhere: it is shown as "Price on Application" and left out of totals,
// budgets, margins and the optimiser. Stored prices are never changed; this is display and maths only.

export const POA_LABEL = "Price on Application";

/** True when a supplier price is missing or $0 (or less), so the real price has to be asked for. */
export const isPriceOnApplication = (cents: number | null | undefined): boolean => cents == null || cents <= 0;

/** A supplier price fit for maths: the price itself, or null when it is Price on Application. */
export const supplierPrice = (cents: number | null | undefined): number | null => (cents == null || cents <= 0 ? null : cents);

/** A supplier price for display. Never shows "$0". */
export const formatSupplierPrice = (cents: number | null | undefined): string => (isPriceOnApplication(cents) ? POA_LABEL : formatMoney(cents));

/**
 * The price shown on a product card. A product with several options at different prices reads "From $X".
 * When the lowest option is Price on Application but a dearer one is priced, the card reads "Up to $Y".
 */
export function formatPriceRange(minCents: number | null | undefined, maxCents: number | null | undefined, optionCount = 1): string {
  const min = supplierPrice(minCents);
  const max = supplierPrice(maxCents);
  if (min == null) return max == null ? POA_LABEL : `Up to ${formatMoney(max)}`;
  return `${optionCount > 1 && max != null && max !== min ? "From " : ""}${formatMoney(min)}`;
}

/** The same for a product card, or null when every option is Price on Application, so the card can show it quietly. */
export const cardPrice = (minCents: number | null | undefined, maxCents: number | null | undefined, optionCount = 1): string | null =>
  supplierPrice(minCents) == null && supplierPrice(maxCents) == null ? null : formatPriceRange(minCents, maxCents, optionCount);

/** Adds up known prices times quantity. Price on Application items are skipped and counted. */
export function sumKnownPrices(items: { cents: number | null | undefined; quantity?: number }[]): { totalCents: number; skipped: number } {
  let totalCents = 0;
  let skipped = 0;
  for (const item of items) {
    const price = supplierPrice(item.cents);
    if (price == null) skipped += 1;
    else totalCents += price * (item.quantity ?? 1);
  }
  return { totalCents, skipped };
}

/**
 * Why an invoice from the selections cannot be made yet: some selected items are Price on Application.
 * Null when every selected item has a price.
 */
export function invoicePoaProblem(unpriced: string[]): string | null {
  if (!unpriced.length) return null;
  const shown = unpriced.slice(0, 3).join("; ");
  const more = unpriced.length > 3 ? `; and ${unpriced.length - 3} more` : "";
  return `${unpriced.length === 1 ? "1 selected item is" : `${unpriced.length} selected items are`} ${POA_LABEL} (${shown}${more}). Ask the supplier for the price, then type a client price on the item on the Selections page before invoicing.`;
}

/** A short note under a total, such as "2 items Price on Application, not in total". Null when none were skipped. */
export const poaNote = (skipped: number): string | null => (skipped > 0 ? `${skipped === 1 ? "1 item" : `${skipped} items`} ${POA_LABEL}, not in total` : null);
