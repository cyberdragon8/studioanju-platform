// What Ask AI's tools hand back to the model, shaped small: names, ids, links and prices as the app shows them.
// Pure, so the rules about trade cost and margin can be tested without a database.
//
// People without "projects.view_costs" never get trade cost, supplier discounts or margin. Each shape leaves
// those fields out for them, and withoutCosts then removes any cost field that slipped through, as a second check.

import { productTypeName } from "@/lib/catalogue/product-types";
import { formatPercent, formatMoney } from "@/lib/pricing/money";
import type { BudgetSummary } from "@/lib/pricing/budget";
import { isPriceOnApplication, POA_LABEL } from "@/lib/pricing/poa";

// Field names that carry trade cost, supplier discount or margin.
const COST_KEY = /cost|margin|trade|discount|markup/i;

/** A copy with every cost, discount and margin field removed, at any depth. */
export function withoutCosts<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => withoutCosts(v)) as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) if (!COST_KEY.test(key)) out[key] = withoutCosts(v);
    return out as T;
  }
  return value;
}

/** Applies the cost rule to a tool's whole answer. */
export const forViewer = <T>(value: T, canSeeCosts: boolean): T => (canSeeCosts ? value : withoutCosts(value));

export const hrefs = {
  project: (id: string) => `/projects/${id}`,
  selections: (projectId: string) => `/projects/${projectId}/schedule`,
  schemes: (projectId: string, roomId: string) => `/projects/${projectId}/rooms/${roomId}/schemes`,
  scheme: (projectId: string, schemeId: string) => `/projects/${projectId}/schemes/${schemeId}`,
  presentations: (projectId: string) => `/projects/${projectId}/presentations`,
  product: (id: string) => `/catalogue/${id}`,
  supplier: (id: string) => `/suppliers/${id}`,
  help: (slug: string) => `/help/${slug}`,
};

export type ProductCardInput = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  productType: string | null;
  supplierId: string;
  supplierName: string;
  supplierDiscountBps: number;
  minRetailCents: number | null;
  maxRetailCents: number | null;
  minTradeCents: number | null;
  image: string | null;
};

export type AskProduct = {
  id: string;
  name: string;
  brand: string | null;
  type: string;
  supplier: string;
  supplierHref: string;
  // What the client pays, including GST, as the catalogue shows it.
  price: string | null;
  priceCents: number | null;
  image: string | null;
  href: string;
  tradeFrom?: string | null;
  supplierDiscount?: string;
};

const priceRange = (min: number | null, max: number | null) => (isPriceOnApplication(min) ? (isPriceOnApplication(max) ? POA_LABEL : `up to ${formatMoney(max)}`) : max != null && max > min! ? `${formatMoney(min)} to ${formatMoney(max)}` : formatMoney(min));

export function shapeProduct(p: ProductCardInput, canSeeCosts: boolean): AskProduct {
  const base: AskProduct = {
    id: p.id,
    name: p.name,
    brand: p.brand,
    type: p.productType ? productTypeName(p.productType) : (p.category ?? "Product"),
    supplier: p.supplierName,
    supplierHref: hrefs.supplier(p.supplierId),
    price: priceRange(p.minRetailCents, p.maxRetailCents),
    priceCents: p.minRetailCents,
    image: p.image,
    href: hrefs.product(p.id),
  };
  if (!canSeeCosts) return base;
  return { ...base, tradeFrom: isPriceOnApplication(p.minTradeCents) ? null : formatMoney(p.minTradeCents), supplierDiscount: formatPercent(p.supplierDiscountBps) };
}

export type AskBudget = { hasBudget: boolean; budgetIncGst?: string; budgetExGst?: string; allocatedToRooms?: string; leftToAllocate?: string; overAllocated?: boolean; targetMargin?: string; mostToSpendWithSuppliers?: string };

export function shapeBudget(b: BudgetSummary, canSeeCosts: boolean): AskBudget {
  if (!b.hasBudget) return { hasBudget: false };
  const base: AskBudget = {
    hasBudget: true,
    budgetIncGst: formatMoney(b.incGst),
    budgetExGst: formatMoney(b.exGst),
    allocatedToRooms: formatMoney(b.allocated),
    leftToAllocate: formatMoney(b.unallocated),
    overAllocated: b.overAllocated,
  };
  return canSeeCosts ? { ...base, targetMargin: formatMoney(b.targetMargin), mostToSpendWithSuppliers: formatMoney(b.maxTradeSpend) } : base;
}

