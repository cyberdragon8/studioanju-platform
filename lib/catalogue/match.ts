import "server-only";
import { and, eq, inArray, isNotNull, notInArray, sql, type SQL } from "drizzle-orm";
import { embedPictures, type Picture } from "@/lib/ai/embed-image";
import { db } from "@/lib/db";
import { productKnowledge, products, productVariants, suppliers } from "@/lib/db/schema";
import { knowledgeOf, knowledgeReady } from "./knowledge";
import { compareFused, DEFAULT_WEIGHTS, fuseRanks, matchLimits, matchReason, traitsFromLook, traitsFromProfile, type Fused, type MatchTraits, type RankedList, type Signal } from "./match-rank";
import { catalogueConditions, hasRetail } from "./queries";
import { pictureQueryVector, queryVector } from "./query-vectors";
import { fitHint, sizeFit, type RoomSize } from "./room-fit";
import type { SizeLimits } from "./search-query";
import { productTrendScores } from "@/lib/trends/queries";
import { applyTrendTerm, trendChip, type TrendContext, type TrendScore } from "@/lib/trends/rules";

// The one product matcher. Find Similar, catalogue search, room schemes, inspiration to products and the project
// agent's Shop This Photo all call matchProducts. It finds candidates three ways, each with the studio's filters
// applied in the database:
//   image:   the product's own picture vectors closest to a picture (or to words, in the shared picture space)
//   text:    the look vectors (made from each product's profile) closest to a description
//   keyword: trigram word similarity against each product's stored search words
// and blends the three lists with reciprocal rank fusion (lib/catalogue/match-rank.ts), with a short reason per
// result. Before the product_knowledge migration is run, the image list is simply empty.

export type MatchFilters = {
  /** Only these product types (lib/catalogue/product-types.ts). */
  productTypes?: string[];
  /** Profile filters. Ignored until products are profiled. */
  category?: string | null;
  subType?: string | null;
  colourFamily?: string | null;
  material?: string | null;
  styleTag?: string | null;
  supplierId?: string | null;
  minCents?: number | null;
  maxCents?: number | null;
  size?: SizeLimits | null;
  /** Only products with an option the supplier shows as in stock. */
  inStock?: boolean;
  /** Leave out swatches, covers, spare parts and sets. */
  placeableOnly?: boolean;
  favouritesOnly?: boolean;
  excludeIds?: string[];
};

export type MatchInput = {
  /** Words: matched by meaning (text), in the picture space (image, unless a picture is given) and as keywords. */
  text?: string | null;
  /** A picture vector (lib/ai/embed-image.ts), such as a product's main picture or an inspiration image. */
  imageEmbedding?: number[] | null;
  /** A look vector (models.embedding), such as a product's look or an inspiration image's analysis. */
  textEmbedding?: number[] | null;
  filters?: MatchFilters;
  /** A room's floor: products that cannot fit, with a walkway in front, are left out. */
  roomSize?: RoomSize | null;
  /** The most a product may cost, in cents including GST. */
  budget?: { maxCents: number } | null;
  /** What is known about what is being matched, for the reasons. */
  source?: MatchTraits | null;
  /** Nudge products of this type up (by 15 percent) without filtering to it. */
  preferType?: string | null;
  limit?: number;
  weights?: Partial<Record<Signal, number>>;
  /** Extra conditions on products, for callers with their own filters (search). */
  where?: SQL;
  /** The picture vector came from words (models.imageEmbedding on text), so it counts for less than a real picture. */
  imageFromWords?: boolean;
  /** Set false to skip the keyword list, for example when words are only a description of a picture. */
  keyword?: boolean;
  /**
   * The approved Trend Brief, for callers picking for a project with trends switched on (lib/trends/queries.ts,
   * trendContextFor). Null or left out, the order is exactly as without trends. With it, a small trend term (at most
   * 10, 20 or 30 percent of each result's own score) reorders what the lists and filters already found.
   */
  trend?: TrendContext | null;
};

