import "server-only";
import { put } from "@vercel/blob";
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import { embedMany } from "ai";
import { aiMocked, models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, priceSnapshots, products, productVariants } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { refreshProductRollups } from "./rollups";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { isSharedImageHost, isTurnedAway, OWN_HOST_GAP_MS, pictureHost, SHARED_HOST_CONCURRENCY } from "./picture-pace";
import type { ScrapedProduct } from "@/lib/scraping/types";

type Source = "manual" | "csv" | "scrape";
export type UpsertCounts = { seen: number; created: number; pricesChanged: number };

// Saves a batch of products for one supplier. Existing products are matched on the supplier's own id,
// so running the same import twice changes nothing. Every price change is recorded in price history.
export async function upsertProducts(studioId: string, supplierId: string, incoming: ScrapedProduct[], source: Source): Promise<UpsertCounts> {
  const counts: UpsertCounts = { seen: 0, created: 0, pricesChanged: 0 };
  // Later entries win if a page lists the same product twice.
  const batch = [...new Map(incoming.map((p) => [p.externalId, p])).values()];
  if (!batch.length) return counts;
  const now = new Date();

  const existing = await db
    .select()
    .from(products)
    .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), inArray(products.externalId, batch.map((p) => p.externalId))));
  const byExternal = new Map(existing.map((p) => [p.externalId, p]));
  const existingVariants = existing.length
    ? await db.select().from(productVariants).where(and(eq(productVariants.studioId, studioId), inArray(productVariants.productId, existing.map((p) => p.id))))
    : [];

  for (const item of batch) {
    counts.seen++;
    const details = { name: item.name, brand: item.brand, category: item.category, description: item.description, url: item.url, imageUrl: item.imageUrl, ...(item.extras ?? {}) };
    let current = byExternal.get(item.externalId);

    if (!current) {
      [current] = await db
        .insert(products)
        .values({ studioId, supplierId, externalId: item.externalId, source, lastSeenAt: now, ...(item.sizes ?? {}), ...(item.pageRead ? { sizeCheckedAt: now } : {}), ...details })
        .returning();
      counts.created++;
    } else {
      // Sizes read from the page fill gaps only.
      const gaps = item.sizes && !item.extras ? { ...(current.widthMm == null && item.sizes.widthMm != null ? { widthMm: item.sizes.widthMm } : {}), ...(current.depthMm == null && item.sizes.depthMm != null ? { depthMm: item.sizes.depthMm } : {}), ...(current.heightMm == null && item.sizes.heightMm != null ? { heightMm: item.sizes.heightMm } : {}) } : {};
      if (Object.keys(gaps).length || item.pageRead) await db.update(products).set({ ...gaps, ...(item.pageRead ? { sizeCheckedAt: now } : {}), ...(Object.keys(gaps).length ? { updatedAt: now } : {}) }).where(eq(products.id, current.id));
      // A new name, description or photo means the product's look is described again before it is proposed.
      const lookChanged = current.name !== item.name || current.description !== item.description || current.imageUrl !== item.imageUrl;
      const textChanged = current.name !== item.name || current.brand !== item.brand || current.category !== item.category || current.description !== item.description;
      if (textChanged || item.extras || current.url !== item.url || current.imageUrl !== item.imageUrl || current.discontinuedAt) {
        // The embedding is cleared when the wording changes so it is rebuilt.
        await db
          .update(products)
          // A new image address means our stored copy is out of date.
          .set({ ...details, discontinuedAt: null, updatedAt: now, ...(textChanged || item.extras ? { embedding: null } : {}), ...(current.imageUrl !== item.imageUrl ? { imageBlobPathname: null, imageContentType: null, imageCheckedAt: null } : {}), ...(lookChanged ? { lookedAt: null, lookEmbedding: null } : {}) })
          .where(eq(products.id, current.id));
      }
    }

    const known = new Map(existingVariants.filter((v) => v.productId === current!.id).map((v) => [v.externalId, v]));
    // Options that are new are written together in one go. A first import of a large range is mostly these.
    const fresh = [...new Map(item.variants.filter((v) => !known.has(v.externalId)).map((v) => [v.externalId, v])).values()];
    for (let start = 0; start < fresh.length; start += 200) {
      const rows = await db
        .insert(productVariants)
        .values(fresh.slice(start, start + 200).map((v) => ({ studioId, productId: current!.id, externalId: v.externalId, sku: v.sku, name: v.name, retailCents: v.retailCents, tradeCents: v.tradeCents, available: v.available })))
        .onConflictDoNothing()
        .returning({ id: productVariants.id, retailCents: productVariants.retailCents, tradeCents: productVariants.tradeCents });
      const priced = rows.filter((r) => r.retailCents != null || r.tradeCents != null);
      if (priced.length) await db.insert(priceSnapshots).values(priced.map((r) => ({ studioId, variantId: r.id, retailCents: r.retailCents, tradeCents: r.tradeCents, source })));
    }

    for (const variant of item.variants) {
      const before = known.get(variant.externalId);
      if (!before) continue;
      // A price that is missing from this import keeps its last known value. A public site does not show
      // trade prices and a signed in trade portal does not show retail, so each fills in its own side.
      const tradeCents = variant.tradeCents ?? before.tradeCents ?? null;
      const retailCents = variant.retailCents ?? before.retailCents ?? null;
      const priceChanged = before.retailCents !== retailCents || before.tradeCents !== tradeCents;
      if (priceChanged || before.available !== variant.available || before.sku !== variant.sku || before.name !== variant.name) {
        await db.update(productVariants).set({ sku: variant.sku, name: variant.name, retailCents, tradeCents, available: variant.available, updatedAt: now }).where(eq(productVariants.id, before.id));
      }
      if (priceChanged) {
        await db.insert(priceSnapshots).values({ studioId, variantId: before.id, retailCents, tradeCents, source });
        counts.pricesChanged++;
      }
    }
  }

  const touched = await db
    .update(products)
    .set({ lastSeenAt: now })
    .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), inArray(products.externalId, batch.map((p) => p.externalId))))
    .returning({ id: products.id });
  // Prices, codes and words the catalogue searches are stored on each product, so they are worked out again here.
  await refreshProductRollups(touched.map((r) => r.id));
  return counts;
}

