import "server-only";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { analyseImage, analysisText } from "@/lib/ai/analyse-image";
import { embedText } from "@/lib/ai/embed";
import { embedPictures } from "@/lib/ai/embed-image";
import { knowledgeReady } from "@/lib/catalogue/knowledge";
import { matchProducts, productAsSource, type MatchResult } from "@/lib/catalogue/match";
import { traitsFromLook, type MatchTraits } from "@/lib/catalogue/match-rank";
import { productTypeName } from "@/lib/catalogue/product-types";
import { catalogueConditions, loadProductCards, sizeConditions, type ProductCard } from "@/lib/catalogue/queries";
import { hasSize, type SizeLimits } from "@/lib/catalogue/search-query";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, IMAGE_EMBEDDING_DIMENSIONS, productFavourites, products, productVariants, suppliers } from "@/lib/db/schema";
import { photoAttributes, pickSubstitutes, substitutePriceRange, type LookAttributes, type SubstituteTarget } from "./similar";
import type { TrendContext } from "@/lib/trends/rules";
import { safeError } from "@/lib/log/safe-error";

// Find Similar: the closest products in the studio's own catalogue to a product or a photo, through the one product
// matcher (lib/catalogue/match.ts): picture to picture, by the look made from each product's profile, and blended.
// Every query is limited to the studio. No AI is called per result.

export type SimilarFilter = {
  productType?: string | null;
  supplierId?: string | null;
  minCents?: number | null;
  maxCents?: number | null;
  size?: SizeLimits | null;
  /** Only products with an option the supplier shows as in stock. */
  inStock?: boolean;
  favouritesOnly?: boolean;
};

export type SimilarResult = {
  card: ProductCard;
  /** The lowest priced option that can be bought, which is what Add as an Option adds. */
  variantId: string | null;
  inStock: boolean;
  /** The place in the blended order, from 0 (closest) toward 1. Null when there was no vector to compare. */
  distance: number | null;
  why: string;
  /** Only when picking for a project with trends switched on: the On Trend chip and its reason. */
  trend?: { label: string; reason: string } | null;
};

type Source = Pick<LookAttributes, "colour" | "materials" | "styleTags" | "productType" | "name" | "lookDescription">;

const inStockSql = sql<boolean>`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.retail_cents is not null and v.available)`;
const favouriteSql = sql<boolean>`exists (select 1 from ${productFavourites} f where f.product_id = ${products.id} and f.studio_id = ${products.studioId})`;

async function nearest(studioId: string, input: { vector: number[] | null; imageVector?: number[] | null; excludeId: string | null; source: Source; traits?: MatchTraits | null; filter: SimilarFilter; limit: number; trend?: TrendContext | null }): Promise<SimilarResult[]> {
  const { vector, filter, source } = input;
  const filters = {
    productTypes: filter.productType ? [filter.productType] : undefined,
    supplierId: filter.supplierId ?? null,
    minCents: filter.minCents ?? null,
    maxCents: filter.maxCents ?? null,
    size: filter.size && hasSize(filter.size) ? filter.size : null,
    inStock: filter.inStock,
    favouritesOnly: filter.favouritesOnly,
    excludeIds: input.excludeId ? [input.excludeId] : undefined,
  };
  let matched: MatchResult[] = [];
  if (vector || input.imageVector) {
    matched = (await matchProducts(studioId, { textEmbedding: vector, imageEmbedding: input.imageVector ?? null, filters, source: input.traits ?? traitsFromLook(source), preferType: source.productType, limit: input.limit, ...(input.trend ? { trend: input.trend } : {}) })).results;
  } else if (source.productType) {
    // Without any vector, the same kind of piece is the best there is.
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(catalogueConditions(studioId, { status: "current", supplierId: filters.supplierId ?? undefined, minCents: filters.minCents, maxCents: filters.maxCents }), eq(suppliers.active, true), eq(products.productType, source.productType), input.excludeId ? ne(products.id, input.excludeId) : undefined, filters.size ? sizeConditions(filters.size) : undefined, filter.inStock ? inStockSql : undefined, filter.favouritesOnly ? favouriteSql : undefined))
      .orderBy(asc(products.name))
      .limit(input.limit);
    matched = rows.map((r) => ({ productId: r.id, score: 0, ranks: {}, reason: `Same kind of piece (${productTypeName(source.productType)}).`, lookDistance: null, imageDistance: null }));
  }
  if (!matched.length) return [];

  const ids = matched.map((r) => r.productId);
  const [cards, variants, stock] = await Promise.all([
    loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids))),
    db
      .select({ id: productVariants.id, productId: productVariants.productId, available: productVariants.available })
      .from(productVariants)
      .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.productId, ids), isNotNull(productVariants.retailCents)))
      .orderBy(asc(productVariants.retailCents)),
    db.select({ id: products.id, inStock: sql<boolean>`${inStockSql}`.mapWith(Boolean) }).from(products).where(inArray(products.id, ids)),
  ]);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const inStock = new Map(stock.map((s) => [s.id, s.inStock]));
  // The cheapest option in stock, or failing that the cheapest option.
  const variantFor = new Map<string, string>();
  for (const v of variants.filter((v) => v.available)) if (!variantFor.has(v.productId)) variantFor.set(v.productId, v.id);
  for (const v of variants) if (!variantFor.has(v.productId)) variantFor.set(v.productId, v.id);

  return matched.flatMap((r, i) => {
    const card = byId.get(r.productId);
    if (!card) return [];
    // The blended order as a distance from 0 (closest) toward 1, so substitutes keep the same order.
    const distance = vector || input.imageVector ? i / Math.max(matched.length, 1) : null;
    const result: SimilarResult = { card, variantId: variantFor.get(r.productId) ?? null, inStock: Boolean(inStock.get(r.productId)), distance, why: `${r.reason}.`.replace(/\.\.$/, ".") };
    if (r.trend) result.trend = r.trend;
    return [result];
  });
}