export type MatchResult = {
  productId: string;
  /** The fused score. Only meaningful for ordering within one call. */
  score: number;
  /** Where the product placed in each list it was found in, from 1. */
  ranks: Partial<Record<Signal, number>>;
  reason: string;
  /** Cosine distance between look vectors, when there was one to compare. 0 is the same, 1 unrelated. */
  lookDistance: number | null;
  /** Cosine distance between pictures (the closer of main picture and gallery average). */
  imageDistance: number | null;
  /** Only when a trend context was given: the On Trend chip and its reason, or null. Studio screens only. */
  trend?: { label: string; reason: string } | null;
};

/** How many of the nearest the vector index hands over before the filters. */
const POOL = 400;
/** How many candidates each list keeps. */
const PER_LIST = 150;
/** Fewer than this left after the filters, and every matching product is compared directly instead. */
const ENOUGH = 40;
/** Words in the picture space are a weaker sign than a picture, so the image list counts for half then (1 rather than 2). */
const WORDS_IN_PICTURE_WEIGHT = 0.5;

const vec = (v: number[]) => JSON.stringify(v);
const inStockSql = sql`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.retail_cents is not null and v.available)`;
const knowledgeHas = (cond: SQL) => sql`exists (select 1 from ${productKnowledge} k where k.product_id = ${products.id} and ${cond})`;

/** The conditions every list shares: the studio's current, priced products from active suppliers, and the filters. */
export function matchWhere(studioId: string, input: MatchInput, profiled: boolean): SQL {
  const f = input.filters ?? {};
  const { maxCents, longestMm } = matchLimits({ maxCents: f.maxCents, budgetCents: input.budget?.maxCents, room: input.roomSize });
  return and(
    catalogueConditions(studioId, { status: "current", supplierId: f.supplierId ?? undefined, minCents: f.minCents ?? null, maxCents, size: f.size ?? undefined, favouritesOnly: f.favouritesOnly }),
    eq(suppliers.active, true),
    hasRetail(),
    f.productTypes?.length ? inArray(products.productType, f.productTypes) : undefined,
    f.placeableOnly ? eq(products.placeable, true) : undefined,
    f.inStock ? inStockSql : undefined,
    f.excludeIds?.length ? notInArray(products.id, f.excludeIds) : undefined,
    // Neither side may be longer than the room's longest wall. The exact fit, with the walkway, is checked after.
    longestMm ? sql`(coalesce(${products.widthMm}, 0) <= ${longestMm} and coalesce(${products.depthMm}, 0) <= ${longestMm})` : undefined,
    // Profile filters, from the profile when products have one, otherwise from the supplier's own words.
    f.colourFamily ? (profiled ? knowledgeHas(sql`k.colour_family = ${f.colourFamily}`) : sql`${products.colour} ilike ${`%${f.colourFamily}%`}`) : undefined,
    f.material ? (profiled ? sql`(${knowledgeHas(sql`k.primary_material ilike ${`%${f.material}%`}`)} or ${products.materials} ilike ${`%${f.material}%`})` : sql`${products.materials} ilike ${`%${f.material}%`}`) : undefined,
    f.category && profiled ? knowledgeHas(sql`k.category = ${f.category}`) : undefined,
    f.subType && profiled ? knowledgeHas(sql`k.sub_type ilike ${`%${f.subType}%`}`) : undefined,
    f.styleTag ? sql`${f.styleTag.toLowerCase()} = any(${products.styleTags})` : undefined,
    input.where,
  )!;
}

type Listed = { id: string; distance: number | null };

/**
 * The nearest products to a vector, filters applied. The index hands over the POOL nearest in a few milliseconds and
 * the filters run on those. The planner would rather read every product than use the index once filters are added,
 * so the index is asked on its own, with plain table reads switched off for that one statement. When the filters
 * leave too few, every matching product is compared directly instead, so a narrow filter still gets a full list.
 */
