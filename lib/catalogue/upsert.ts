import "server-only";
import { put } from "@vercel/blob";
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import { embedMany } from "ai";
import { aiMocked, models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, priceSnapshots, products, productVariants } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { syncGalleries, type GalleryInput } from "./gallery";
import { pictureBlobPath, planPictureCopies, type HeldPicture } from "./pictures";
import { clearedProductVariants, productVariantColumns, tryStoreVariants } from "./picture-store";
import { refreshProductRollups } from "./rollups";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { isSharedPace, isTurnedAway, OWN_HOST_GAP_MS, paceGroup, SHARED_HOST_CONCURRENCY } from "./picture-pace";
import { cleanText, decodeEntities } from "@/lib/scraping/entities";
import type { ScrapedProduct } from "@/lib/scraping/types";
import { safeError } from "@/lib/log/safe-error";

/** A scraped or imported product with entities such as &#39; or &amp;ndash; in its name, description and option names decoded. */
export function decodeProductText(p: ScrapedProduct): ScrapedProduct {
  return {
    ...p,
    name: cleanText(p.name) || p.name,
    brand: cleanText(p.brand) || null,
    category: cleanText(p.category) || null,
    description: p.description == null ? null : decodeEntities(p.description),
    variants: p.variants.map((v) => ({ ...v, name: cleanText(v.name) || v.name })),
  };
}

type Source = "manual" | "csv" | "scrape";
// changed: products already saved that had anything new, such as a price, stock, words, picture or a new option.
export type UpsertCounts = { seen: number; created: number; changed: number; pricesChanged: number };

// Saves a batch of products for one supplier. Existing products are matched on the supplier's own id,
// so running the same import twice changes nothing. Every price change is recorded in price history.
export async function upsertProducts(studioId: string, supplierId: string, incoming: ScrapedProduct[], source: Source): Promise<UpsertCounts> {
  const counts: UpsertCounts = { seen: 0, created: 0, changed: 0, pricesChanged: 0 };
  // Later entries win if a page lists the same product twice.
  // Text from a supplier is saved with its HTML entities decoded, whichever reader found it. What a person types by hand is kept as typed.
  const decoded = source === "manual" ? incoming : incoming.map(decodeProductText);
  const batch = [...new Map(decoded.map((p) => [p.externalId, p])).values()];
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

  // The extra pictures each imported product came with, kept as its gallery once the products are saved.
  const galleries: GalleryInput[] = [];
  for (const item of batch) {
    counts.seen++;
    const details = { name: item.name, brand: item.brand, category: item.category, description: item.description, url: item.url, imageUrl: item.imageUrl, ...(item.extras ?? {}) };
    let current = byExternal.get(item.externalId);
    let changed = false;
    // The supplier's version is saved with the product so the next update can skip it when it has not moved.
    const version = item.sourceVersion !== undefined ? { sourceVersion: item.sourceVersion } : {};

    if (!current) {
      [current] = await db
        .insert(products)
        .values({ studioId, supplierId, externalId: item.externalId, source, lastSeenAt: now, ...(item.sizes ?? {}), ...(item.pageRead ? { sizeCheckedAt: now } : {}), ...version, ...details })
        .returning();
      counts.created++;
    } else {
      // Sizes read from the page fill gaps only.
      const gaps = item.sizes && !item.extras ? { ...(current.widthMm == null && item.sizes.widthMm != null ? { widthMm: item.sizes.widthMm } : {}), ...(current.depthMm == null && item.sizes.depthMm != null ? { depthMm: item.sizes.depthMm } : {}), ...(current.heightMm == null && item.sizes.heightMm != null ? { heightMm: item.sizes.heightMm } : {}) } : {};
      const versionMoved = item.sourceVersion !== undefined && current.sourceVersion !== item.sourceVersion;
      if (Object.keys(gaps).length) changed = true;
      if (Object.keys(gaps).length || item.pageRead || versionMoved) await db.update(products).set({ ...gaps, ...(item.pageRead ? { sizeCheckedAt: now } : {}), ...(versionMoved ? version : {}), ...(Object.keys(gaps).length ? { updatedAt: now } : {}) }).where(eq(products.id, current.id));
      // A new name, description or photo means the product's look is described again before it is proposed.
      const lookChanged = current.name !== item.name || current.description !== item.description || current.imageUrl !== item.imageUrl;
      const textChanged = current.name !== item.name || current.brand !== item.brand || current.category !== item.category || current.description !== item.description;
      if (textChanged || item.extras || current.url !== item.url || current.imageUrl !== item.imageUrl || current.discontinuedAt) {
        changed = true;
        // The embedding is cleared when the wording changes so it is rebuilt.
        await db
          .update(products)
          // A new image address means our stored copy is out of date.
          .set({ ...details, discontinuedAt: null, updatedAt: now, ...(textChanged || item.extras ? { embedding: null } : {}), ...(current.imageUrl !== item.imageUrl ? { imageBlobPathname: null, imageContentType: null, imageCheckedAt: null, ...clearedProductVariants } : {}), ...(lookChanged ? { lookedAt: null, lookEmbedding: null } : {}) })
          .where(eq(products.id, current.id));
      }
    }

    const known = new Map(existingVariants.filter((v) => v.productId === current!.id).map((v) => [v.externalId, v]));
    // Options that are new are written together in one go. A first import of a large range is mostly these.
    const fresh = [...new Map(item.variants.filter((v) => !known.has(v.externalId)).map((v) => [v.externalId, v])).values()];
    if (fresh.length) changed = true;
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
        changed = true;
      }
      if (priceChanged) {
        await db.insert(priceSnapshots).values({ studioId, variantId: before.id, retailCents, tradeCents, source });
        counts.pricesChanged++;
      }
    }
    if (changed && byExternal.has(item.externalId)) counts.changed++;
    // Only supplier imports keep a gallery list. A product added by hand or clipped keeps the pictures it was given.
    if (source === "scrape" && item.imageUrls) galleries.push({ productId: current!.id, hero: item.imageUrl, imageUrls: item.imageUrls });
  }

  const touched = await db
    .update(products)
    .set({ lastSeenAt: now })
    .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), inArray(products.externalId, batch.map((p) => p.externalId))))
    .returning({ id: products.id });
  // Prices, codes and words the catalogue searches are stored on each product, so they are worked out again here.
  await refreshProductRollups(touched.map((r) => r.id));
  // Gallery lists are an extra: a problem here never stops the import, and the next import or Get All Pictures tries again.
  if (galleries.length) {
    try {
      await syncGalleries(studioId, galleries, now);
    } catch (error) {
      console.error("Saving gallery lists failed", safeError(error));
    }
  }
  return counts;
}

