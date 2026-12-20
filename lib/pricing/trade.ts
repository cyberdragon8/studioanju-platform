import { supplierPrice } from "./poa";

// Works out what the studio pays a supplier for an item. Pure functions, integer cents.
// A supplier price of $0 is Price on Application (lib/pricing/poa.ts) and is treated as unknown.

export type PricingRule = { matchType: "category" | "brand"; matchValue: string; discountBps: number };

export type TradeCost = {
  // null when there is no retail or trade price to work from.
  costCents: number | null;
  basis: "trade_price" | "brand_rule" | "category_rule" | "supplier_discount" | "retail" | "none";
  discountBps: number;
};

const same = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

// Order of precedence: an explicit trade price, then a brand rule, then a category rule, then the supplier's default discount.
export function tradeCost(input: {
  retailCents: number | null;
  tradeCents: number | null;
  brand: string | null;
  category: string | null;
  supplierDiscountBps: number;
  rules: PricingRule[];
}): TradeCost {
  input = { ...input, retailCents: supplierPrice(input.retailCents), tradeCents: supplierPrice(input.tradeCents) };
  if (input.tradeCents != null) {
    const discountBps = input.retailCents ? Math.max(0, Math.round(((input.retailCents - input.tradeCents) * 10000) / input.retailCents)) : 0;
    return { costCents: input.tradeCents, basis: "trade_price", discountBps };
  }
  if (input.retailCents == null) return { costCents: null, basis: "none", discountBps: 0 };

  const brandRule = input.rules.find((r) => r.matchType === "brand" && same(input.brand, r.matchValue));
  const categoryRule = input.rules.find((r) => r.matchType === "category" && same(input.category, r.matchValue));
  const [basis, discountBps] = brandRule
    ? (["brand_rule", brandRule.discountBps] as const)
    : categoryRule
      ? (["category_rule", categoryRule.discountBps] as const)
      : input.supplierDiscountBps > 0
        ? (["supplier_discount", input.supplierDiscountBps] as const)
        : (["retail", 0] as const);

  return { costCents: Math.round((input.retailCents * (10000 - discountBps)) / 10000), basis, discountBps };
}

// Studio margin when an item is sold to the client at its retail price.
export function marginAtRetail(retailCents: number | null, costCents: number | null) {
  if (retailCents == null || costCents == null || retailCents === 0) return null;
  return { marginCents: retailCents - costCents, marginBps: Math.round(((retailCents - costCents) * 10000) / retailCents) };
}

export const basisLabels: Record<TradeCost["basis"], string> = {
  trade_price: "Supplier trade price",
  brand_rule: "Brand discount rule",
  category_rule: "Category discount rule",
  supplier_discount: "Supplier discount",
  retail: "No discount set",
  none: "Price on Application",
};
