import "server-only";
import { and, asc, cosineDistance, eq, inArray, isNotNull, isNull, notIlike, sql } from "drizzle-orm";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { pricingRules, products, productVariants, suppliers } from "@/lib/db/schema";
import type { PricingRule } from "@/lib/pricing/trade";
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
  url: string | null;
  available: boolean;
  discontinued: boolean;
  figures: OptionFigures;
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
  input: { productType: string; vector: number[]; maxSizeMm: number | null; limit: number; pricing: Pricing; excludeProductIds?: string[] },
): Promise<SchemeCandidate[]> {
  const distance = cosineDistance(products.lookEmbedding, input.vector);
  const rows = await db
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
    .where(
      and(
        eq(products.studioId, studioId),
        eq(suppliers.active, true),
        eq(products.productType, input.productType),
        eq(products.placeable, true),
        isNotNull(products.lookedAt),
        isNotNull(products.lookEmbedding),
        isNull(products.discontinuedAt),
        notIlike(products.name, "%swatch%"),
        notIlike(products.name, "%sample%"),
        input.excludeProductIds?.length ? sql`${products.id} not in (${sql.join(input.excludeProductIds.map((id) => sql`${id}`), sql`, `)})` : undefined,
        sql`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.retail_cents is not null and v.available)`,
      ),
    )
    .orderBy(sql`${distance} asc`, asc(products.name))
    // Read a few more than needed, since pieces that do not fit the room are dropped below.
    .limit(input.limit * 3);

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
    return [{ productId: r.productId, variantId: v.id, name: r.name, variantName: v.name, supplierId: r.supplierId, supplierName: r.supplierName, productType: r.productType!, lookDescription: r.lookDescription, colour: r.colour, materials: r.materials, styleTags: r.styleTags ?? [], widthMm: r.widthMm, depthMm: r.depthMm, heightMm: r.heightMm, imageSrc: productImageSrc({ id: r.productId, imageUrl: r.imageUrl, imageBlobPathname: r.imageBlobPathname }), url: r.url, available: true, discontinued: false, figures }];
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
        url: p.url,
        available: v.available,
        discontinued: Boolean(p.discontinuedAt),
        figures: optionFigures({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: p.brand, category: p.category, supplierDiscountBps: s.defaultDiscountBps, rules: pricing.rules.filter((r) => r.supplierId === s.id), policy: pricing.policy }),
      },
    ]),
  );
}
