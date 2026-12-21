import "server-only";
import { put } from "@vercel/blob";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { productGalleries, productImages, products } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";
import { allowedByRobots, loadRobots } from "@/lib/scraping/supplier-fetch";
import { galleryPosition, picturesToCopy } from "./gallery-plan";
import { pictureBlobPath } from "./pictures";
import { galleryVariantColumns, tryStoreVariants } from "./picture-store";
import { isSharedImageHost, isTurnedAway, looksLikeChallenge, OWN_HOST_GAP_MS, pictureHost, SHARED_HOST_CONCURRENCY } from "./picture-pace";

// The ingest step that copies gallery pictures into the studio's private storage, by the same rules as main
// pictures (upsert.ts copyImagesWhere): a picture address the studio already holds is reused and never downloaded
// again; a big shared image network is asked for 8 pictures at a time; a supplier's own site one picture at a time,
// a second apart; robots.txt is honoured; and a site that turns us away (403, 429, 503) or answers with a bot check is
// left alone for the rest of the batch. Requests name our crawler honestly, send no referrer and never go through a
// proxy. Each picture gets its small copies (thumb, medium and large WebP) as it is stored.

/** Stop starting new pictures after this long, so a batch ends well inside its step's time limit. */
const BATCH_BUDGET_MS = 100_000;
const PICTURE_BYTES = 8 * 1024 * 1024;

// Node's fetch never sends a referrer; this says so in the request as well.
const noReferrer = (url: URL, init: { redirect: "manual"; signal: AbortSignal; headers: Record<string, string> }) => fetch(url, { ...init, referrerPolicy: "no-referrer" });

type Waiting = { productId: string; position: number };
type Outcome = "stored" | "failed" | "untried";

/**
 * One batch: the galleries of up to `limit` products that `where` picks (products with gallery pictures still to
 * copy). A product is stamped as copied once every picture in its list has been tried, with how many failed, so a
 * picture that cannot be fetched is tried again a week later and the batch never loops. Pictures not started within
 * the time budget are left for the next batch. Returns how many products were picked and how many finished.
 */
