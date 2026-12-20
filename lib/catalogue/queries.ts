import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, max, min, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { marginAtRetail, tradeCost } from "@/lib/pricing/trade";
import { fitScoreSql, fitsOnlySql } from "./room-context";
import type { RoomRanking } from "./room-fit";
import { matchFor, parseList, type FacetKind } from "./facets";
import { DEFAULT_PAGE_SIZE, hasSize, shapeWords, type AddedKey, type Shape, type SizeLimits, type SortKey } from "./search-query";
import { productClips } from "@/lib/db/schema";
import { priceSnapshots, pricingRules, productFavourites, products, productVariants, scrapeConfigs, scrapeRuns, supplierCredentials, suppliers } from "@/lib/db/schema";
import { WAITING_NOTE } from "@/lib/scraping/schedule";

// Every query takes the studio id and filters on it.

export function listSuppliers(studioId: string) {
  return db
    .select({ supplier: suppliers, productCount: count(products.id) })
    .from(suppliers)
    .leftJoin(products, eq(products.supplierId, suppliers.id))
    .where(eq(suppliers.studioId, studioId))
    .groupBy(suppliers.id)
    .orderBy(asc(suppliers.name));
}

export async function getSupplier(studioId: string, id: string) {
  const rows = await db.select().from(suppliers).where(and(eq(suppliers.studioId, studioId), eq(suppliers.id, id))).limit(1);
  return rows[0] ?? null;
}

export function listRules(studioId: string, supplierId: string) {
  return db
    .select()
    .from(pricingRules)
    .where(and(eq(pricingRules.studioId, studioId), eq(pricingRules.supplierId, supplierId)))
    .orderBy(asc(pricingRules.matchType), asc(pricingRules.matchValue));
}

export async function getScrapeConfig(studioId: string, supplierId: string) {
  const rows = await db.select().from(scrapeConfigs).where(and(eq(scrapeConfigs.studioId, studioId), eq(scrapeConfigs.supplierId, supplierId))).limit(1);
  return rows[0] ?? null;
}

// Says whether a login is saved, without ever reading it back.
export async function getCredentialSummary(studioId: string, supplierId: string) {
  const rows = await db
    .select({ loginUrl: supplierCredentials.loginUrl, updatedAt: supplierCredentials.updatedAt })
    .from(supplierCredentials)
    .where(and(eq(supplierCredentials.studioId, studioId), eq(supplierCredentials.supplierId, supplierId)))
    .limit(1);
  return rows[0] ?? null;
}

export function listRuns(studioId: string, supplierId: string, limit = 8) {
  return db
    .select()
    .from(scrapeRuns)
    .where(and(eq(scrapeRuns.studioId, studioId), eq(scrapeRuns.supplierId, supplierId)))
    .orderBy(desc(scrapeRuns.startedAt))
    .limit(limit);
}

// An import that has made no progress for a long time has stopped. Mark it failed so a new one can start. A run still
// waiting for a place in an update round has not started, so it is left alone (lib/scraping/updates.ts closes those).
export async function closeStalledRuns(studioId: string, supplierId: string) {
  await db
    .update(scrapeRuns)
    .set({ status: "failed", error: "This import stopped responding and was closed. Start it again.", finishedAt: new Date() })
    .where(and(eq(scrapeRuns.studioId, studioId), eq(scrapeRuns.supplierId, supplierId), inArray(scrapeRuns.status, ["queued", "running"]), sql`${scrapeRuns.error} is distinct from ${WAITING_NOTE}`, sql`${scrapeRuns.startedAt} < now() - interval '3 hours'`));
}

export async function hasActiveRun(studioId: string, supplierId: string) {
  await closeStalledRuns(studioId, supplierId);
  const rows = await db
    .select({ id: scrapeRuns.id })
    .from(scrapeRuns)
    .where(and(eq(scrapeRuns.studioId, studioId), eq(scrapeRuns.supplierId, supplierId), inArray(scrapeRuns.status, ["queued", "running"])))
    .limit(1);
  return rows.length > 0;
}

export const CATALOGUE_PAGE_SIZE = DEFAULT_PAGE_SIZE;