export type SelectedFigures = { sellCents: number | null; costCents: number | null; marginExGstCents: number | null };

/** A selected product's price for the client, plus its cost and margin for people allowed to see them. */
export function shapeFigures(f: SelectedFigures, quantity: number, canSeeCosts: boolean) {
  const each = { price: f.sellCents == null ? null : formatMoney(f.sellCents), lineTotal: f.sellCents == null ? null : formatMoney(f.sellCents * quantity) };
  if (!canSeeCosts) return each;
  return { ...each, tradeCost: f.costCents == null ? null : formatMoney(f.costCents), marginExGst: f.marginExGstCents == null ? null : formatMoney(f.marginExGstCents * quantity) };
}

export type SupplierInput = { id: string; name: string; defaultDiscountBps: number; leadTimeDays: number | null; active: boolean; productCount: number };

export function shapeSupplier(s: SupplierInput, canSeeCosts: boolean) {
  const base = {
    id: s.id,
    name: s.name,
    href: hrefs.supplier(s.id),
    leadTime: s.leadTimeDays == null ? "Not set" : `${s.leadTimeDays} ${s.leadTimeDays === 1 ? "day" : "days"}`,
    leadTimeDays: s.leadTimeDays,
    active: s.active,
    productCount: s.productCount,
  };
  return canSeeCosts ? { ...base, tradeDiscount: formatPercent(s.defaultDiscountBps) } : base;
}

// Help articles, matched on their title, summary and keywords.

export type HelpEntry = { slug: string; title: string; summary: string; keywords: string[] };

const STOP_WORDS = new Set(["a", "an", "and", "are", "can", "do", "does", "for", "how", "i", "in", "is", "it", "me", "my", "of", "on", "or", "the", "to", "what", "where", "which", "with", "you", "your", "show", "find", "list", "about", "this", "that", "work", "works"]);

export function matchHelp<T extends HelpEntry>(articles: T[], query: string, limit = 3): T[] {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  if (!words.length) return [];
  // Plural and singular match each other: "schemes" finds "scheme".
  const stem = (w: string) => w.replace(/(ies|es|s)$/, "");
  const scored = articles.map((a, index) => {
    const title = a.title.toLowerCase();
    const summary = a.summary.toLowerCase();
    const keywords = a.keywords.map((k) => k.toLowerCase());
    let score = 0;
    for (const w of words) {
      const s = stem(w);
      if (keywords.some((k) => k === w || stem(k) === s)) score += 3;
      else if (keywords.some((k) => k.includes(s))) score += 2;
      if (title.includes(s)) score += 2;
      if (summary.includes(s)) score += 1;
    }
    return { a, score, index };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score || x.index - y.index)
    .slice(0, limit)
    .map((s) => s.a);
}

/** A help article's text with the diagram components turned into plain lines, so the answer can quote its steps. */
export function mdxToText(source: string, max = 3500): string {
  const pairs = (props: string) => {
    const lines: string[] = [];
    for (const m of props.matchAll(/\{([^{}]*)\}/g)) {
      const field = (name: string) => m[1].match(new RegExp(`${name}:\\s*"([^"]*)"`))?.[1];
      const head = field("title") ?? field("name") ?? field("label");
      const body = field("text") ?? field("value");
      if (head || body) lines.push(`- ${[head, body].filter(Boolean).join(": ")}`);
    }
    return lines.join("\n");
  };
  const text = source
    // Components written with props, such as <Flow steps={[...]} /> and <KeyFacts items={[...]} />.
    .replace(/<([A-Z][A-Za-z]*)\b([\s\S]*?)\/>/g, (_, _name: string, props: string) => `\n${pairs(props)}\n`)
    // <Step title="..."> becomes a bold line.
    .replace(/<Step\s+title="([^"]*)"\s*>/g, "\n**$1**\n")
    .replace(/<Callout\b[^>]*title="([^"]*)"[^>]*>/g, "\n**$1**\n")
    // Any other tag is dropped, keeping what it wraps.
    .replace(/<\/?[A-Za-z][^>]*>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}\n...` : text;
}