export async function copyGalleryWhere(studioId: string, where: SQL, limit: number): Promise<{ tried: number; done: number }> {
  const started = Date.now();
  const rows = await db.select({ id: products.id }).from(products).where(where).orderBy(asc(products.id)).limit(limit);
  if (!rows.length) return { tried: 0, done: 0 };
  const ids = rows.map((r) => r.id);
  const [lists, held] = await Promise.all([
    db.select({ productId: productGalleries.productId, sourceUrls: productGalleries.sourceUrls }).from(productGalleries).where(and(eq(productGalleries.studioId, studioId), inArray(productGalleries.productId, ids))),
    db.select({ productId: productImages.productId, sourceUrl: productImages.sourceUrl }).from(productImages).where(and(eq(productImages.studioId, studioId), inArray(productImages.productId, ids))),
  ]);
  const heldBy = new Map<string, string[]>();
  for (const h of held) heldBy.set(h.productId, [...(heldBy.get(h.productId) ?? []), h.sourceUrl]);

  // Every picture still to copy, once, with each product waiting on it and its place in that product's gallery.
  const waiting = new Map<string, Waiting[]>();
  const pendingOf = new Map<string, string[]>();
  for (const list of lists) {
    const pending = picturesToCopy(list.sourceUrls, heldBy.get(list.productId) ?? []);
    pendingOf.set(list.productId, pending);
    for (const url of pending) waiting.set(url, [...(waiting.get(url) ?? []), { productId: list.productId, position: galleryPosition(list.sourceUrls, url) }]);
  }
  const outcome = new Map<string, Outcome>([...waiting.keys()].map((u) => [u, "untried"]));

  // Copies the studio already holds, from any product's gallery, are shared rather than downloaded again.
  const urls = [...waiting.keys()];
  if (urls.length) {
    const copies = await db
      .selectDistinctOn([productImages.sourceUrl], {
        sourceUrl: productImages.sourceUrl,
        blobPathname: productImages.blobPathname,
        contentType: productImages.contentType,
        thumbPathname: productImages.thumbPathname,
        mediumPathname: productImages.mediumPathname,
        largePathname: productImages.largePathname,
        width: productImages.width,
        height: productImages.height,
        blur: productImages.blur,
        colour: productImages.colour,
        variantsCheckedAt: productImages.variantsCheckedAt,
      })
      .from(productImages)
      .where(and(eq(productImages.studioId, studioId), inArray(productImages.sourceUrl, urls)))
      .orderBy(productImages.sourceUrl, sql`${productImages.thumbPathname} is null`);
    const reuse = copies.flatMap(({ sourceUrl, ...copy }) => (waiting.get(sourceUrl) ?? []).map((w) => ({ studioId, productId: w.productId, sourceUrl, sortOrder: w.position, ...copy })));
    if (reuse.length) await db.insert(productImages).values(reuse).onConflictDoNothing();
    for (const c of copies) outcome.set(c.sourceUrl, "stored");
  }

  const robots = new Map<string, string | null>();
  const robotsFor = async (url: string): Promise<string | null> => {
    const origin = new URL(url).origin;
    if (!robots.has(origin)) robots.set(origin, await loadRobots(origin, false).catch(() => null));
    return robots.get(origin) ?? null;
  };

  // Returns the status a site answered with when it turns us away, so the rest of its pictures are left alone.
  const copyOne = async (url: string): Promise<"stop" | null> => {
    const rules = await robotsFor(url);
    // A site whose robots.txt cannot be read, or that does not allow the picture, is not asked for it.
    if (rules === null || !allowedByRobots(rules, url)) {
      outcome.set(url, "failed");
      return rules === null ? "stop" : null;
    }
    try {
      const response = await safeFetch(url, { maxBytes: PICTURE_BYTES, accept: "image/*", timeoutMs: 15000, userAgent: BOT_USER_AGENT, fetchImpl: noReferrer });
      const type = sniffImage(response.body);
      if (!type) {
        outcome.set(url, "failed");
        return looksLikeChallenge(response.contentType, response.body) ? "stop" : null;
      }
      const pathname = pictureBlobPath(studioId, url, type.extension);
      await put(pathname, response.body, { access: "private", contentType: type.contentType, addRandomSuffix: false, allowOverwrite: true });
      // The small copies are made from the bytes in hand. If that fails the variants stage tries again.
      const variants = await tryStoreVariants(studioId, response.body);
      await db
        .insert(productImages)
        .values((waiting.get(url) ?? []).map((w) => ({ studioId, productId: w.productId, sourceUrl: url, blobPathname: pathname, contentType: type.contentType, sortOrder: w.position, ...galleryVariantColumns(variants) })))
        .onConflictDoNothing();
      outcome.set(url, "stored");
      return null;
    } catch (error) {
      outcome.set(url, "failed");
      return error instanceof FetchStatusError && isTurnedAway(error.status) ? "stop" : null;
    }
  };

  const byHost = new Map<string, string[]>();
  for (const [url, state] of outcome) {
    if (state !== "untried") continue;
    const host = pictureHost(url);
    if (!host) {
      outcome.set(url, "failed");
      continue;
    }
    byHost.set(host, [...(byHost.get(host) ?? []), url]);
  }
  const inBudget = () => Date.now() - started < BATCH_BUDGET_MS;

  await Promise.all(
    [...byHost].map(async ([host, list]) => {
      const queue = [...list];
      if (isSharedImageHost(host)) {
        let stopped = false;
        await Promise.all(
          Array.from({ length: Math.min(SHARED_HOST_CONCURRENCY, queue.length) }, async () => {
            for (let url = queue.shift(); url; url = queue.shift()) {
              if (stopped) outcome.set(url, "failed");
              else if (inBudget() && (await copyOne(url)) === "stop") stopped = true;
            }
          }),
        );
        if (stopped) console.warn(`Gallery copies paused for ${host}; the rest are tried again next week`);
        return;
      }
      for (let i = 0; i < queue.length; i++) {
        if (!inBudget()) return;
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, OWN_HOST_GAP_MS));
        if ((await copyOne(queue[i])) === "stop") {
          // The site turned us away: its other pictures count as tried, and are asked for again a week later.
          for (const url of queue.slice(i + 1)) outcome.set(url, "failed");
          console.warn(`Gallery copies paused for ${host}; ${queue.length - i - 1} left for next week`);
          return;
        }
      }
    }),
  );

  // A product whose every picture was tried is stamped, with how many failed.
  const now = new Date();
  const finished = [...pendingOf].filter(([, pending]) => pending.every((u) => outcome.get(u) !== "untried"));
  const stamps = finished.map(([productId, pending]) =>
    db
      .update(productGalleries)
      .set({ copiedAt: now, copyFailures: pending.filter((u) => outcome.get(u) === "failed").length })
      .where(and(eq(productGalleries.studioId, studioId), eq(productGalleries.productId, productId))),
  );
  // A product picked with nothing left to copy (copied by another product's batch) is stamped too.
  const nothingLeft = ids.filter((id) => !pendingOf.has(id));
  if (nothingLeft.length) stamps.push(db.update(productGalleries).set({ copiedAt: now, copyFailures: 0 }).where(and(eq(productGalleries.studioId, studioId), inArray(productGalleries.productId, nothingLeft))));
  if (stamps.length) await db.batch(stamps as [(typeof stamps)[number], ...(typeof stamps)[number][]]);
  return { tried: rows.length, done: finished.length + nothingLeft.length };
}