export type CatalogueFilter = {
  q?: string;
  supplierId?: string;
  productType?: string;
  status?: "current" | "discontinued";
  /** Colours from the address, comma separated: colour family keys (lib/catalogue/facets.ts) or custom text. Any one matches. */
  colour?: string;
  /** Materials, the same way. */
  material?: string;
  minCents?: number | null;
  maxCents?: number | null;
  /** With a price limit set, also keep Price on Application products, which have no price to compare. */
  includePoa?: boolean;
  /** A shape, matched on the name, look and style tags, and for round on a width close to the depth. */
  shape?: Shape | null;
  /** Size limits in millimetres. Products with no size on file are left out when any is set. */
  size?: SizeLimits | null;
  /** Only products the studio has starred. */
  favouritesOnly?: boolean;
  /** Only products added in this window. "import" means in their supplier's latest website import. */
  added?: AddedKey | null;
  /** Only products changed in the last seven days, more than a day after they were added. */
  updatedRecently?: boolean;
  sort?: SortKey;
  page?: number;
  /** Cards per page. */
  pageSize?: number;
  /** Searching for a room: Best Match puts what suits the room first, and Show Only What Fits leaves out the rest. */
  room?: RoomRanking | null;
};

const like = (term: string) => `%${term.replace(/[%_\\]/g, "\\$&")}%`;

// Per product figures from its options. They are stored on the product (lib/catalogue/rollups.ts), so a search reads
// plain columns. CATALOGUE_ROLLUPS=off reads them from the options table instead, as before the columns existed:
// for comparing the two, and as a way back if the stored figures were ever in doubt.
export const storedRollups = () => process.env.CATALOGUE_ROLLUPS !== "off";

// The lowest retail price across a product's options, which is the price the catalogue shows.
export const lowestRetail = () =>
  storedRollups() ? sql<number | null>`${products.minRetailCents}` : sql<number | null>`(select min(v.retail_cents) from ${productVariants} v where v.product_id = ${products.id})`;

// The lowest trade price given by the supplier across a product's options.
export const lowestTrade = () =>
  storedRollups() ? sql<number | null>`${products.minTradeCents}` : sql<number | null>`(select min(v.trade_cents) from ${productVariants} v where v.product_id = ${products.id})`;

// When a product last changed: its own details, or the price, stock or name of any of its options, whichever is later.
export const lastUpdated = () =>
  storedRollups()
    ? sql<Date>`greatest(${products.updatedAt}, coalesce(${products.variantsUpdatedAt}, ${products.updatedAt}))`
    : sql<Date>`greatest(${products.updatedAt}, coalesce((select max(v.updated_at) from ${productVariants} v where v.product_id = ${products.id}), ${products.updatedAt}))`;

// Products with a retail price on at least one option. Only these are offered by search.
export const hasRetail = () =>
  storedRollups() ? isNotNull(products.minRetailCents) : sql`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.retail_cents is not null)`;

/** A product code on one of the product's options contains this text. */
export const skuContains = (text: string) =>
  storedRollups() ? ilike(products.skuText, like(text)) : sql`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.sku ilike ${like(text)})`;

/** The word is in the product's name, brand, look, colour, materials or category. */
export const wordContains = (word: string) =>
  storedRollups()
    ? ilike(products.searchText, like(word))
    : or(ilike(products.name, like(word)), ilike(products.brand, like(word)), ilike(products.lookDescription, like(word)), ilike(products.colour, like(word)), ilike(products.materials, like(word)), ilike(products.category, like(word)));

// Days start in Brisbane time, like every other date in the studio.
const ADDED_SINCE: Record<AddedKey, SQL> = {
  today: sql`date_trunc('day', now() at time zone 'Australia/Brisbane') at time zone 'Australia/Brisbane'`,
  "7d": sql`now() - interval '7 days'`,
  "30d": sql`now() - interval '30 days'`,
  // The start of the latest import of the product's own supplier. A supplier never imported from its website matches nothing.
  import: sql`(select max(r.started_at) from ${scrapeRuns} r where r.supplier_id = ${products.supplierId})`,
};