async function nearestBy(studioId: string, where: SQL, kind: "look" | "image", vector: number[]): Promise<Listed[]> {
  const v = vec(vector);
  const distance =
    kind === "look"
      ? sql<number>`(${products.lookEmbedding} <=> ${v}::vector)`
      : sql<number>`least(${productKnowledge.imageEmbedding} <=> ${v}::vector, coalesce(${productKnowledge.galleryEmbedding} <=> ${v}::vector, 2))`;
  const towards = kind === "look" ? sql`${products.lookEmbedding} <=> ${v}::vector` : sql`${productKnowledge.imageEmbedding} <=> ${v}::vector`;
  const has = kind === "look" ? isNotNull(products.lookEmbedding) : isNotNull(productKnowledge.imageEmbedding);
  const select = (filter: SQL) => {
    const q = db.select({ id: products.id, distance: distance.mapWith(Number) }).from(products).innerJoin(suppliers, eq(products.supplierId, suppliers.id));
    return (kind === "image" ? q.innerJoin(productKnowledge, eq(productKnowledge.productId, products.id)) : q).where(and(filter, has)).orderBy(distance).limit(PER_LIST);
  };
  const pool =
    kind === "look"
      ? db.select({ id: products.id }).from(products).where(eq(products.studioId, studioId)).orderBy(towards).limit(POOL)
      : db.select({ id: productKnowledge.productId }).from(productKnowledge).where(eq(productKnowledge.studioId, studioId)).orderBy(towards).limit(POOL);
  const [, , , pooled] = await db.batch([
    db.execute(sql`set local hnsw.ef_search = ${sql.raw(String(POOL))}`),
    db.execute(sql`set local hnsw.iterative_scan = relaxed_order`),
    db.execute(sql`set local enable_seqscan = off`),
    select(and(where, inArray(products.id, pool))!),
  ]);
  const rows = pooled.length >= ENOUGH ? pooled : await select(where);
  return rows.sort((a, b) => Number(a.distance) - Number(b.distance) || (a.id < b.id ? -1 : 1));
}

/** Products whose stored search words are most like the words, by trigram word similarity (uses the trigram index). */
async function nearestByWords(where: SQL, text: string): Promise<Listed[]> {
  const q = text.trim().toLowerCase().slice(0, 200);
  if (q.replace(/[^\p{L}\d]/gu, "").length < 3) return [];
  const similarity = sql<number>`word_similarity(${q}, ${products.searchText})`;
  const [, rows] = await db.batch([
    db.execute(sql`set local pg_trgm.word_similarity_threshold = 0.35`),
    db
      .select({ id: products.id, similarity: similarity.mapWith(Number) })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(where, sql`${q} <% ${products.searchText}`))
      .orderBy(sql`${similarity} desc`, products.id)
      .limit(PER_LIST),
  ]);
  return rows.map((r) => ({ id: r.id, distance: 1 - Number(r.similarity) }));
}