export type SimilarSource = { id: string; name: string; productType: string | null; described: boolean };

/**
 * The closest products to one in the catalogue. Null when the product is not the studio's. `trend` is given only when
 * picking for a project item with trends switched on (the Find Similar page opened from Selections).
 */
export async function similarToProduct(studioId: string, productId: string, filter: SimilarFilter = {}, limit = 24, trend: TrendContext | null = null): Promise<{ source: SimilarSource; results: SimilarResult[] } | null> {
  const self = await productAsSource(studioId, productId);
  if (!self) return null;
  // Its picture and its look, both when there are both. A product not yet described falls back to its wording.
  const results = await nearest(studioId, { vector: self.textEmbedding, imageVector: self.imageEmbedding, excludeId: self.row.id, source: self.row, traits: self.traits, filter, limit, trend });
  return { source: { id: self.row.id, name: self.row.name, productType: self.row.productType, described: Boolean(self.row.look) }, results };
}

export type PhotoRead = { vector: number[]; imageVector: number[] | null; source: Source; summary: string };

/**
 * Looks at an uploaded photo once and returns its vectors and what was read from it. The photo itself is not
 * stored. The caller keeps the vectors, so changing a filter does not look at the photo again.
 */
export async function readPhoto(image: Buffer, contentType: string): Promise<PhotoRead> {
  const [analysis, pictures] = await Promise.all([
    analyseImage(image, contentType, "inspiration"),
    // The photo's own picture vector, for matching picture to picture. Without it, the match is by description.
    knowledgeReady()
      .then((ready) => (ready ? embedPictures([{ data: image, contentType }]) : null))
      .catch((error) => {
        console.error("Embedding a photo failed", safeError(error));
        return null;
      }),
  ]);
  const vector = await embedText(analysisText(analysis));
  return { vector, imageVector: pictures?.vectors[0] ?? null, source: photoAttributes(analysis), summary: analysis.description };
}

export const isVector = (value: unknown): value is number[] => Array.isArray(value) && value.length === EMBEDDING_DIMENSIONS && value.every((n) => typeof n === "number" && Number.isFinite(n));
export const isImageVector = (value: unknown): value is number[] => Array.isArray(value) && value.length === IMAGE_EMBEDDING_DIMENSIONS && value.every((n) => typeof n === "number" && Number.isFinite(n));

/** The closest products to a photo that has already been read. */
export function similarToVector(studioId: string, vector: number[], source: Source, filter: SimilarFilter = {}, limit = 24, imageVector: number[] | null = null): Promise<SimilarResult[]> {
  return nearest(studioId, { vector, imageVector, excludeId: null, source, traits: traitsFromLook(source), filter, limit });
}

/**
 * Up to three products that could stand in for one that can no longer be bought: the closest looks that are in
 * stock, within 15 percent of its price and of a similar size.
 */
export async function findSubstitutes(studioId: string, target: SubstituteTarget, count = 3): Promise<SimilarResult[]> {
  const price = substitutePriceRange(target.priceCents);
  const found = await similarToProduct(studioId, target.productId, { inStock: true, minCents: price?.minCents ?? null, maxCents: price?.maxCents ?? null }, 40);
  if (!found) return [];
  const picked = pickSubstitutes(
    target,
    found.results.map((r) => ({ productId: r.card.id, priceCents: r.card.minRetailCents, widthMm: r.card.widthMm, depthMm: r.card.depthMm, heightMm: r.card.heightMm, inStock: r.inStock, discontinued: Boolean(r.card.discontinuedAt), distance: r.distance, result: r })),
    count,
  );
  return picked.map((p) => p.result);
}
