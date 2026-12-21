// The order and stopping rules of Get All Pictures, the one time gallery backfill for a supplier, with no database or
// network in sight, so the same loop runs inside the durable workflow (workflows/gallery-backfill.ts, one step per
// feed page or batch of product pages) and straight in a process (scripts/gallery-backfill.ts), and can be tested on
// its own. Keep this file free of imports: workflow code runs in a sandbox that only allows plain, deterministic code.
//
// A Shopify supplier's feed lists every picture of 250 products per request, so the feed is read again page by page
// and no product page is opened. Any other supplier's pictures are on each product's own page, so those pages are
// read, a second apart, a batch at a time, up to a cap per run. Each product page read is stamped, so the next run
// carries on with the products not read yet.

/** The most feed pages read in one run: 100,000 products. */
export const MAX_FEED_PAGES = 400;
/** Product pages read per step, a second apart. */
export const PAGE_BATCH = 20;
/** Product pages read per run unless the caller asks for another number. Start it again to read the next lot. */
export const DEFAULT_PAGE_CAP = 600;

/** One feed page: `feed` is false when the address gives no Shopify feed (or robots.txt does not allow it). */
export type FeedPageResult = { feed: boolean; products: number; read: number; changed: number; more: boolean; stopped: string | null };
/** One batch of product pages: how many products were checked, how many gained pictures, and why it stopped early. */
export type PagesBatchResult = { checked: number; changed: number; stopped: string | null };

export type BackfillTotals = { mode: "feed" | "pages" | "none"; feedPages: number; pagesRead: number; productsRead: number; changed: number; stopped: string | null };

export type BackfillDeps = {
  /** The supplier's start pages, and whether product pages may be read (never for a supplier with no import set up). */
  startUrls: () => Promise<string[]>;
  feedPage: (startUrl: string, page: number) => Promise<FeedPageResult>;
  pagesBatch: (limit: number) => Promise<PagesBatchResult>;
  /** A pause between requests to the supplier's own site. */
  pause: () => Promise<void>;
  finish: (totals: BackfillTotals) => Promise<void>;
};

/**
 * Runs the backfill: the feed when the supplier has one, product pages otherwise. Stops at once when a site turns
 * us away (403, 429, 503 or a bot check). Always finishes with deps.finish, which queues the picture copies.
 */
export async function driveGalleryBackfill(deps: BackfillDeps, pageCap = DEFAULT_PAGE_CAP): Promise<BackfillTotals> {
  const totals: BackfillTotals = { mode: "none", feedPages: 0, pagesRead: 0, productsRead: 0, changed: 0, stopped: null };
  const starts = await deps.startUrls();
  if (!starts.length) {
    await deps.finish(totals);
    return totals;
  }

  // The feed, for each start page that has one.
  for (const start of starts) {
    for (let page = 1; page <= MAX_FEED_PAGES; page++) {
      if (totals.feedPages > 0) await deps.pause();
      let result: FeedPageResult;
      try {
        result = await deps.feedPage(start, page);
      } catch {
        // A feed page that still fails after its retries ends the run; the next run reads the feed again.
        if (totals.mode === "none") break;
        totals.stopped = `feed page ${page} could not be read. Start it again later.`;
        await deps.finish(totals);
        return totals;
      }
      if (!result.feed) break;
      totals.mode = "feed";
      totals.feedPages++;
      totals.productsRead += result.read;
      totals.changed += result.changed;
      if (result.stopped) {
        totals.stopped = result.stopped;
        await deps.finish(totals);
        return totals;
      }
      if (!result.more) break;
    }
  }

  // No feed anywhere: the product pages, up to the cap.
  if (totals.mode === "none") {
    totals.mode = "pages";
    while (totals.pagesRead < pageCap) {
      const limit = Math.min(PAGE_BATCH, pageCap - totals.pagesRead);
      let result: PagesBatchResult;
      try {
        result = await deps.pagesBatch(limit);
      } catch {
        totals.stopped = "some product pages could not be read. Start it again later to carry on.";
        break;
      }
      totals.pagesRead += result.checked;
      totals.productsRead += result.checked;
      totals.changed += result.changed;
      if (result.stopped) {
        totals.stopped = result.stopped;
        break;
      }
      if (result.checked < limit) break;
      await deps.pause();
    }
  }
  await deps.finish(totals);
  return totals;
}

/** The note a run leaves, in plain words. */
export function backfillSummary(t: BackfillTotals): string {
  const n = (v: number) => v.toLocaleString("en-AU");
  const found = `${t.changed === 1 ? "1 product" : `${n(t.changed)} products`} with new pictures`;
  if (t.mode === "none") return "Nothing to read: set up the product import first.";
  const read = t.mode === "feed" ? `Read ${t.feedPages === 1 ? "1 feed page" : `${n(t.feedPages)} feed pages`} (${n(t.productsRead)} products)` : `Read ${t.pagesRead === 1 ? "1 product page" : `${n(t.pagesRead)} product pages`}`;
  return `${read}, ${found}.${t.stopped ? ` Stopped early: ${t.stopped}` : ""}`;
}

/** The figures line for All Pictures on a supplier's page, in plain words. */
export function allPicturesText(o: { products: number; read: number; withPictures: number; pictures: number }): string {
  const n = (v: number) => v.toLocaleString("en-AU");
  const products = (v: number) => (v === 1 ? "1 product" : `${n(v)} products`);
  const unread = Math.max(0, o.products - o.read);
  const found = o.withPictures ? `${products(o.withPictures)} with extra pictures, ${o.pictures === 1 ? "1 picture" : `${n(o.pictures)} pictures`} stored so far.` : "No extra pictures yet.";
  return `${found} ${unread ? `${products(unread)} not checked yet.` : "Every product has been checked."}`;
}
