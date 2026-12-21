import "server-only";
import { and, asc, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productGalleries, productImages, products, scrapeConfigs } from "@/lib/db/schema";
import { FetchStatusError } from "@/lib/net/safe-fetch";
import { productPagePictures } from "@/lib/scraping/page-pictures";
import { parseShopifyProducts, SHOPIFY_PAGE_SIZE, shopifyFeedUrl } from "@/lib/scraping/shopify";
import { allowedByRobots, fetchSupplierPage, loadRobots } from "@/lib/scraping/supplier-fetch";
import { galleriesReady, syncGalleries } from "./gallery";
import type { FeedPageResult, PagesBatchResult } from "./gallery-backfill-driver";
import { isTurnedAway, looksLikeChallenge, OWN_HOST_GAP_MS } from "./picture-pace";
import { safeError } from "@/lib/log/safe-error";

// The work behind Get All Pictures (gallery-backfill-driver.ts has the order and stopping rules). Imports skip
// products that have not changed, so without this the products already in the catalogue would never get their
// gallery. Only the lists of picture addresses are read here; the ingest pipeline then copies the pictures.
// Requests name our crawler, honour robots.txt and never use a proxy, whatever the supplier's import settings say.

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const robotsCache = new Map<string, { text: string | null; at: number }>();

/** A site's robots.txt, read at most once every ten minutes. Null when it cannot be read: nothing is fetched then. */
async function robotsFor(url: string): Promise<string | null> {
  const origin = new URL(url).origin;
  const cached = robotsCache.get(origin);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.text;
  const text = await loadRobots(origin, false).catch(() => null);
  robotsCache.set(origin, { text, at: Date.now() });
  return text;
}

const turnedAwayText = (status: number) => `the supplier's site answered ${status}, so it is left alone for now. Try again tomorrow.`;
const CHALLENGE_TEXT = "the supplier's site asked for a bot check, so it is left alone. Pictures still come in with each import.";

/** The supplier's start pages, from its import settings. None before importing is set up. */
export async function backfillStartUrls(studioId: string, supplierId: string): Promise<string[]> {
  if (!(await galleriesReady())) return [];
  const [config] = await db.select({ startUrls: scrapeConfigs.startUrls }).from(scrapeConfigs).where(and(eq(scrapeConfigs.studioId, studioId), eq(scrapeConfigs.supplierId, supplierId))).limit(1);
  return config?.startUrls ?? [];
}

/**
 * Reads one page of a Shopify feed and saves the full picture list of every product on it that is already in the
 * catalogue. Nothing else about the product is touched. `feed` is false when there is no feed to read.
 */
export async function backfillFeedPage(studioId: string, supplierId: string, startUrl: string, page: number): Promise<FeedPageResult> {
  const none: FeedPageResult = { feed: false, products: 0, read: 0, changed: 0, more: false, stopped: null };
  const url = shopifyFeedUrl(startUrl, page);
  const rules = await robotsFor(url);
  if (rules === null || !allowedByRobots(rules, url)) return none;
  let found: ReturnType<typeof parseShopifyProducts>;
  try {
    const response = await fetchSupplierPage(url, { useProxy: false, accept: "application/json" });
    found = parseShopifyProducts(JSON.parse(response.text), new URL(startUrl).origin);
  } catch (error) {
    // A site that turns us away is left alone, and its product pages are not read instead.
    if (error instanceof FetchStatusError && isTurnedAway(error.status)) return { ...none, feed: true, stopped: turnedAwayText(error.status) };
    // Not a Shopify store, or the feed is closed.
    if (page === 1) return none;
    throw error;
  }
  if (!found.length) return page === 1 ? none : { ...none, feed: true };

  const known = await db
    .select({ id: products.id, externalId: products.externalId, imageUrl: products.imageUrl })
    .from(products)
    .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), inArray(products.externalId, found.map((p) => p.externalId))));
  const byExternal = new Map(known.map((k) => [k.externalId, k]));
  const items = found.flatMap((p) => {
    const row = byExternal.get(p.externalId);
    return row && p.imageUrls ? [{ productId: row.id, hero: row.imageUrl, imageUrls: p.imageUrls }] : [];
  });
  const counts = await syncGalleries(studioId, items);
  return { feed: true, products: found.length, read: counts.read, changed: counts.changed, more: found.length >= SHOPIFY_PAGE_SIZE, stopped: null };
}

