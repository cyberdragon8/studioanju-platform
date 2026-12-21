import "server-only";
import { put } from "@vercel/blob";
import { and, eq, inArray, type SQL } from "drizzle-orm";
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

/** Stop starting new pictures after this long, so a batch always ends well inside its step's time limit. */
const BATCH_BUDGET_MS = 120_000;

/**
 * Whether an error is the file store asking us to slow down (or briefly unavailable) rather than a picture that cannot
 * be read. Those are tried again on the next run, not stamped for a week. Pure, so the tests can check it.
 */
export function isBusyError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /\b(429|502|503|504)\b|too many requests|rate limit|service unavailable|timed? ?out|ECONNRESET|ETIMEDOUT/i.test(text);
}

/**
 * Groups the main pictures of a batch: each stored picture once, with the ids of the batch's products holding it.
 * Products whose copies were made or tried in the last week are left out. Pure, so the tests can check it.
 */
export function groupMainPictures(rows: { id: string; pathname: string | null; thumb: string | null; checked: Date | null }[], nowMs = Date.now()): { pathname: string; ids: string[] }[] {
  const due = (checked: Date | null) => !checked || nowMs - checked.getTime() > 7 * 24 * 60 * 60 * 1000;
  const groups = new Map<string, string[]>();
  for (const r of rows) if (r.pathname && !r.thumb && due(r.checked)) groups.set(r.pathname, [...(groups.get(r.pathname) ?? []), r.id]);
  return [...groups].map(([pathname, ids]) => ({ pathname, ids }));
}

/**
 * One batch of the ingest step that makes resized copies for pictures already stored: the main picture and the
 * gallery of up to `limit` products that `where` picks. A main picture shared by several products in the batch is
 * read once. Every row is updated by its own id (never by picture path, which has no index and meant a full scan
 * of the products table per picture), all in one round trip at the end. A picture whose copies cannot be made is
 * stamped as checked and tried again after a week, so it never loops. When the file store is busy (429 and the like)
 * the picture is left unstamped and the batch stops starting new pictures, so the next run picks them all up again.
 * A picture that throws is caught here: this step never fails because of one bad picture. Returns how many products
 * were tried.
 */
export async function makeVariantsWhere(studioId: string, where: SQL, limit: number): Promise<number> {
  const started = Date.now();
  const rows = await db.select({ id: products.id, pathname: products.imageBlobPathname, thumb: products.imageThumbPathname, checked: products.imageVariantsCheckedAt }).from(products).where(where).limit(limit);
  if (!rows.length) return 0;
  const mains = groupMainPictures(rows, started);
  const gallery = await db
    .select({ id: productImages.id, pathname: productImages.blobPathname })
    .from(productImages)
    .where(and(eq(productImages.studioId, studioId), inArray(productImages.productId, rows.map((r) => r.id)), galleryMissingVariants));

  let busy = false;
  const make = async (pathname: string): Promise<StoredVariants | null | "busy"> => {
    try {
      return await storeVariants(studioId, await readPrivateFile(pathname));
    } catch (error) {
      if (isBusyError(error)) {
        busy = true;
        return "busy";
      }
      console.warn("Making picture copies failed; tried again in a week", { pathname, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  };
  const updateProducts = (ids: string[], made: StoredVariants | null) => db.update(products).set(productVariantColumns(made, new Date())).where(and(eq(products.studioId, studioId), inArray(products.id, ids)));
  const updateGallery = (id: string, made: StoredVariants | null) => db.update(productImages).set(galleryVariantColumns(made, new Date())).where(and(eq(productImages.studioId, studioId), eq(productImages.id, id)));
  const updates: (ReturnType<typeof updateProducts> | ReturnType<typeof updateGallery>)[] = [];
  const inBudget = () => !busy && Date.now() - started < BATCH_BUDGET_MS;
  // Pictures not started within the budget are left unstamped, so the next batch picks them up.
  await eachLimited(mains, async ({ pathname, ids }) => {
    if (!inBudget()) return;
    const made = await make(pathname);
    if (made !== "busy") updates.push(updateProducts(ids, made));
  });
  await eachLimited(gallery, async (image) => {
    if (!inBudget()) return;
    const made = await make(image.pathname);
    if (made !== "busy") updates.push(updateGallery(image.id, made));
  });
  if (busy) console.warn("The file store asked us to slow down; the rest of this batch is tried on the next run");
  if (updates.length) await db.batch(updates as [(typeof updates)[number], ...(typeof updates)[number][]]);
  return rows.length;
}