// Filters shared by the plain list and smart search: supplier, type, colour, material, price range and current or discontinued.
export function catalogueConditions(studioId: string, filter: Omit<CatalogueFilter, "q" | "page" | "productType">) {
  return and(
    eq(products.studioId, studioId),
    filter.supplierId ? eq(products.supplierId, filter.supplierId) : undefined,
    filter.status === "discontinued" ? isNotNull(products.discontinuedAt) : isNull(products.discontinuedAt),
    facetCondition("colour", filter.colour),
    facetCondition("material", filter.material),
    priceCondition(filter),
    filter.shape ? shapeCondition(filter.shape) : undefined,
    filter.size ? sizeConditions(filter.size) : undefined,
    filter.added ? sql`${products.createdAt} >= ${ADDED_SINCE[filter.added]}` : undefined,
    filter.updatedRecently ? sql`(${lastUpdated()} >= now() - interval '7 days' and ${lastUpdated()} > ${products.createdAt} + interval '1 day')` : undefined,
    filter.favouritesOnly ? sql`exists (select 1 from ${productFavourites} f where f.product_id = ${products.id} and f.studio_id = ${studioId})` : undefined,
  );
}

const FACET_COLUMNS = { colour: products.colour, material: products.materials } as const;

/**
 * Colours or materials chosen in the filter. Any one chosen value matches. A colour family or known material matches
 * its words, whole words only, in the supplier's text. A custom value matches as plain text, as typed.
 */
export function facetCondition(kind: FacetKind, list: string | null | undefined) {
  const values = parseList(list);
  if (!values.length) return undefined;
  const column = FACET_COLUMNS[kind];
  return or(
    ...values.map((value) => {
      const m = matchFor(kind, value);
      return m.kind === "words" ? sql`${column} ~* ${m.pattern}` : ilike(column, like(m.text));
    }),
  );
}

/**
 * A price range on the lowest retail price. A Price on Application product ($0 or no price) has no price to compare,
 * so a range leaves it out, unless Include Price on Application is ticked.
 */
export function priceCondition(filter: Pick<CatalogueFilter, "minCents" | "maxCents" | "includePoa">) {
  if (filter.minCents == null && filter.maxCents == null) return undefined;
  const priced = and(
    sql`${lowestRetail()} > 0`,
    filter.minCents != null ? sql`${lowestRetail()} >= ${filter.minCents}` : undefined,
    filter.maxCents != null ? sql`${lowestRetail()} <= ${filter.maxCents}` : undefined,
  );
  return filter.includePoa ? or(priced, sql`coalesce(${lowestRetail()}, 0) <= 0`) : priced;
}

// A width within 3 percent of the depth reads as round, for products whose name and look never say so.
const ROUND_RATIO = 0.03;

/** Products of a shape: named in their name, look or style tags, and for round, also a width about equal to the depth. */
export function shapeCondition(shape: Shape) {
  const pattern = String.raw`\m(${shapeWords(shape).join("|")})\M`;
  return or(
    sql`${products.name} ~* ${pattern}`,
    sql`${products.lookDescription} ~* ${pattern}`,
    sql`array_to_string(${products.styleTags}, ' ') ~* ${pattern}`,
    shape === "round" ? sql`(${products.widthMm} > 0 and ${products.depthMm} > 0 and abs(${products.widthMm} - ${products.depthMm}) <= ${ROUND_RATIO}::numeric * greatest(${products.widthMm}, ${products.depthMm}))` : undefined,
  );
}

const SIZE_COLUMNS = { width: products.widthMm, depth: products.depthMm, height: products.heightMm } as const;

/** Size limits on a product's width, depth and height. A product with no size on file never matches a limit. */
export function sizeConditions(size: SizeLimits) {
  if (!hasSize(size)) return undefined;
  return and(
    ...(Object.keys(SIZE_COLUMNS) as (keyof typeof SIZE_COLUMNS)[]).flatMap((dim) => {
      const column = SIZE_COLUMNS[dim];
      const { min, max } = size[dim];
      return [min != null ? gte(column, min) : undefined, max != null ? lte(column, max) : undefined];
    }),
  );
}

