import "server-only";
import { and, asc, cosineDistance, eq, ilike, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { productTypeName } from "./product-types";
import { allRules, CATALOGUE_PAGE_SIZE, catalogueConditions, hasRetail, lastUpdated, loadProductCards, lowestRetail, lowestTrade, marginBpsOf, skuContains, wordContains, type CatalogueFilter, type ProductCard } from "./queries";
import { embedQuery, knownQueryVector, queryVector } from "./query-vectors";
import { logTimings, startTimings, timed, type Timings } from "./timing";
import { forRoom } from "./room-fit";
import { combinePriceLimits, combineSizeLimits, noSize, parseSearchQuery, rankResults, sortResults, wantsLookMatch, type ParsedQuery, type Shape, type SizeLimits } from "./search-query";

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
// How many of the nearest looks the vector index hands over before the filters are applied.
const LOOK_POOL = 400;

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

/** Finds, ranks and loads one page of products, by text alone or with the words' vector as well. */
export async function runSearch(plan: SearchPlan, vector: number[] | null, timings?: Timings | null): Promise<SmartSearchResult> {
  const { studioId, filter, parsed, minCents, maxCents, size, shape, types, page, pageSize, sort } = plan;
  const base = and(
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

  const skuMatch = parsed.raw.length >= 2 ? skuContains(parsed.raw) : sql<boolean>`false`;
  const wordMatch = parsed.words.length ? and(...parsed.words.map(wordContains)) : undefined;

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

  // The closest looks, by distance alone. The vector index finds the LOOK_POOL nearest products in a few
  // milliseconds, and the filters are applied to those. The planner would rather read every product than use the
  // index once filters are added, so the index is asked on its own, with plain table reads switched off for that
  // one statement. When the filters leave fewer than LOOK_CANDIDATES of the pool, every matching product is
  // compared instead, so a narrow filter still gets its full list. With a type named, the products of that type
  // come first and the rest fill up to the same number, as the ranking expects.
  const nearest = async () => {
    if (!vector) return [];
    const look = and(base, isNotNull(products.lookEmbedding));
    const towards = sql`${products.lookEmbedding} <=> ${JSON.stringify(vector)}::vector`;
    const near = (where: SQL | undefined) => db.select(fields).from(products).innerJoin(suppliers, eq(products.supplierId, suppliers.id)).where(where).orderBy(towards).limit(LOOK_CANDIDATES);
    const pool = db.select({ id: products.id }).from(products).orderBy(towards).limit(LOOK_POOL);
    const viaIndex = async (where: SQL | undefined) => {
      const [, , , rows] = await db.batch([
        db.execute(sql`set local hnsw.ef_search = ${sql.raw(String(LOOK_POOL))}`),
        db.execute(sql`set local hnsw.iterative_scan = relaxed_order`),
        db.execute(sql`set local enable_seqscan = off`),
        near(and(where, inArray(products.id, pool))),
      ]);
      return rows.length >= LOOK_CANDIDATES ? rows : near(where);
    };
    // The index may hand back near neighbours slightly out of order, so they are put in order here.
    const inOrder = <T extends { distance: number | null; name: string; id: string }>(rows: T[]) =>
      rows.sort((a, b) => Number(a.distance) - Number(b.distance) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (!types.length) return inOrder(await viaIndex(look));
    const typed = sql`coalesce(${inArray(products.productType, types)}, false)`;
    // A named type already narrows the search to that type and to products whose name or category says it, a short
    // list either way, so both halves compare every product directly.
    const [first, rest] = await Promise.all([near(and(look, typed)), near(and(look, sql`not ${typed}`))]);
    return [...inOrder(first), ...inOrder(rest)].slice(0, LOOK_CANDIDATES);
  };

  const [byText, byLook] = await Promise.all([
    timed(timings, "text", () => select(and(base, parsed.words.length ? or(wordMatch, skuMatch) : undefined), TEXT_CANDIDATES, Boolean(vector)), (r) => `${r.length} rows`),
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
  if (known || !plan.look) {
    const first = await runSearch(plan, known?.vector ?? null, timings);
    logTimings(timings, plan.look ? "(one pass)" : "(text only)");
    return { first, blended: null };
  }
  // Fetching the vector starts before the text query, so the two overlap.
  const embedding = timed(timings, "embed", () => embedQuery(plan.parsed.semantic), (v) => (v ? "model" : "failed"));
  const first = await runSearch(plan, null, timings);
  logTimings(timings, "(text first)");
  const later = startTimings(`${JSON.stringify(plan.parsed.semantic)} blend`);
  const blended = embedding
    .then((vector) => (vector ? runSearch(plan, vector, later) : null))
    .then((result) => {
      logTimings(later);
      return result;
    })
    .catch((error) => {
      console.error("Blending look-alike matches failed", error instanceof Error ? error.message : error);
      return null;
    });
  return { first, blended };
}

/** The whole search in one go, for callers that show it once: the command palette and the assistant. */
export async function smartSearch(studioId: string, filter: CatalogueFilter & { q: string }, defaultPageSize = CATALOGUE_PAGE_SIZE): Promise<SmartSearchResult> {
  const plan = planSearch(studioId, filter, defaultPageSize);
  const timings = startTimings(JSON.stringify(plan.parsed.semantic || plan.parsed.raw));
  const vector = plan.look ? await timed(timings, "vector", () => queryVector(plan.parsed.semantic)) : null;
  const result = await runSearch(plan, vector, timings);
  logTimings(timings);
  return result;
}

// The products that look most like this one, by the vector made from their photos.
export async function moreLikeThis(studioId: string, productId: string, limit = 8): Promise<ProductCard[]> {
  const [self] = await db
    .select({ vector: products.lookEmbedding })
    .from(products)
    .where(and(eq(products.studioId, studioId), eq(products.id, productId)))
    .limit(1);
  if (!self?.vector) return [];
  const distance = cosineDistance(products.lookEmbedding, self.vector);
  const near = await db
    .select({ id: products.id })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(
      and(
        catalogueConditions(studioId, { status: "current" }),
        eq(suppliers.active, true),
        ne(products.id, productId),
        isNotNull(products.lookEmbedding),
        hasRetail(),
      ),
    )
    .orderBy(sql`${distance} asc`, asc(products.name))
    .limit(limit);
  if (!near.length) return [];
  const ids = near.map((r) => r.id);
  const cards = await loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids)));
  const order = new Map(ids.map((id, i) => [id, i]));
  return cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}
