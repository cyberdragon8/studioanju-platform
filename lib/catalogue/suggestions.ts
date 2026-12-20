// Turns what the catalogue holds into suggestions for its search box. Pure, so it is unit tested.
// Each suggestion's id says what choosing it does: "type:", "supplier:", "brand:", "colour:", "material:", "product:"
// or "all:" (See All, searching for the words).

import { rankSuggestions, splitList, type Suggestion } from "@/lib/search/suggest";
import { PRODUCT_TYPES } from "./product-types";
import { formatSupplierPrice } from "@/lib/pricing/poa";

export type SuggestionData = {
  types: { type: string; n: number }[];
  suppliers: { id: string; name: string; n: number }[];
  brands: { value: string; n: number }[];
  colours: { value: string; n: number }[];
  materials: { value: string; n: number }[];
  products: SuggestedProduct[];
  /** How many products the words find, for See All. */
  total?: number;
};

export type SuggestedProduct = {
  id: string;
  name: string;
  image: string | null;
  supplierName: string;
  /** What the client pays for one, in cents. */
  price: number | null;
  /** The supplier's picture address, for spotting the same product sold by two suppliers. */
  imageUrl?: string | null;
  widthMm?: number | null;
  depthMm?: number | null;
  heightMm?: number | null;
  /** Type, size and main colour or material. */
  facts?: string[];
  availability?: { text: string; good: boolean } | null;
  /** For people who see costs: "cost $393 · 20% margin". */
  cost?: string | null;
  fit?: { text: string; good: boolean }[];
  productType?: string | null;
  /** The supplier's logo tile, when logos are set up. */
  supplierLogo?: { src: string | null; background: string | null } | null;
};

const normalName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sizeOf = (p: SuggestedProduct) => (p.widthMm && p.depthMm && p.heightMm ? `${p.widthMm}x${p.depthMm}x${p.heightMm}` : null);

/**
 * The words in a picture's file name, less the supplier's own: "lightco-blacksmith1-obk.jpg" from Light Co gives
 * blacksmith1 and obk. Two suppliers selling the same product often keep the maker's file name with their own prefix.
 */
function imageWords(url: string | null | undefined, supplierName: string): Set<string> {
  const file = (url ?? "").split("?")[0].split("/").pop() ?? "";
  const supplier = supplierName.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const words = file
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !supplier.startsWith(w) && !["off", "on", "qn", "img", "image", "main", "large", "small", "jpg", "png", "webp"].includes(w));
  return new Set(words);
}

/**
 * Two rows are the same product sold by two suppliers: the same name, and a size that agrees when both are known,
 * and pictures whose file names share at least two words (or the same file) when both have one.
 */
export function sameProduct(a: SuggestedProduct, b: SuggestedProduct): boolean {
  if (a.supplierName === b.supplierName || normalName(a.name) !== normalName(b.name)) return false;
  const [sa, sb] = [sizeOf(a), sizeOf(b)];
  if (sa && sb && sa !== sb) return false;
  if (!a.imageUrl || !b.imageUrl) return true;
  const [wa, wb] = [imageWords(a.imageUrl, a.supplierName), imageWords(b.imageUrl, b.supplierName)];
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared >= Math.min(2, wa.size, wb.size) && shared > 0 ? true : Boolean(sa && sb);
}

/** Each product once, with the same product from a second supplier carried as alsoAt. The first keeps its place. */
export function mergeSameProduct(list: SuggestedProduct[]): (SuggestedProduct & { alsoAt: SuggestedProduct | null })[] {
  const out: (SuggestedProduct & { alsoAt: SuggestedProduct | null })[] = [];
  for (const p of list) {
    const twin = out.find((o) => sameProduct(o, p));
    if (twin) twin.alsoAt ??= p;
    else out.push({ ...p, alsoAt: null });
  }
  return out;
}

const products = (n: number) => (n === 1 ? "1 product" : `${n.toLocaleString("en-AU")} products`);