/** How many products a size limit leaves out only because their size is not on file. */
export async function countWithoutSizes(studioId: string, filter: Omit<CatalogueFilter, "q" | "page">) {
  const size = filter.size;
  if (!size || !hasSize(size)) return 0;
  const missing = (Object.keys(SIZE_COLUMNS) as (keyof typeof SIZE_COLUMNS)[]).filter((d) => size[d].min != null || size[d].max != null).map((d) => isNull(SIZE_COLUMNS[d]));
  const [row] = await db
    .select({ n: count() })
    .from(products)
    .where(and(catalogueConditions(studioId, { ...filter, size: null }), filter.productType ? eq(products.productType, filter.productType) : undefined, or(...missing)));
  return Number(row?.n ?? 0);
}

const cardColumns = {
  id: products.id,
  name: products.name,
  brand: products.brand,
  category: products.category,
  productType: products.productType,
  imageUrl: products.imageUrl,
  imageBlobPathname: products.imageBlobPathname,
  // The thumbnail, its size and its loading preview (lib/catalogue/picture-src.ts).
  imageThumbPathname: products.imageThumbPathname,
  imageWidth: products.imageWidth,
  imageHeight: products.imageHeight,
  imageBlur: products.imageBlur,
  imageColour: products.imageColour,
  supplierId: products.supplierId,
  supplierName: suppliers.name,
  supplierDiscountBps: suppliers.defaultDiscountBps,
  discontinuedAt: products.discontinuedAt,
  widthMm: products.widthMm,
  depthMm: products.depthMm,
  heightMm: products.heightMm,
  source: products.source,
  createdAt: products.createdAt,
  lastSeenAt: products.lastSeenAt,
  // Starred by the product's studio. Read with the card so the page needs no second query for the hearts.
  favourite: sql<boolean>`exists (select 1 from ${productFavourites} f where f.product_id = ${products.id} and f.studio_id = ${products.studioId})`.mapWith(Boolean),
};