// Products a differential update left alone because they had not changed, by the supplier's own ids or by their
// page addresses. They are still listed, so they are stamped as seen and are not marked discontinued. Nothing else
// about them is written. Returns how many products were stamped.
export async function markStillListed(studioId: string, supplierId: string, by: { externalIds?: string[]; urls?: string[] }): Promise<number> {
  let stamped = 0;
  const now = new Date();
  for (const [column, values] of [
    [products.externalId, by.externalIds ?? []],
    [products.url, by.urls ?? []],
  ] as const) {
    for (let start = 0; start < values.length; start += 500) {
      const rows = await db
        .update(products)
        .set({ lastSeenAt: now })
        .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), isNull(products.discontinuedAt), inArray(column, values.slice(start, start + 500))))
        .returning({ id: products.id });
      stamped += rows.length;
    }
  }
  return stamped;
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
// until fewer than `limit` come back always finishes. Returns how many were tried.
// A picture address any product of the studio already holds a copy of is never downloaded again: the copy is shared.
// Each address is downloaded once even when several products use it, and stored under a name made from the address.
// Pictures on a big shared image network are fetched a few at a time. Pictures on a supplier's own site are fetched
// one at a time, about a second apart, and when that site turns us away (403, 429 or 503) the rest of its pictures in
// the batch are not asked for: they are stamped as checked and tried again after a week, like any picture that could
// not be fetched.
export async function copyImagesWhere(studioId: string, where: SQL, limit = 40): Promise<number> {
  const rows = (await db.select({ id: products.id, imageUrl: products.imageUrl }).from(products).where(where).limit(limit)).filter((r): r is { id: string; imageUrl: string } => !!r.imageUrl);
  if (!rows.length) return 0;
  const urls = [...new Set(rows.map((r) => r.imageUrl))];
  const held = await db
    .selectDistinctOn([products.imageUrl], {
      imageUrl: products.imageUrl,
      imageBlobPathname: products.imageBlobPathname,
      imageContentType: products.imageContentType,
      // The small copies go with the copy they were made from, so a reused copy is shown fast straight away.
      imageThumbPathname: products.imageThumbPathname,
      imageMediumPathname: products.imageMediumPathname,
      imageLargePathname: products.imageLargePathname,
      imageWidth: products.imageWidth,
      imageHeight: products.imageHeight,
      imageBlur: products.imageBlur,
      imageColour: products.imageColour,
      imageVariantsCheckedAt: products.imageVariantsCheckedAt,
    })
    .from(products)
    .where(and(eq(products.studioId, studioId), inArray(products.imageUrl, urls), isNotNull(products.imageBlobPathname), isNotNull(products.imageContentType)))
    .orderBy(products.imageUrl, sql`${products.imageThumbPathname} is null`);
  const plan = planPictureCopies(rows, held.filter((h): h is typeof h & HeldPicture => !!h.imageUrl && !!h.imageBlobPathname && !!h.imageContentType));
  const variantsOf = new Map(
    held.map((h) => [
      h.imageBlobPathname,
      h.imageThumbPathname
        ? { imageThumbPathname: h.imageThumbPathname, imageMediumPathname: h.imageMediumPathname, imageLargePathname: h.imageLargePathname, imageWidth: h.imageWidth, imageHeight: h.imageHeight, imageBlur: h.imageBlur, imageColour: h.imageColour, imageVariantsCheckedAt: h.imageVariantsCheckedAt }
        : clearedProductVariants,
    ]),
  );
  const now = new Date();
  for (const copy of plan.reuse) await db.update(products).set({ imageBlobPathname: copy.imageBlobPathname, imageContentType: copy.imageContentType, imageCheckedAt: now, ...(variantsOf.get(copy.imageBlobPathname) ?? clearedProductVariants) }).where(eq(products.id, copy.id));

  type Job = (typeof plan.fetch)[number];
  const byHost = new Map<string, Job[]>();
  for (const job of plan.fetch) {
    const host = paceGroup(job.imageUrl) ?? "";
    byHost.set(host, [...(byHost.get(host) ?? []), job]);
  }

  const copyOne = async (job: Job): Promise<number | null> => {
    let stored: ({ imageBlobPathname: string; imageContentType: string } & ReturnType<typeof productVariantColumns>) | null = null;
    let status: number | null = null;
    try {
      const response = await safeFetch(job.imageUrl, { maxBytes: 8 * 1024 * 1024, accept: "image/*", timeoutMs: 15000 });
      const type = sniffImage(response.body);
      if (type) {
        const pathname = pictureBlobPath(studioId, job.imageUrl, type.extension);
        await put(pathname, response.body, { access: "private", contentType: type.contentType, addRandomSuffix: false, allowOverwrite: true });
        // The small copies are made from the bytes already in hand. If that fails the ingest step tries again.
        const variants = await tryStoreVariants(studioId, response.body);
        stored = { imageBlobPathname: pathname, imageContentType: type.contentType, ...productVariantColumns(variants) };
      }
    } catch (error) {
      stored = null;
      if (error instanceof FetchStatusError) status = error.status;
    }
    await db.update(products).set({ ...(stored ?? {}), imageCheckedAt: new Date() }).where(inArray(products.id, job.ids));
    return status;
  };

  await Promise.all(
    [...byHost].map(async ([host, list]) => {
      const queue = [...list];
      if (host && isSharedPace(host)) {
        await Promise.all(
          Array.from({ length: Math.min(SHARED_HOST_CONCURRENCY, queue.length) }, async () => {
            for (let job = queue.shift(); job; job = queue.shift()) await copyOne(job);
          }),
        );
        return;
      }
      for (let i = 0; i < queue.length; i++) {
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, OWN_HOST_GAP_MS));
        const status = await copyOne(queue[i]);
        if (status != null && isTurnedAway(status)) {
          const rest = queue.slice(i + 1).flatMap((j) => j.ids);
          console.warn(`Picture copies paused for ${host}: it answered ${status}. ${rest.length} left for next week.`);
          if (rest.length) await db.update(products).set({ imageCheckedAt: new Date() }).where(inArray(products.id, rest));
          return;
        }
      }
    }),
  );
  return rows.length;
}

export { productImageSrc } from "./picture-address";
