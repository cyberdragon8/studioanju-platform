import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, notIlike } from "drizzle-orm";
import { matchProducts } from "@/lib/catalogue/match";
import { productPicture } from "@/lib/catalogue/picture-src";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { pricingRules, products, productVariants, suppliers } from "@/lib/db/schema";
import type { PricingRule } from "@/lib/pricing/trade";
import type { TrendContext } from "@/lib/trends/rules";
import { optionFigures, type OptionFigures, type SellPolicy } from "@/lib/selection/figures";
import { fitsRoom } from "./rules";

// Finds the catalogue products a scheme may use for one piece. Only real, buyable products are returned:
// described from their photo, of the right type, placeable, priced, in stock on the supplier's site, not
// discontinued, from an active supplier, and not a swatch or sample. Ordered by how closely they look like
// the scheme's direction.

export type SchemeCandidate = {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  supplierId: string;
  supplierName: string;
  productType: string;
  lookDescription: string | null;
  colour: string | null;
  materials: string | null;
  styleTags: string[];
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  // Where to show the picture from: our stored copy, otherwise the supplier's address.
  imageSrc: string | null;
  // The small copy for lists, a signed link when it is made, otherwise the same as imageSrc.
  thumbSrc: string | null;
  url: string | null;
  available: boolean;
  discontinued: boolean;
  figures: OptionFigures;
  /** Only when trends were used: the On Trend chip and its reason. Studio screens only. */
  trend?: { label: string; reason: string } | null;
};

export type Pricing = { rules: (PricingRule & { supplierId: string })[]; policy: SellPolicy };

export async function loadPricingRules(studioId: string): Promise<Pricing["rules"]> {
  return db
    .select({ supplierId: pricingRules.supplierId, matchType: pricingRules.matchType, matchValue: pricingRules.matchValue, discountBps: pricingRules.discountBps })
    .from(pricingRules)
    .where(eq(pricingRules.studioId, studioId));
}

export async function findSchemeCandidates(
  studioId: string,
  input: { productType: string; vector: number[]; imageVector?: number[] | null; text?: string | null; maxSizeMm: number | null; limit: number; pricing: Pricing; excludeProductIds?: string[]; trend?: TrendContext | null },
): Promise<SchemeCandidate[]> {
  // The closest products to the direction by the one matcher (lib/catalogue/match.ts): by look, and picture to picture
  // against the room's inspiration images when there are any. Words, when given (Shop This Photo's description of one
  // piece), are also matched against product pictures and as keywords.
  const { results } = await matchProducts(studioId, {
    textEmbedding: input.vector,
    imageEmbedding: input.imageVector ?? null,
    text: input.text ?? null,
    filters: { productTypes: [input.productType], placeableOnly: true, inStock: true, excludeIds: input.excludeProductIds },
    where: and(isNotNull(products.lookedAt), notIlike(products.name, "%swatch%"), notIlike(products.name, "%sample%")),
    // Read a few more than needed, since pieces that do not fit the room are dropped below.
    limit: input.limit * 3,
    trend: input.trend ?? null,
  });
  if (!results.length) return [];
  const order = new Map(results.map((r, i) => [r.productId, i]));
  const trendOf = new Map(results.flatMap((r) => (r.trend ? [[r.productId, r.trend] as const] : [])));
  const found = await db
    .select({
      productId: products.id,
      name: products.name,
      brand: products.brand,
      category: products.category,
      supplierId: suppliers.id,
      supplierName: suppliers.name,
      supplierDiscountBps: suppliers.defaultDiscountBps,
      productType: products.productType,
      lookDescription: products.lookDescription,
      colour: products.colour,
      materials: products.materials,
      styleTags: products.styleTags,
      widthMm: products.widthMm,
      depthMm: products.depthMm,
      heightMm: products.heightMm,
      imageUrl: products.imageUrl,
      imageBlobPathname: products.imageBlobPathname,
      url: products.url,
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(products.studioId, studioId), inArray(products.id, [...order.keys()]), isNull(products.discontinuedAt)));
  const rows = found.sort((a, b) => order.get(a.productId)! - order.get(b.productId)!);

  const fitting = rows.filter((r) => fitsRoom(r, input.maxSizeMm)).slice(0, input.limit);
  if (!fitting.length) return [];

  const variants = await db
    .select({ id: productVariants.id, productId: productVariants.productId, name: productVariants.name, retailCents: productVariants.retailCents, tradeCents: productVariants.tradeCents })
    .from(productVariants)
    .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.productId, fitting.map((r) => r.productId)), isNotNull(productVariants.retailCents), eq(productVariants.available, true)))
    .orderBy(asc(productVariants.retailCents));
  // Each product is offered in its lowest priced option that is in stock.
  const cheapest = new Map<string, (typeof variants)[number]>();
  for (const v of variants) if (!cheapest.has(v.productId)) cheapest.set(v.productId, v);

  return fitting.flatMap((r) => {
    const v = cheapest.get(r.productId);
    if (!v) return [];
    const figures = optionFigures({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: r.brand, category: r.category, supplierDiscountBps: r.supplierDiscountBps, rules: input.pricing.rules.filter((x) => x.supplierId === r.supplierId), policy: input.pricing.policy });
    if (figures.sellCents == null) return [];
    const candidate: SchemeCandidate = { productId: r.productId, variantId: v.id, name: r.name, variantName: v.name, supplierId: r.supplierId, supplierName: r.supplierName, productType: r.productType!, lookDescription: r.lookDescription, colour: r.colour, materials: r.materials, styleTags: r.styleTags ?? [], widthMm: r.widthMm, depthMm: r.depthMm, heightMm: r.heightMm, imageSrc: productImageSrc({ id: r.productId, imageUrl: r.imageUrl, imageBlobPathname: r.imageBlobPathname }), thumbSrc: productImageSrc({ id: r.productId, imageUrl: r.imageUrl, imageBlobPathname: r.imageBlobPathname }), url: r.url, available: true, discontinued: false, figures };
    if (input.trend) candidate.trend = trendOf.get(r.productId) ?? null;
    return [candidate];
  });
}

// The same details for products already chosen, by variant: locked pieces, and pieces shown on the scheme
// screens. These may since have gone out of stock, which `available` and `discontinued` show.
export async function candidatesByVariant(studioId: string, variantIds: string[], pricing: Pricing): Promise<Map<string, SchemeCandidate>> {
  if (!variantIds.length) return new Map();
  const rows = await db
    .select({ v: productVariants, p: products, s: suppliers })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, [...new Set(variantIds)])));
  return new Map(
    rows.map(({ v, p, s }) => [
      v.id,
      {
        productId: p.id,
        variantId: v.id,
        name: p.name,
        variantName: v.name,
        supplierId: s.id,
        supplierName: s.name,
        productType: p.productType ?? "other",
        lookDescription: p.lookDescription,
        colour: p.colour,
        materials: p.materials,
        styleTags: p.styleTags ?? [],
        widthMm: p.widthMm,
        depthMm: p.depthMm,
        heightMm: p.heightMm,
        imageSrc: productImageSrc(p),
        thumbSrc: productPicture(p, "tile")?.src ?? productImageSrc(p),
        url: p.url,
        available: v.available,
        discontinued: Boolean(p.discontinuedAt),
        figures: optionFigures({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: p.brand, category: p.category, supplierDiscountBps: s.defaultDiscountBps, rules: pricing.rules.filter((r) => r.supplierId === s.id), policy: pricing.policy }),
      },
    ]),
  );
}
