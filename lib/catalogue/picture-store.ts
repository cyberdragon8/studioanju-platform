import "server-only";
import { put } from "@vercel/blob";
import { and, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { productImages, products } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { galleryMissingVariants } from "./ingest-plan";
import { makeVariants, variantPathname } from "./picture-variants";

// Making and storing the small copies of catalogue pictures (see picture-variants.ts), and the ingest step that
// makes them for pictures stored before they existed. Making them never stops a picture being stored: if they
// cannot be made the original is shown, and the ingest step tries again after a week.

export type StoredVariants = { thumb: string; medium: string; large: string; width: number; height: number; blur: string; colour: string };

// A year: the copies never change, because they are named after their content.
const IMMUTABLE = 31_536_000;

/** Makes the three resized copies from a picture's bytes and stores them beside the studio's other files. */
export async function storeVariants(studioId: string, bytes: Buffer): Promise<StoredVariants> {
  const made = await makeVariants(bytes);
  const thumb = variantPathname(studioId, made.key, "thumb");
  const medium = variantPathname(studioId, made.key, "medium");
  const large = variantPathname(studioId, made.key, "large");
  const options = { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: IMMUTABLE } as const;
  await Promise.all([put(thumb, made.thumb, options), put(medium, made.medium, options), put(large, made.large, options)]);
  return { thumb, medium, large, width: made.width, height: made.height, blur: made.blur, colour: made.colour };
}

/** The same, but null instead of an error, for the copy steps where the original matters more. */
export async function tryStoreVariants(studioId: string, bytes: Buffer): Promise<StoredVariants | null> {
  try {
    return await storeVariants(studioId, bytes);
  } catch (error) {
    console.warn("Making small picture copies failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The product columns for a picture's small copies. Null clears them, for a picture that has changed or is gone. */
export function productVariantColumns(v: StoredVariants | null, checkedAt: Date | null = v ? new Date() : null) {
  return {
    imageThumbPathname: v?.thumb ?? null,
    imageMediumPathname: v?.medium ?? null,
    imageLargePathname: v?.large ?? null,
    imageWidth: v?.width ?? null,
    imageHeight: v?.height ?? null,
    imageBlur: v?.blur ?? null,
    imageColour: v?.colour ?? null,
    imageVariantsCheckedAt: checkedAt,
  };
}

/** Spread into any update that clears or replaces a product's stored picture, so old small copies are never shown. */
export const clearedProductVariants = productVariantColumns(null);

/** The gallery picture columns for its small copies. */
export function galleryVariantColumns(v: StoredVariants | null, checkedAt: Date | null = v ? new Date() : null) {
  return { thumbPathname: v?.thumb ?? null, mediumPathname: v?.medium ?? null, largePathname: v?.large ?? null, width: v?.width ?? null, height: v?.height ?? null, blur: v?.blur ?? null, colour: v?.colour ?? null, variantsCheckedAt: checkedAt };
}

/** How many pictures are worked on at once. Each is read, resized twice and written twice. */
const CONCURRENCY = 4;

async function eachLimited<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
  }));
}

/**
 * One batch of the ingest step that makes small copies for pictures already stored: the main picture and the gallery
 * of up to `limit` products that `where` picks. A main picture shared by several products is read once and every
 * product holding it is brought up to date. Every picture tried is stamped, made or not, so the next batch picks new
 * ones without a cursor and a picture that cannot be read waits a week. Returns how many products were tried.
 */
export async function makeVariantsWhere(studioId: string, where: SQL, limit: number): Promise<number> {
  const rows = await db.select({ id: products.id, pathname: products.imageBlobPathname, thumb: products.imageThumbPathname, checked: products.imageVariantsCheckedAt }).from(products).where(where).limit(limit);
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id);
  const now = Date.now();
  const due = (checked: Date | null) => !checked || now - checked.getTime() > 7 * 24 * 60 * 60 * 1000;
  const mains = [...new Set(rows.filter((r) => r.pathname && !r.thumb && due(r.checked)).map((r) => r.pathname!))];
  const gallery = await db
    .select({ id: productImages.id, pathname: productImages.blobPathname })
    .from(productImages)
    .where(and(eq(productImages.studioId, studioId), inArray(productImages.productId, ids), galleryMissingVariants));

  await eachLimited(mains, async (pathname) => {
    const made = await readPrivateFile(pathname).then((bytes) => tryStoreVariants(studioId, bytes)).catch(() => null);
    // Every product of the studio holding this picture, not only the ones in the batch.
    await db.update(products).set(productVariantColumns(made, new Date())).where(and(eq(products.studioId, studioId), eq(products.imageBlobPathname, pathname), isNull(products.imageThumbPathname)));
  });
  await eachLimited(gallery, async (image) => {
    const made = await readPrivateFile(image.pathname).then((bytes) => tryStoreVariants(studioId, bytes)).catch(() => null);
    await db.update(productImages).set(galleryVariantColumns(made, new Date())).where(eq(productImages.id, image.id));
  });
  return rows.length;
}