// What a catalogue card shows, with the price range read from the figures stored on each product.
export function loadProductCards(where: SQL | undefined) {
  if (!storedRollups()) return loadProductCardsFromOptions(where);
  return db
    .select({
      ...cardColumns,
      // The later of the product's own last change and the last change to any of its options.
      updatedAt: sql<Date>`greatest(${products.updatedAt}, coalesce(${products.variantsUpdatedAt}, ${products.updatedAt}))`.mapWith(products.updatedAt),
      minRetailCents: products.minRetailCents,
      maxRetailCents: products.maxRetailCents,
      minTradeCents: products.minTradeCents,
      variantCount: products.variantCount,
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(where);
}

// The same cards, with the price range worked out from the options themselves.
function loadProductCardsFromOptions(where: SQL | undefined) {
  return db
    .select({
      ...cardColumns,
      updatedAt: sql<Date>`greatest(${products.updatedAt}, coalesce(max(${productVariants.updatedAt}), ${products.updatedAt}))`.mapWith(products.updatedAt),
      minRetailCents: min(productVariants.retailCents),
      maxRetailCents: max(productVariants.retailCents),
      minTradeCents: min(productVariants.tradeCents),
      variantCount: count(productVariants.id),
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .leftJoin(productVariants, eq(productVariants.productId, products.id))
    .where(where)
    .groupBy(products.id, suppliers.id);
}

export type ProductCard = Awaited<ReturnType<typeof loadProductCards>>[number];

export async function listProducts(studioId: string, filter: CatalogueFilter) {
  const term = filter.q?.trim();
  const where = and(
    catalogueConditions(studioId, filter),
    filter.productType ? eq(products.productType, filter.productType) : undefined,
    term
      ? or(
          ilike(products.name, like(term)),
          ilike(products.brand, like(term)),
          skuContains(term),
        )
      : undefined,
    filter.room?.fitsOnly ? fitsOnlySql(filter.room) : undefined,
  );
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = filter.pageSize ?? CATALOGUE_PAGE_SIZE;
  const sort = filter.sort ?? "best";
  const from = () => db.select({ id: products.id }).from(products).innerJoin(suppliers, eq(products.supplierId, suppliers.id)).where(where);
  // The page of ids is found first, from the products alone, so only one page of cards is ever joined to its options.
  const order: Record<Exclude<SortKey, "margin">, SQL[]> = {
    // For a room, what suits it comes first. Otherwise Best Match has nothing to go on without words.
    best: filter.room ? [sql`${fitScoreSql(filter.room)} desc`] : [],
    newest: [desc(products.createdAt)],
    updated: [sql`${lastUpdated()} desc`],
    price_asc: [sql`${lowestRetail()} asc nulls last`],
    price_desc: [sql`${lowestRetail()} desc nulls last`],
    name: [],
    supplier: [asc(suppliers.name)],
  };
  const [ids, [{ total }]] = await Promise.all([
    sort === "margin"
      ? idsByMargin(studioId, where, page, pageSize)
      : from()
          .orderBy(...order[sort], asc(products.name), asc(products.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize)
          .then((rows) => rows.map((r) => r.id)),
    db.select({ total: count() }).from(products).where(where),
  ]);
  const rows = ids.length ? await loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids))) : [];
  const position = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** What the studio keeps on a product sold at its lowest retail price, in basis points, by the same rules as the cards. */
export function marginBpsOf(p: { minRetailCents: number | null; minTradeCents: number | null; brand: string | null; category: string | null; supplierId: string; supplierDiscountBps: number }, rules: Awaited<ReturnType<typeof allRules>>) {
  const cost = tradeCost({ retailCents: p.minRetailCents == null ? null : Number(p.minRetailCents), tradeCents: p.minTradeCents == null ? null : Number(p.minTradeCents), brand: p.brand, category: p.category, supplierDiscountBps: p.supplierDiscountBps, rules: rules.filter((r) => r.supplierId === p.supplierId) });
  return marginAtRetail(p.minRetailCents == null ? null : Number(p.minRetailCents), cost.costCents)?.marginBps ?? null;
}

// Margin depends on the discount rules, which are worked out in code. So a few plain columns are read for every
// matching product, the margin is worked out for each, and one page of ids is returned. Products with no price go last.
async function idsByMargin(studioId: string, where: SQL | undefined, page: number, pageSize: number) {
  const [light, rules] = await Promise.all([
    db
      .select({ id: products.id, name: products.name, brand: products.brand, category: products.category, supplierId: products.supplierId, supplierDiscountBps: suppliers.defaultDiscountBps, minRetailCents: lowestRetail(), minTradeCents: lowestTrade() })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(where),
    allRules(studioId),
  ]);
  return light
    .map((p) => ({ id: p.id, name: p.name, margin: marginBpsOf(p, rules) }))
    .sort((a, b) => (a.margin == null ? (b.margin == null ? 0 : 1) : b.margin == null ? -1 : b.margin - a.margin) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice((page - 1) * pageSize, page * pageSize)
    .map((p) => p.id);
}

// The product types the catalogue holds, as described from the photos, for the filter.
export async function listProductTypes(studioId: string) {
  const rows = await db.selectDistinct({ type: products.productType }).from(products).where(and(eq(products.studioId, studioId), isNotNull(products.productType)));
  return rows.map((r) => r.type!).filter(Boolean);
}

export async function allRules(studioId: string) {
  return db.select().from(pricingRules).where(eq(pricingRules.studioId, studioId));
}

export async function getProduct(studioId: string, id: string) {
  const rows = await db
    .select({ product: products, supplier: suppliers })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(products.studioId, studioId), eq(products.id, id)))
    .limit(1);
  if (!rows[0]) return null;
  const variants = await db.select().from(productVariants).where(and(eq(productVariants.studioId, studioId), eq(productVariants.productId, id))).orderBy(asc(productVariants.name));
  const history = variants.length
    ? await db
        .select()
        .from(priceSnapshots)
        .where(and(eq(priceSnapshots.studioId, studioId), inArray(priceSnapshots.variantId, variants.map((v) => v.id))))
        .orderBy(desc(priceSnapshots.capturedAt))
        .limit(40)
    : [];
  return { ...rows[0], variants, history };
}

export async function countSupplierProducts(studioId: string, supplierId: string) {
  const [row] = await db.select({ n: count() }).from(products).where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId)));
  return Number(row?.n ?? 0);
}

