import { splitGst } from "@/lib/pricing/money";
import { supplierPrice } from "@/lib/pricing/poa";
import { tradeCost, type PricingRule, type TradeCost } from "@/lib/pricing/trade";

// Money figures for one product option on a schedule. Pure functions, integer cents.
// Supplier prices include GST. Margin is always reported before GST, to match the project's target margin.

export type OptionFigures = {
  // What the client pays for one, including GST.
  sellCents: number | null;
  // What the studio pays the supplier for one, including GST.
  costCents: number | null;
  marginExGstCents: number | null;
  basis: TradeCost["basis"];
  // What the supplier is paid for the product alone, including GST. The same as costCents unless the item is made
  // from components, in which case costCents also carries the parts and the making. Purchase orders use this one.
  productCostCents: number | null;
};

export type SellPolicy = { policy: "retail" | "markup" | "discount"; adjustBps: number };
export const retailPolicy: SellPolicy = { policy: "retail", adjustBps: 0 };

// What the client pays for one item, including GST.
// An exact price typed on the item wins. Otherwise the project's pricing applies:
// retail, trade cost plus a markup, or retail less a discount.
export function sellPrice(input: { retailCents: number | null; costCents: number | null; policy: SellPolicy; overrideCents: number | null }): number | null {
  if (input.overrideCents != null) return input.overrideCents;
  // A supplier retail price of $0 is Price on Application: unknown, never a free item.
  const retailCents = supplierPrice(input.retailCents);
  const { policy, adjustBps } = input.policy;
  if (policy === "markup") return input.costCents == null ? null : Math.round((input.costCents * (10000 + adjustBps)) / 10000);
  if (policy === "discount") return retailCents == null ? null : Math.round((retailCents * (10000 - adjustBps)) / 10000);
  return retailCents;
}

// extraCostCents is what the item's components and making add to one finished item. It raises the cost, and with
// it the client price when the project prices at trade cost plus a markup.
export function optionFigures(input: { retailCents: number | null; tradeCents: number | null; brand: string | null; category: string | null; supplierDiscountBps: number; rules: PricingRule[]; policy?: SellPolicy; overrideCents?: number | null; extraCostCents?: number }): OptionFigures {
  const cost = tradeCost(input);
  const costCents = cost.costCents == null ? null : cost.costCents + (input.extraCostCents ?? 0);
  const sellCents = sellPrice({ retailCents: input.retailCents, costCents, policy: input.policy ?? retailPolicy, overrideCents: input.overrideCents ?? null });
  const marginExGstCents = sellCents == null || costCents == null ? null : splitGst(sellCents, true).exGst - splitGst(costCents, true).exGst;
  return { sellCents, costCents, marginExGstCents, basis: cost.basis, productCostCents: cost.costCents };
}

export const sellPolicyText = (p: SellPolicy) => (p.policy === "markup" ? `trade cost plus ${Number((p.adjustBps / 100).toFixed(2))}%` : p.policy === "discount" ? `retail less ${Number((p.adjustBps / 100).toFixed(2))}%` : "the retail price");

// The amount that counts against a budget. Budgets entered before GST are compared with prices before GST.
export const againstBudget = (sellCents: number, budgetIncludesGst: boolean) => (budgetIncludesGst ? sellCents : splitGst(sellCents, true).exGst);

// unpriced counts the selected items left out because their supplier price is Price on Application (lib/pricing/poa.ts).
export type Totals = { items: number; sellCents: number; costCents: number; marginExGstCents: number; sellExGstCents: number; unpriced: number };
export const emptyTotals = (): Totals => ({ items: 0, sellCents: 0, costCents: 0, marginExGstCents: 0, sellExGstCents: 0, unpriced: 0 });

export function addToTotals(totals: Totals, figures: OptionFigures, quantity: number) {
  if (figures.sellCents == null || figures.costCents == null || figures.marginExGstCents == null) {
    totals.unpriced += 1;
    return;
  }
  totals.items += quantity;
  totals.sellCents += figures.sellCents * quantity;
  totals.costCents += figures.costCents * quantity;
  totals.marginExGstCents += figures.marginExGstCents * quantity;
  totals.sellExGstCents += splitGst(figures.sellCents, true).exGst * quantity;
}

export const marginBps = (totals: Totals) => (totals.sellExGstCents > 0 ? Math.round((totals.marginExGstCents * 10000) / totals.sellExGstCents) : null);