// After a complete scrape, anything the supplier no longer lists is marked discontinued (never deleted,
// because it may already be on a project).
export async function markDiscontinued(studioId: string, supplierId: string, runStartedAt: Date): Promise<number> {
  const rows = await db
    .update(products)
    .set({ discontinuedAt: new Date() })
    .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), eq(products.source, "scrape"), isNull(products.discontinuedAt), lt(products.lastSeenAt, runStartedAt)))
    .returning({ id: products.id });
  return rows.length;
}

export const productText = (p: { name: string; brand: string | null; category: string | null; description: string | null; materials: string | null; colour: string | null }) =>
  [p.name, p.brand && `Brand: ${p.brand}`, p.category && `Category: ${p.category}`, p.materials && `Materials: ${p.materials}`, p.colour && `Colour: ${p.colour}`, p.description?.slice(0, 1500)].filter(Boolean).join("\n");

// Builds style matching vectors for products that do not have one yet. Returns how many were done.
export async function embedMissingProducts(studioId: string, supplierId: string | null, limit = 100): Promise<number> {
  return (await embedProductBatch(and(eq(products.studioId, studioId), isNull(products.embedding), supplierId ? eq(products.supplierId, supplierId) : undefined)!, limit)).done;
}

// One batch of style matching vectors for the products `where` picks, in id order so a caller can carry on from
// the last id. The ingest pipeline (lib/catalogue/ingest.ts) passes a condition that only picks products without one.
export async function embedProductBatch(where: SQL, limit = 100): Promise<{ tried: number; done: number; last: string | null }> {
  const rows = await db
    .select({ id: products.id, name: products.name, brand: products.brand, category: products.category, description: products.description, materials: products.materials, colour: products.colour })
    .from(products)
    .where(where)
    .orderBy(asc(products.id))
    .limit(limit);
  if (!rows.length) return { tried: 0, done: 0, last: null };
  const embeddings = aiMocked()
    ? rows.map((_, i) => Array.from({ length: EMBEDDING_DIMENSIONS }, (__, j) => (j === i % EMBEDDING_DIMENSIONS ? 1 : 0)))
    : (await embedMany({ model: models.embedding, values: rows.map(productText) })).embeddings;
  for (const [i, row] of rows.entries()) await db.update(products).set({ embedding: embeddings[i] }).where(eq(products.id, row.id));
  return { tried: rows.length, done: rows.length, last: rows.at(-1)!.id };
}