// What the catalogue's search box suggests while typing: types with counts, suppliers, brands, colours,
// materials, the closest product names with what their rows show, and how many products the words find. Current
// products only. Cheap text matches, no AI, and every query goes in one batch: a single trip to the database.
export async function catalogueSuggestionData(studioId: string, query: string, only?: "colour" | "material") {
  const term = like(query);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  const current = and(eq(products.studioId, studioId), isNull(products.discontinuedAt));
  const colourQuery = db.select({ value: products.colour, n: count() }).from(products).where(and(current, ilike(products.colour, term))).groupBy(products.colour).orderBy(desc(count())).limit(60);
  const materialQuery = db.select({ value: products.materials, n: count() }).from(products).where(and(current, ilike(products.materials, term))).groupBy(products.materials).orderBy(desc(count())).limit(60);
  const values = (rows: { value: string | null; n: number }[]) => rows.filter((r): r is { value: string; n: number } => Boolean(r.value));
  if (only) {
    const [rows] = await db.batch([only === "colour" ? colourQuery : materialQuery]);
    return { types: [], suppliers: [], brands: [], colours: only === "colour" ? values(rows) : [], materials: only === "material" ? values(rows) : [], products: [], total: 0 };
  }
  const wordsMatch = words.length ? and(...words.map((w) => wordContains(w))) : undefined;
  const [types, supplierRows, brands, colours, materials, productRows, [found]] = await db.batch([
    db.select({ type: products.productType, n: count() }).from(products).where(and(current, isNotNull(products.productType))).groupBy(products.productType),
    db
      .select({ id: suppliers.id, name: suppliers.name, n: count(products.id) })
      .from(suppliers)
      .leftJoin(products, and(eq(products.supplierId, suppliers.id), isNull(products.discontinuedAt)))
      .where(and(eq(suppliers.studioId, studioId), ilike(suppliers.name, term)))
      .groupBy(suppliers.id)
      .limit(20),
    db.select({ value: products.brand, n: count() }).from(products).where(and(current, ilike(products.brand, term))).groupBy(products.brand).orderBy(desc(count())).limit(20),
    colourQuery,
    materialQuery,
    // Twice the rows shown, so the same product from two suppliers can be folded into one row and still leave five.
    db
      .select({
        id: products.id,
        name: products.name,
        imageUrl: products.imageUrl,
        imageBlobPathname: products.imageBlobPathname,
        imageThumbPathname: products.imageThumbPathname,
        imageWidth: products.imageWidth,
        imageHeight: products.imageHeight,
        imageBlur: products.imageBlur,
        imageColour: products.imageColour,
        supplierId: products.supplierId,
        supplierName: suppliers.name,
        supplierDiscountBps: suppliers.defaultDiscountBps,
        supplierLeadDays: suppliers.leadTimeDays,
        notedLeadTime: productClips.leadTime,
        price: lowestRetail(),
        minTradeCents: lowestTrade(),
        brand: products.brand,
        category: products.category,
        productType: products.productType,
        colour: products.colour,
        materials: products.materials,
        widthMm: products.widthMm,
        depthMm: products.depthMm,
        heightMm: products.heightMm,
        discontinued: sql<boolean>`${products.discontinuedAt} is not null`.mapWith(Boolean),
        available: sql<boolean>`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.available)`.mapWith(Boolean),
      })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .leftJoin(productClips, eq(productClips.productId, products.id))
      .where(
        and(
          current,
          or(
            and(...words.map((w) => ilike(products.name, like(w)))),
            skuContains(query),
          ),
        ),
      )
      .orderBy(sql`nullif(strpos(lower(${products.name}), ${query.toLowerCase()}), 0) asc nulls last`, asc(sql`length(${products.name})`), asc(products.name))
      .limit(10),
    // How many products the words find by text, for See All.
    db
      .select({ n: count() })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(current, eq(suppliers.active, true), hasRetail(), or(wordsMatch, skuContains(query)))),
  ]);
  return {
    types: types.filter((r): r is { type: string; n: number } => Boolean(r.type)),
    suppliers: supplierRows,
    brands: values(brands),
    colours: values(colours),
    materials: values(materials),
    products: productRows,
    total: Number(found?.n ?? 0),
  };
}
