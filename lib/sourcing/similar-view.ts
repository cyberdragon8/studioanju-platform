import "server-only";
import { z } from "zod";
import { productTypeName } from "@/lib/catalogue/product-types";
import { formatDimensions, parseCmField, type SizeLimits } from "@/lib/catalogue/search-query";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { parseMoney } from "@/lib/pricing/money";
import type { SimilarFilter, SimilarResult } from "./find-similar";
import { cardPrice } from "@/lib/pricing/poa";

// What a Find Similar result looks like once it is ready to show. Retail prices only, so it is safe on any studio screen.
export type SimilarView = {
  id: string;
  variantId: string | null;
  name: string;
  image: string | null;
  detail: string;
  size: string | null;
  price: string | null;
  inStock: boolean;
  why: string;
  /** Only when picking for a project with trends switched on: the On Trend chip and its reason. */
  trend?: { label: string; reason: string } | null;
};

export function toSimilarView(r: SimilarResult): SimilarView {
  const p = r.card;
  return {
    id: p.id,
    variantId: r.variantId,
    name: p.name,
    image: productImageSrc(p) ?? null,
    detail: [p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", "),
    size: formatDimensions(p.widthMm, p.depthMm, p.heightMm),
    price: cardPrice(p.minRetailCents, p.maxRetailCents, p.variantCount),
    inStock: r.inStock,
    why: r.why,
    ...(r.trend ? { trend: r.trend } : {}),
  };
}

const short = z.string().max(40).optional();

/** The filter fields as they are typed: dollars for price, centimetres for sizes. Used by the page address and the photo search. */
export const similarFilterSchema = z.object({
  type: short,
  supplier: short,
  min: short,
  max: short,
  wmin: short,
  wmax: short,
  dmin: short,
  dmax: short,
  hmin: short,
  hmax: short,
  stock: short,
  fav: short,
});
export type SimilarFilterInput = z.infer<typeof similarFilterSchema>;

const range = (lo: string | undefined, hi: string | undefined) => {
  const a = parseCmField(lo);
  const b = parseCmField(hi);
  return a != null && b != null && a > b ? { min: b, max: a } : { min: a, max: b };
};

export function toSimilarFilter(input: SimilarFilterInput): SimilarFilter {
  const size: SizeLimits = { width: range(input.wmin, input.wmax), depth: range(input.dmin, input.dmax), height: range(input.hmin, input.hmax) };
  const min = parseMoney(input.min);
  const max = parseMoney(input.max);
  return {
    productType: input.type || null,
    supplierId: z.uuid().safeParse(input.supplier).success ? input.supplier : null,
    minCents: min != null && max != null && min > max ? max : min,
    maxCents: min != null && max != null && min > max ? min : max,
    size,
    inStock: input.stock === "1",
    favouritesOnly: input.fav === "1",
  };
}
