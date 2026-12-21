import "server-only";
import { and, asc, cosineDistance, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { productTypeName } from "./product-types";
import { allRules, CATALOGUE_PAGE_SIZE, catalogueConditions, hasRetail, lastUpdated, loadProductCards, lowestRetail, lowestTrade, marginBpsOf, skuContains, wordContains, type CatalogueFilter, type ProductCard } from "./queries";
import { knowledgeReady } from "./knowledge";
import { matchProducts, productAsSource } from "./match";
import { embedQuery, knownPictureQueryVector, knownQueryVector, pictureQueryVector, queryVector } from "./query-vectors";
import { logTimings, startTimings, timed, type Timings } from "./timing";
import { forRoom } from "./room-fit";
import { combinePriceLimits, combineSizeLimits, noSize, parseSearchQuery, rankResults, sortResults, wantsLookMatch, type ParsedQuery, type Shape, type SizeLimits } from "./search-query";
import { safeError } from "@/lib/log/safe-error";

// Smart search for the catalogue and the command palette. A search like "oat boucle armchair under 2k" is read
// into a price limit, a product type and the words left over. The words are matched by meaning against each
// product's look (from its photo) and by plain text against its name, brand and description, and the two are blended.
//
// The words are matched by text straight away. Matching by meaning needs the words' vector, which can take up to a
// second to fetch the first time, so the catalogue shows the text matches first and blends in the look-alikes when
// the vector arrives (startSearch). Short words and product codes are matched by text alone.

const like = (term: string) => `%${term.replace(/[%_\\]/g, "\\$&")}%`;

// How many products each half of the search reads before ranking.
const TEXT_CANDIDATES = 500;
const LOOK_CANDIDATES = 120;

export type SmartSearchResult = { rows: ProductCard[]; total: number; page: number; pages: number; parsed: ParsedQuery; minCents: number | null; maxCents: number | null; shape: Shape | null; size: SizeLimits };

type SearchPlan = ReturnType<typeof planSearch>;

/** Reads the words and filters into what the queries need. No database work. */
export function planSearch(studioId: string, filter: CatalogueFilter & { q: string }, defaultPageSize = CATALOGUE_PAGE_SIZE) {
  const pageSize = filter.pageSize ?? defaultPageSize;
  const parsed = parseSearchQuery(filter.q);
  const { minCents, maxCents } = combinePriceLimits(parsed, { minCents: filter.minCents ?? null, maxCents: filter.maxCents ?? null });
  // Sizes typed in the words and in the size fields both apply. A shape chosen in the filter wins over one in the words.
  const size = combineSizeLimits(parsed.size, filter.size ?? noSize());
  const shape = filter.shape ?? parsed.shape;
  // A type chosen in the filter wins over one named in the words.
  const types = filter.productType ? [filter.productType] : parsed.types;
  const page = Math.max(1, filter.page ?? 1);
  return { studioId, filter, pageSize, parsed, minCents, maxCents, size, shape, types, page, sort: filter.sort ?? "best", look: wantsLookMatch(parsed) };
}

/** The filters a search applies before any words: the filter bar, plus prices, sizes, a shape and types read from the words. */
export function searchBase(plan: Pick<SearchPlan, "studioId" | "filter" | "minCents" | "maxCents" | "shape" | "size" | "types">) {
  const { studioId, filter, minCents, maxCents, size, shape, types } = plan;
  return and(
    catalogueConditions(studioId, { ...filter, minCents, maxCents, shape, size }),
    eq(suppliers.active, true),
    hasRetail(),
    // Products not yet described from their photo are matched on their name or category instead.
    types.length
      ? or(
          inArray(products.productType, types),
          ...types.flatMap((t) => [ilike(products.name, like(productTypeName(t))), ilike(products.category, like(productTypeName(t)))]),
        )
      : undefined,
  );
}

/** The words of a search as text: every word, or the whole search as a product code. */
export function searchText(parsed: ParsedQuery) {
  const skuMatch = parsed.raw.length >= 2 ? skuContains(parsed.raw) : sql<boolean>`false`;
  const wordMatch = parsed.words.length ? and(...parsed.words.map(wordContains)) : undefined;
  return { skuMatch, wordMatch, where: parsed.words.length ? or(wordMatch, skuMatch) : undefined };
}

/** Finds, ranks and loads one page of products, by text alone or with the words' vector as well. */
export async function runSearch(plan: SearchPlan, vector: number[] | null, timings?: Timings | null, pictureVector: number[] | null = null): Promise<SmartSearchResult> {
  const { studioId, filter, parsed, minCents, maxCents, size, shape, types, page, pageSize, sort } = plan;
  const base = searchBase(plan);
  const { skuMatch, where: textWhere } = searchText(parsed);

  const distance = vector ? sql<number | null>`${cosineDistance(products.lookEmbedding, vector)}` : sql<number | null>`null::float8`;
  const fields = {
    id: products.id,
    name: products.name,
    brand: products.brand,
    lookDescription: products.lookDescription,
    colour: products.colour,
    materials: products.materials,
    category: products.category,
    skuMatch: sql<boolean>`${skuMatch}`,
    distance,
    typeMatch: types.length ? sql<boolean>`coalesce(${inArray(products.productType, types)}, false)` : sql<boolean>`false`,
    price: lowestRetail(),
    createdAt: products.createdAt,
    // For the other sort orders.
    updatedAt: lastUpdated(),
    supplierName: suppliers.name,
    supplierId: products.supplierId,
    supplierDiscountBps: suppliers.defaultDiscountBps,
    minTradeCents: lowestTrade(),
    // For searching for a room.
    productType: products.productType,
    widthMm: products.widthMm,
    depthMm: products.depthMm,
    heightMm: products.heightMm,
  };
  const select = (where: SQL | undefined, limit: number, byLook: boolean) =>
    db
      .select(fields)
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(where)
      // Products of the named type are read first, so a broad search like "bed" never cuts off the beds.
      .orderBy(...(types.length ? [sql`${fields.typeMatch} desc`] : []), ...(byLook ? [sql`${distance} asc nulls last`] : []), asc(products.name), asc(products.id))
      .limit(limit);

  // The closest looks, through the one product matcher (lib/catalogue/match.ts): by the look made from each product's
  // profile and, once products have picture vectors, by their pictures against the words in the shared picture space,
  // blended. The search's own filters apply to both. The ranking below then blends these with the text matches,
  // using each product's look distance as before.
  const nearest = async () => {
    if (!vector) return [];
    const { results } = await matchProducts(studioId, { textEmbedding: vector, imageEmbedding: pictureVector, imageFromWords: true, where: base, keyword: false, preferType: types[0] ?? null, limit: LOOK_CANDIDATES });
    if (!results.length) return [];
    const order = new Map(results.map((r, i) => [r.productId, i]));
    const rows = await db.select(fields).from(products).innerJoin(suppliers, eq(products.supplierId, suppliers.id)).where(inArray(products.id, [...order.keys()]));
    // With a type named, the products of that type come first, as the ranking expects.
    return rows.sort((a, b) => (types.length ? Number(Boolean(b.typeMatch)) - Number(Boolean(a.typeMatch)) : 0) || order.get(a.id)! - order.get(b.id)!);
  };

  const [byText, byLook] = await Promise.all([
    timed(timings, "text", () => select(and(base, textWhere), TEXT_CANDIDATES, Boolean(vector)), (r) => `${r.length} rows`),
    vector ? timed(timings, "look", nearest, (r) => `${r.length} rows`) : Promise.resolve([]),
  ]);

  const merged = new Map<string, (typeof byText)[number]>();
  for (const row of [...byText, ...byLook]) merged.set(row.id, { ...row, skuMatch: Boolean(row.skuMatch), typeMatch: Boolean(row.typeMatch), price: row.price == null ? null : Number(row.price), distance: row.distance == null ? null : Number(row.distance) });
  // Margin follows the discount rules, so it is worked out here for the products found, by the same sums as the cards.
  const rules = sort === "margin" ? await allRules(studioId) : [];
  const scored = forRoom(rankResults([...merged.values()], parsed.words, parsed.words.join(" ")), filter.room ?? null, sort === "best");
  const ranked = sortResults(sort === "margin" ? scored.map((r) => ({ ...r, marginBps: marginBpsOf({ ...r, minRetailCents: r.price }, rules) })) : scored, sort);

  const total = ranked.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const ids = ranked.slice((page - 1) * pageSize, page * pageSize).map((r) => r.id);
  const cards = ids.length ? await timed(timings, "cards", () => loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids)))) : [];
  const order = new Map(ids.map((id, i) => [id, i]));
  cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return { rows: cards, total, page, pages, parsed, minCents, maxCents, shape, size };
}