/** Matches products to words, a picture vector, a look vector, or any mix, within the filters. See the top of this file. */
export async function matchProducts(studioId: string, input: MatchInput): Promise<{ results: MatchResult[]; signals: Signal[] }> {
  const limit = Math.max(1, Math.min(input.limit ?? 24, 300));
  const profiled = await knowledgeReady();
  const where = matchWhere(studioId, input, profiled);
  const text = input.text?.trim() || null;

  // Vectors not given are worked out from the words, from the saved vectors where possible.
  const [textVector, pictureVector] = await Promise.all([
    input.textEmbedding ?? (text ? queryVector(text) : Promise.resolve(null)),
    input.imageEmbedding ?? (profiled && text ? pictureQueryVector(text) : Promise.resolve(null)),
  ]);
  const pictureFromWords = Boolean(pictureVector) && (input.imageFromWords || !input.imageEmbedding);

  const pictureList = async (): Promise<Listed[]> => {
    if (!profiled || !pictureVector) return [];
    try {
      return await nearestBy(studioId, where, "image", pictureVector);
    } catch (error) {
      console.error("Picture matching failed", error instanceof Error ? error.message : error);
      return [];
    }
  };
  const [byImage, byText, byWords] = await Promise.all([
    pictureList(),
    textVector ? nearestBy(studioId, where, "look", textVector) : Promise.resolve([] as Listed[]),
    text && input.keyword !== false ? nearestByWords(where, text).catch(() => [] as Listed[]) : Promise.resolve([] as Listed[]),
  ]);

  const lists: RankedList[] = [
    { signal: "image", ids: byImage.map((r) => r.id) },
    { signal: "text", ids: byText.map((r) => r.id) },
    { signal: "keyword", ids: byWords.map((r) => r.id) },
  ];
  const signals = lists.filter((l) => l.ids.length).map((l) => l.signal);
  if (!signals.length) return { results: [], signals };

  const lookDistance = new Map(byText.map((r) => [r.id, r.distance]));
  const imageDistance = new Map(byImage.map((r) => [r.id, r.distance]));
  const ids = [...new Set([...byImage, ...byText, ...byWords].map((r) => r.id))];

  // What is needed for the reasons, the room fit and the type nudge.
  const details = await db
    .select({ id: products.id, name: products.name, productType: products.productType, colour: products.colour, materials: products.materials, styleTags: products.styleTags, lookDescription: products.lookDescription, widthMm: products.widthMm, depthMm: products.depthMm, heightMm: products.heightMm })
    .from(products)
    .where(and(eq(products.studioId, studioId), inArray(products.id, ids)));
  const byId = new Map(details.map((d) => [d.id, d]));

  const weights = { ...input.weights, ...(pictureFromWords ? { image: (input.weights?.image ?? DEFAULT_WEIGHTS.image) * WORDS_IN_PICTURE_WEIGHT } : {}) };
  let fused: Fused[] = fuseRanks(lists, { weights, boost: (id) => (input.preferType && byId.get(id)?.productType === input.preferType ? 1.15 : 1) });
  if (input.roomSize) {
    const room = input.roomSize;
    fused = fused.filter((f) => {
      const d = byId.get(f.id);
      return !d || sizeFit(d, room, fitHint({ productType: d.productType, name: d.name })) !== "too_big";
    });
  }
  // The trend term, only when the caller gave an approved brief. It reweights what is already here: a product the
  // filters, size or budget left out is never added. With no trend context nothing below changes at all.
  let trendScores: Map<string, TrendScore> | null = null;
  if (input.trend?.themes.length && fused.length) {
    trendScores = await productTrendScores(studioId, input.trend, fused.map((f) => f.id)).catch((error) => {
      console.error("Trend scoring failed", error instanceof Error ? error.message : error);
      return new Map<string, TrendScore>();
    });
    fused = applyTrendTerm(fused, new Map([...trendScores].map(([id, t]) => [id, t.score])), input.trend.cap, compareFused);
  }
  const top = fused.slice(0, limit);
  const knowledge = await knowledgeOf(studioId, top.map((f) => f.id));
  const results = top.flatMap((f) => {
    const d = byId.get(f.id);
    if (!d) return [];
    const profile = knowledge.get(f.id)?.profile;
    const traits = profile ? traitsFromProfile(profile, d.name) : traitsFromLook(d);
    const result: MatchResult = { productId: f.id, score: f.score, ranks: f.ranks, reason: matchReason(input.source ?? null, traits, f.ranks), lookDistance: lookDistance.get(f.id) ?? null, imageDistance: imageDistance.get(f.id) ?? null };
    if (trendScores) result.trend = trendChip(trendScores.get(f.id));
    return [result];
  });
  return { results, signals };
}

/** What is known about one product, as a source for matching: its vectors and traits. Null when it is not the studio's. */
export async function productAsSource(studioId: string, productId: string) {
  const [row] = await db
    .select({ id: products.id, name: products.name, productType: products.productType, colour: products.colour, materials: products.materials, styleTags: products.styleTags, lookDescription: products.lookDescription, look: products.lookEmbedding, text: products.embedding })
    .from(products)
    .where(and(eq(products.studioId, studioId), eq(products.id, productId)))
    .limit(1);
  if (!row) return null;
  const k = (await knowledgeOf(studioId, [productId])).get(productId);
  return {
    row,
    traits: k?.profile ? traitsFromProfile(k.profile, row.name) : traitsFromLook(row),
    textEmbedding: row.look ?? row.text ?? null,
    imageEmbedding: k?.galleryEmbedding ?? k?.imageEmbedding ?? null,
  };
}

/**
 * Shop This Photo, and any other "products like this picture": the picture is turned into a picture vector once and
 * matched picture to picture, plus by meaning and words when a description is given. The picture is not stored.
 */
export async function matchPicture(studioId: string, picture: Picture, opts: Omit<MatchInput, "imageEmbedding"> = {}) {
  const [imageEmbedding] = (await knowledgeReady()) ? (await embedPictures([picture])).vectors : [null];
  return { imageEmbedding: imageEmbedding ?? null, ...(await matchProducts(studioId, { ...opts, imageEmbedding: imageEmbedding ?? null, keyword: opts.keyword ?? false })) };
}