/** Stamps products as read without changing their list, for a page that could not give one. */
async function markRead(studioId: string, productIds: string[], now = new Date()) {
  if (!productIds.length) return;
  await db
    .insert(productGalleries)
    .values(productIds.map((productId) => ({ productId, studioId, readAt: now, listedAt: now, updatedAt: now })))
    .onConflictDoUpdate({ target: productGalleries.productId, set: { readAt: now } });
}

/** Products whose own page has not been read for pictures yet, in id order so each run carries on from the last. */
export const pagesToReadWhere = (studioId: string, supplierId: string) =>
  and(
    eq(products.studioId, studioId),
    eq(products.supplierId, supplierId),
    eq(products.source, "scrape"),
    isNull(products.discontinuedAt),
    isNotNull(products.url),
    sql`not exists (select 1 from ${productGalleries} g where g.product_id = ${products.id} and g.read_at is not null)`,
  )!;

/**
 * Reads up to `limit` product pages not read before, one at a time and a second apart, and saves each product's full
 * picture list. A page robots.txt does not allow, or that cannot be read, is stamped as read so it is not asked for
 * again. A site that turns us away or answers with a bot check stops the batch: those products stay unread for the
 * next run.
 */
export async function backfillPagesBatch(studioId: string, supplierId: string, limit: number): Promise<PagesBatchResult> {
  const rows = await db.select({ id: products.id, url: products.url, imageUrl: products.imageUrl }).from(products).where(pagesToReadWhere(studioId, supplierId)).orderBy(asc(products.id)).limit(limit);
  const found: { productId: string; hero: string | null; imageUrls: string[] }[] = [];
  const unreadable: string[] = [];
  let stopped: string | null = null;
  let fetched = 0;
  for (const row of rows) {
    const url = row.url!;
    const rules = await robotsFor(url);
    if (rules === null) {
      stopped = "the supplier's robots.txt could not be read, so no pages were read. Try again later.";
      break;
    }
    if (!allowedByRobots(rules, url)) {
      unreadable.push(row.id);
      continue;
    }
    if (fetched > 0) await wait(OWN_HOST_GAP_MS);
    fetched++;
    try {
      const page = await fetchSupplierPage(url, { useProxy: false, accept: "text/html" });
      if (looksLikeChallenge(page.contentType, Buffer.from(page.text.slice(0, 64 * 1024)))) {
        stopped = CHALLENGE_TEXT;
        break;
      }
      found.push({ productId: row.id, hero: row.imageUrl, imageUrls: productPagePictures(page.text, page.url) });
    } catch (error) {
      if (error instanceof FetchStatusError && (isTurnedAway(error.status) || error.status >= 500)) {
        stopped = turnedAwayText(error.status);
        break;
      }
      unreadable.push(row.id);
    }
  }
  const counts = await syncGalleries(studioId, found);
  await markRead(studioId, unreadable);
  return { checked: found.length + unreadable.length, changed: counts.changed, stopped };
}

export type GalleryOverview = { products: number; read: number; withPictures: number; pictures: number };

/** For the supplier's page: how many products have had their picture list read, how many have extra pictures, and how many extra pictures are stored. Null before the migration. */
export async function galleryOverview(studioId: string, supplierId: string): Promise<GalleryOverview | null> {
  if (!(await galleriesReady())) return null;
  try {
    const [[all], [lists], [stored]] = await Promise.all([
      db.select({ n: count() }).from(products).where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), eq(products.source, "scrape"), isNull(products.discontinuedAt))),
      db
        .select({ read: sql<number>`count(*) filter (where ${productGalleries.readAt} is not null)::int`, withPictures: sql<number>`count(*) filter (where cardinality(${productGalleries.sourceUrls}) > 0)::int` })
        .from(productGalleries)
        .innerJoin(products, eq(products.id, productGalleries.productId))
        .where(and(eq(productGalleries.studioId, studioId), eq(products.supplierId, supplierId), isNull(products.discontinuedAt))),
      db
        .select({ n: count() })
        .from(productImages)
        .innerJoin(productGalleries, eq(productGalleries.productId, productImages.productId))
        .innerJoin(products, eq(products.id, productImages.productId))
        .where(and(eq(productImages.studioId, studioId), eq(products.supplierId, supplierId), sql`${productImages.sourceUrl} = any(${productGalleries.sourceUrls})`)),
    ]);
    return { products: Number(all?.n ?? 0), read: Number(lists?.read ?? 0), withPictures: Number(lists?.withPictures ?? 0), pictures: Number(stored?.n ?? 0) };
  } catch (error) {
    console.error("Gallery figures could not be read", safeError(error));
    return null;
  }
}