export type StartedSearch = {
  /** Text matches, or the full blend when the words' vector was already known. */
  first: SmartSearchResult;
  /** The blend with look-alikes, on its way while the words' vector is fetched. Null when first is already final. */
  blended: Promise<SmartSearchResult | null> | null;
};

/**
 * Starts a search so the first results never wait for the embedding model. A vector already known (from memory or
 * the saved table) is used straight away and the results are final. Otherwise the text matches come back now and
 * the vector is fetched alongside, and blended resolves with the full results once it arrives.
 */
export async function startSearch(studioId: string, filter: CatalogueFilter & { q: string }): Promise<StartedSearch> {
  const plan = planSearch(studioId, filter);
  const timings = startTimings(JSON.stringify(plan.parsed.semantic || plan.parsed.raw));
  const known = plan.look ? await timed(timings, "vector lookup", () => knownQueryVector(plan.parsed.semantic), (k) => k?.from ?? "not saved") : null;
  // The words in the picture space, once products have picture vectors. A saved one is used straight away; otherwise
  // it is fetched alongside the look vector, or in the background for next time when the look vector is already known.
  const pictures = plan.look && (await knowledgeReady());
  if (known || !plan.look) {
    const savedPicture = pictures ? await knownPictureQueryVector(plan.parsed.semantic) : null;
    if (pictures && !savedPicture) void pictureQueryVector(plan.parsed.semantic);
    const first = await runSearch(plan, known?.vector ?? null, timings, savedPicture);
    logTimings(timings, plan.look ? "(one pass)" : "(text only)");
    return { first, blended: null };
  }
  // Fetching the vector starts before the text query, so the two overlap.
  const embedding = timed(timings, "embed", () => embedQuery(plan.parsed.semantic), (v) => (v ? "model" : "failed"));
  const picture = pictures ? pictureQueryVector(plan.parsed.semantic) : Promise.resolve(null);
  const first = await runSearch(plan, null, timings);
  logTimings(timings, "(text first)");
  const later = startTimings(`${JSON.stringify(plan.parsed.semantic)} blend`);
  const blended = embedding
    .then(async (vector) => (vector ? runSearch(plan, vector, later, await picture) : null))
    .then((result) => {
      logTimings(later);
      return result;
    })
    .catch((error) => {
      console.error("Blending look-alike matches failed", safeError(error));
      return null;
    });
  return { first, blended };
}