// Colours and materials are free text such as "Oak, steel", so each part is suggested on its own with a total count.
function parts(rows: { value: string; n: number }[], query: string) {
  const totals = new Map<string, { label: string; n: number }>();
  for (const row of rows)
    for (const part of splitList(row.value)) {
      const key = part.toLowerCase();
      const hit = totals.get(key);
      totals.set(key, { label: hit?.label ?? part, n: (hit?.n ?? 0) + Number(row.n) });
    }
  return rankSuggestions([...totals.values()].sort((a, b) => b.n - a.n), query, (p) => p.label, 4, { keepOrder: true });
}

export type ParsedSuggestion = { kind: "type" | "supplier" | "brand" | "colour" | "material" | "product" | "all"; value: string };

/** What choosing a suggestion does, read from its id. */
export function readSuggestion(id: string): ParsedSuggestion | null {
  const at = id.indexOf(":");
  const kind = id.slice(0, at);
  const value = id.slice(at + 1);
  if (at < 1 || !value) return null;
  return ["type", "supplier", "brand", "colour", "material", "product", "all"].includes(kind) ? { kind: kind as ParsedSuggestion["kind"], value } : null;
}

export function buildCatalogueSuggestions(data: SuggestionData, query: string): Suggestion[] {
  const counts = new Map(data.types.map((t) => [t.type, Number(t.n)]));
  // Equal matches list the type with the most products first.
  const types = rankSuggestions(
    PRODUCT_TYPES.filter((t) => counts.get(t.key)).sort((a, b) => counts.get(b.key)! - counts.get(a.key)!),
    query,
    (t) => t.name,
    4,
    { keepOrder: true },
  ).map((t): Suggestion => ({ id: `type:${t.key}`, label: t.name, group: "Product Types", meta: products(counts.get(t.key)!) }));
  const suppliers = rankSuggestions(data.suppliers, query, (s) => s.name, 3).map((s): Suggestion => ({ id: `supplier:${s.id}`, label: s.name, group: "Suppliers", meta: products(Number(s.n)) }));
  // A brand that is also a supplier's name is suggested once, as the supplier.
  const supplierNames = new Set(data.suppliers.map((s) => s.name.toLowerCase()));
  const brands = rankSuggestions(
    data.brands.filter((b) => !supplierNames.has(b.value.toLowerCase())),
    query,
    (b) => b.value,
    3,
  ).map((b): Suggestion => ({ id: `brand:${b.value}`, label: b.value, group: "Brands", meta: products(Number(b.n)) }));
  const colours = parts(data.colours, query).map((c): Suggestion => ({ id: `colour:${c.label}`, label: c.label, group: "Colours", meta: products(c.n) }));
  const materials = parts(data.materials, query).map((m): Suggestion => ({ id: `material:${m.label}`, label: m.label, group: "Materials", meta: products(m.n) }));
  const found = mergeSameProduct(data.products)
    .slice(0, 5)
    .map(
      (p): Suggestion => ({
        id: `product:${p.id}`,
        label: p.name,
        group: "Products",
        image: p.image,
        detail: [p.supplierName, formatSupplierPrice(p.price)].filter(Boolean).join(", "),
        product: {
          price: p.price != null ? formatSupplierPrice(p.price) : null,
          cost: p.cost ?? null,
          supplierName: p.supplierName,
          supplierLogo: p.supplierLogo ?? null,
          facts: p.facts ?? [],
          availability: p.availability ?? null,
          fit: p.fit ?? [],
          productType: p.productType ?? null,
          alsoAt: p.alsoAt ? { id: p.alsoAt.id, supplierName: p.alsoAt.supplierName, price: p.alsoAt.price != null ? formatSupplierPrice(p.alsoAt.price) : null } : null,
        },
      }),
    );
  // See All, at the foot, when the words find more than the rows show.
  const all: Suggestion[] = data.total && data.total > found.length ? [{ id: `all:${query}`, label: `See All ${data.total.toLocaleString("en-AU")} Results`, footer: true }] : [];
  return [...types, ...suppliers, ...brands, ...colours, ...materials, ...found, ...all];
}