// Copies product images from supplier sites into our private store, a few at a time. Returns how many were tried.
// An image that cannot be fetched is marked as checked and tried again after a week.
// Pass productIds to copy only those, for example the products a presentation is about to show.
export async function copyProductImages(studioId: string, supplierId: string | null, limit = 40, productIds?: string[]): Promise<number> {
  if (productIds && !productIds.length) return 0;
  return copyImagesWhere(
    studioId,
    and(
      eq(products.studioId, studioId),
      supplierId ? eq(products.supplierId, supplierId) : sql`true`,
      productIds ? inArray(products.id, productIds) : undefined,
      isNotNull(products.imageUrl),
      isNull(products.imageBlobPathname),
      sql`(${products.imageCheckedAt} is null or ${products.imageCheckedAt} < now() - interval '7 days')`,
    )!,
    limit,
  );
}

// Copies the pictures of the products `where` picks. Every product tried is stamped as checked, so a caller looping
// until fewer than `limit` come back always finishes. Returns how many were tried. Pictures on a big shared image
// network are fetched a few at a time. Pictures on a supplier's own site are fetched one at a time, about a second
// apart, and when that site turns us away (403, 429 or 503) the rest of its pictures in the batch are not asked for:
// they are stamped as checked and tried again after a week, like any picture that could not be fetched.
export async function copyImagesWhere(studioId: string, where: SQL, limit = 40): Promise<number> {
  const rows = await db.select({ id: products.id, imageUrl: products.imageUrl }).from(products).where(where).limit(limit);

  const byHost = new Map<string, typeof rows>();
  for (const row of rows) {
    const host = pictureHost(row.imageUrl ?? "") ?? "";
    byHost.set(host, [...(byHost.get(host) ?? []), row]);
  }

  const copyOne = async (row: (typeof rows)[number]): Promise<number | null> => {
    let stored: { imageBlobPathname: string; imageContentType: string } | null = null;
    let status: number | null = null;
    try {
      const response = await safeFetch(row.imageUrl!, { maxBytes: 8 * 1024 * 1024, accept: "image/*", timeoutMs: 15000 });
      const type = sniffImage(response.body);
      if (type) {
        const pathname = `studios/${studioId}/products/${row.id}.${type.extension}`;
        await put(pathname, response.body, { access: "private", contentType: type.contentType, addRandomSuffix: false, allowOverwrite: true });
        stored = { imageBlobPathname: pathname, imageContentType: type.contentType };
      }
    } catch (error) {
      stored = null;
      if (error instanceof FetchStatusError) status = error.status;
    }
    await db.update(products).set({ ...(stored ?? {}), imageCheckedAt: new Date() }).where(eq(products.id, row.id));
    return status;
  };

  await Promise.all(
    [...byHost].map(async ([host, list]) => {
      const queue = [...list];
      if (host && isSharedImageHost(host)) {
        await Promise.all(
          Array.from({ length: Math.min(SHARED_HOST_CONCURRENCY, queue.length) }, async () => {
            for (let row = queue.shift(); row; row = queue.shift()) await copyOne(row);
          }),
        );
        return;
      }
      for (let i = 0; i < queue.length; i++) {
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, OWN_HOST_GAP_MS));
        const status = await copyOne(queue[i]);
        if (status != null && isTurnedAway(status)) {
          const rest = queue.slice(i + 1).map((r) => r.id);
          console.warn(`Picture copies paused for ${host}: it answered ${status}. ${rest.length} left for next week.`);
          if (rest.length) await db.update(products).set({ imageCheckedAt: new Date() }).where(inArray(products.id, rest));
          return;
        }
      }
    }),
  );
  return rows.length;
}

// The address to show a product's picture from: our stored copy when there is one, otherwise the supplier's.
export const productImageSrc = (p: { id: string; imageUrl: string | null; imageBlobPathname: string | null }) => (p.imageBlobPathname ? `/api/products/${p.id}/image` : p.imageUrl);