/** The whole search in one go, for callers that show it once: the command palette and the assistant. */
export async function smartSearch(studioId: string, filter: CatalogueFilter & { q: string }, defaultPageSize = CATALOGUE_PAGE_SIZE): Promise<SmartSearchResult> {
  const plan = planSearch(studioId, filter, defaultPageSize);
  const timings = startTimings(JSON.stringify(plan.parsed.semantic || plan.parsed.raw));
  const [vector, picture] = plan.look
    ? await Promise.all([timed(timings, "vector", () => queryVector(plan.parsed.semantic)), knowledgeReady().then((ready) => (ready ? pictureQueryVector(plan.parsed.semantic) : null))])
    : [null, null];
  const result = await runSearch(plan, vector, timings, picture);
  logTimings(timings);
  return result;
}

// The products that look most like this one, through the one product matcher: picture to picture and by look.
export async function moreLikeThis(studioId: string, productId: string, limit = 8): Promise<ProductCard[]> {
  const self = await productAsSource(studioId, productId);
  if (!self?.row.look) return [];
  const { results } = await matchProducts(studioId, { textEmbedding: self.row.look, imageEmbedding: self.imageEmbedding, filters: { excludeIds: [productId] }, source: self.traits, limit });
  if (!results.length) return [];
  const ids = results.map((r) => r.productId);
  const cards = await loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids)));
  const order = new Map(ids.map((id, i) => [id, i]));
  return cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}
