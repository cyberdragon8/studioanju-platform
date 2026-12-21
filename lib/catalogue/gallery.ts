import "server-only";
import { del } from "@vercel/blob";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productGalleries, productImages, products } from "@/lib/db/schema";
import { planGallerySync, unusedFiles } from "./gallery-plan";
import { safeError } from "@/lib/log/safe-error";

// Keeps each supplier product's gallery in step with what the supplier gives: the list of extra pictures is saved on
// product_galleries, the ingest pipeline copies each picture into our storage (gallery-copy.ts), and pictures the
// supplier drops are taken off the product, with their stored copies where nothing else uses them.

let ready: { value: boolean; at: number } | null = null;

/**
 * Whether the gallery migration has run. Until it has, imports keep only the main picture, exactly as before, and
 * nothing reads or writes the new table. A yes is kept for good; a no is checked again after five minutes.
 */
export async function galleriesReady(): Promise<boolean> {
  if (ready && (ready.value || Date.now() - ready.at < 5 * 60_000)) return ready.value;
  try {
    const rows = await db.execute<{ ok: boolean }>(sql`select (to_regclass('public.product_galleries') is not null and to_regclass('public.product_images_product_source_unique') is not null) as ok`);
    ready = { value: Boolean(rows.rows[0]?.ok), at: Date.now() };
  } catch {
    ready = { value: false, at: Date.now() };
  }
  return ready.value;
}

export type GalleryInput = { productId: string; hero: string | null; imageUrls: string[] };
export type GallerySyncCounts = { read: number; changed: number; removed: number };

const chunks = <T,>(list: T[], size = 400) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Saves what the supplier gives now as each product's gallery list. Every product is stamped as read. A list that
 * changed is saved with a new listed time, which makes the ingest pipeline copy its new pictures; pictures still in
 * it keep their stored copy and move to their new place. Pictures no longer given are taken off the product.
 * Does nothing before the migration.
 */
export async function syncGalleries(studioId: string, items: GalleryInput[], now = new Date()): Promise<GallerySyncCounts> {
  const counts: GallerySyncCounts = { read: 0, changed: 0, removed: 0 };
  const batch = [...new Map(items.map((i) => [i.productId, i])).values()];
  if (!batch.length || !(await galleriesReady())) return counts;

  for (const part of chunks(batch)) {
    const kept = new Map(
      (await db.select({ productId: productGalleries.productId, sourceUrls: productGalleries.sourceUrls }).from(productGalleries).where(and(eq(productGalleries.studioId, studioId), inArray(productGalleries.productId, part.map((p) => p.productId))))).map((r) => [r.productId, r.sourceUrls]),
    );
    const plans = part.map((item) => ({ item, plan: planGallerySync(kept.get(item.productId) ?? null, item.hero, item.imageUrls) }));
    const changed = plans.filter((p) => p.plan.changed);
    const unchanged = plans.filter((p) => !p.plan.changed).map((p) => p.item.productId);
    counts.read += part.length;
    counts.changed += changed.length;

    const writes = [];
    if (changed.length) {
      writes.push(
        db
          .insert(productGalleries)
          .values(changed.map(({ item, plan }) => ({ productId: item.productId, studioId, sourceUrls: plan.list, listedAt: now, readAt: now, updatedAt: now })))
          .onConflictDoUpdate({ target: productGalleries.productId, set: { sourceUrls: sql`excluded.source_urls`, listedAt: sql`excluded.listed_at`, readAt: sql`excluded.read_at`, updatedAt: sql`excluded.updated_at` } }),
      );
    }
    if (unchanged.length) writes.push(db.update(productGalleries).set({ readAt: now }).where(and(eq(productGalleries.studioId, studioId), inArray(productGalleries.productId, unchanged))));
    if (writes.length) await db.batch(writes as [(typeof writes)[number], ...(typeof writes)[number][]]);

    if (changed.length) {
      // Pictures already stored move to their new place in the list. The main picture is place 0.
      await db.execute(sql`
        update ${productImages} set sort_order = array_position(g.source_urls, ${productImages.sourceUrl})
        from ${productGalleries} g
        where g.product_id = ${productImages.productId}
          and ${productImages.studioId} = ${studioId}
          and ${inArray(productImages.productId, changed.map((c) => c.item.productId))}
          and ${productImages.sourceUrl} = any(g.source_urls)
          and ${productImages.sortOrder} is distinct from array_position(g.source_urls, ${productImages.sourceUrl})`);
    }

    const pairs = changed.flatMap(({ item, plan }) => plan.removed.map((url) => ({ productId: item.productId, url })));
    if (pairs.length) counts.removed += await removePictures(studioId, pairs);
  }
  return counts;
}

/**
 * Takes pictures off products: their gallery rows go, and each stored file (the original and its small copies) is
 * deleted once no other gallery row and no product's main picture uses it. Files are named after the picture's
 * address or content and shared between products, so this check is what keeps another product's picture safe.
 * Deleting a file that fails is only logged: an unused file left behind is harmless. Returns how many rows went.
 */
export async function removePictures(studioId: string, pairs: { productId: string; url: string }[]): Promise<number> {
  if (!pairs.length) return 0;
  let removed = 0;
  const files: (string | null)[] = [];
  for (const part of chunks(pairs, 200)) {
    const rows = await db
      .delete(productImages)
      .where(and(eq(productImages.studioId, studioId), sql`(${productImages.productId}, ${productImages.sourceUrl}) in (${sql.join(part.map((p) => sql`(${p.productId}::uuid, ${p.url})`), sql`, `)})`))
      .returning({ blob: productImages.blobPathname, thumb: productImages.thumbPathname, medium: productImages.mediumPathname, large: productImages.largePathname });
    removed += rows.length;
    for (const r of rows) files.push(r.blob, r.thumb, r.medium, r.large);
  }
  // Only the studio's own files are ever deleted.
  const candidates = unusedFiles(files, []).filter((f) => f.startsWith(`studios/${studioId}/`));
  if (!candidates.length) return removed;
  try {
    const used: string[] = [];
    for (const part of chunks(candidates, 200)) {
      const [galleryUse, productUse] = await Promise.all([
        db
          .select({ a: productImages.blobPathname, b: productImages.thumbPathname, c: productImages.mediumPathname, d: productImages.largePathname })
          .from(productImages)
          .where(and(eq(productImages.studioId, studioId), or(inArray(productImages.blobPathname, part), inArray(productImages.thumbPathname, part), inArray(productImages.mediumPathname, part), inArray(productImages.largePathname, part)))),
        db
          .select({ a: products.imageBlobPathname, b: products.imageThumbPathname, c: products.imageMediumPathname, d: products.imageLargePathname })
          .from(products)
          .where(and(eq(products.studioId, studioId), or(inArray(products.imageBlobPathname, part), inArray(products.imageThumbPathname, part), inArray(products.imageMediumPathname, part), inArray(products.imageLargePathname, part)))),
      ]);
      for (const r of [...galleryUse, ...productUse]) used.push(...[r.a, r.b, r.c, r.d].filter((f): f is string => Boolean(f)));
    }
    const gone = unusedFiles(candidates, used);
    if (gone.length) await del(gone);
  } catch (error) {
    console.warn("Deleting stored copies of dropped gallery pictures failed; they are left in storage", safeError(error));
  }
  return removed;
}
