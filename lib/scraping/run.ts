import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { extractProductsFromPage } from "@/lib/ai/extract-products";
import { markDiscontinued, upsertProducts } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { raiseAlertsSafely } from "@/lib/sourcing/alerts-server";
import { scrapeConfigs, scrapeRuns, supplierCredentials, suppliers, type ScrapeLogEntry } from "@/lib/db/schema";
import { FetchBlockedError, FetchStatusError } from "@/lib/net/safe-fetch";
import { parseJsonLdProducts } from "./jsonld";
import { parseShopifyProducts, SHOPIFY_PAGE_SIZE, shopifyFeedUrl } from "./shopify";
import { parseDimensions } from "./dimensions";
import { fillMissingSizes } from "./sizes";
import { stripHtml } from "./types";
import { parseMetaProduct } from "./meta";
import { chooseChildSitemaps, parseSitemap, productUrlsFromSitemap, sitemapCandidates, topLevelPages } from "./site";
import { LoginError, signInToPortal } from "./session";
import { allowedByRobots, fetchSupplierPage, loadRobots } from "./supplier-fetch";

// One unit of work in a scrape. Each runs as its own durable step, so a long scrape survives restarts.
export type ScrapeTask =
  | { type: "shopify"; startUrl: string; page: number }
  | { type: "sitemap"; url: string; depth: number }
  | { type: "pages"; urls: string[]; unsure?: boolean }
  | { type: "ai"; url: string };

export type ScrapePlan = {
  studioId: string;
  supplierId: string;
  startedAt: string;
  useProxy: boolean;
  maxProducts: number;
  // For a signed in trade portal: the session cookies, encrypted, and the site they belong to.
  // Prices read while signed in are trade prices.
  session: { cookieEncrypted: string; host: string } | null;
  // robots.txt per site origin, fetched once at the start.
  robots: Record<string, string>;
  tasks: ScrapeTask[];
};

export type TaskResult = { seen: number; newTasks: ScrapeTask[] };

// Thrown for problems that will not fix themselves on a retry.
export class PermanentScrapeError extends Error {}
// The site's robots rules do not allow this page. Another way in, such as the sitemap, may still be allowed.
export class RobotsBlockedError extends PermanentScrapeError {}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const PAGE_BATCH = 10;

async function record(runId: string, message: string, add: Partial<Record<"pagesFetched" | "productsSeen" | "productsNew" | "pricesChanged" | "proxyRequests", number>> = {}) {
  const entry: ScrapeLogEntry = { at: new Date().toISOString(), message };
  await db
    .update(scrapeRuns)
    .set({
      // Keep the most recent 200 lines.
      log: sql`(case when jsonb_array_length(${scrapeRuns.log}) >= 200 then ${scrapeRuns.log} - 0 else ${scrapeRuns.log} end) || ${JSON.stringify([entry])}::jsonb`,
      pagesFetched: sql`${scrapeRuns.pagesFetched} + ${add.pagesFetched ?? 0}`,
      productsSeen: sql`${scrapeRuns.productsSeen} + ${add.productsSeen ?? 0}`,
      productsNew: sql`${scrapeRuns.productsNew} + ${add.productsNew ?? 0}`,
      pricesChanged: sql`${scrapeRuns.pricesChanged} + ${add.pricesChanged ?? 0}`,
      proxyRequests: sql`${scrapeRuns.proxyRequests} + ${add.proxyRequests ?? 0}`,
    })
    .where(eq(scrapeRuns.id, runId));
}

async function failRun(runId: string, error: string) {
  await db.update(scrapeRuns).set({ status: "failed", error, finishedAt: new Date() }).where(eq(scrapeRuns.id, runId));
}

export async function beginRun(runId: string): Promise<ScrapePlan | null> {
  const [row] = await db
    .select({ run: scrapeRuns, config: scrapeConfigs, supplier: suppliers })
    .from(scrapeRuns)
    .innerJoin(suppliers, eq(scrapeRuns.supplierId, suppliers.id))
    .leftJoin(scrapeConfigs, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(eq(scrapeRuns.id, runId))
    .limit(1);
  if (!row || row.run.status !== "queued") return null;
  const { run, config } = row;

  if (!config || !config.startUrls.length) {
    await failRun(runId, "No start pages are set for this supplier. Add the shop address in the import settings.");
    return null;
  }
  let session: ScrapePlan["session"] = null;
  if (config.tier === "browser") {
    const [credentials] = await db.select().from(supplierCredentials).where(eq(supplierCredentials.supplierId, run.supplierId)).limit(1);
    if (!credentials?.loginUrl) {
      await failRun(runId, "Save the trade portal sign in page and login for this supplier first, under Trade Portal Login.");
      return null;
    }
    try {
      const signedIn = await signInToPortal({ loginUrl: credentials.loginUrl, username: decryptSecret(credentials.usernameEncrypted), password: decryptSecret(credentials.passwordEncrypted) });
      session = { cookieEncrypted: encryptSecret(signedIn.cookie), host: signedIn.host };
    } catch (error) {
      await failRun(runId, error instanceof LoginError ? error.message : "Signing in to the trade portal failed. Try again, or contact support.");
      return null;
    }
  }

  const robots: Record<string, string> = {};
  try {
    for (const origin of new Set(config.startUrls.map((u) => new URL(u).origin))) robots[origin] = (await loadRobots(origin, config.useProxy)).slice(0, 100_000);
  } catch (error) {
    await failRun(runId, error instanceof FetchBlockedError ? `The supplier's site could not be reached. ${error.message}` : "The supplier's site could not be reached.");
    return null;
  }

  await db.update(scrapeRuns).set({ status: "running" }).where(eq(scrapeRuns.id, runId));
  await record(runId, `Started. ${config.startUrls.length === 1 ? "1 start page" : `${config.startUrls.length} start pages`}${config.useProxy ? ", using the proxy" : ""}${session ? ", signed in to the trade portal" : ""}.`);
  return {
    studioId: run.studioId,
    supplierId: run.supplierId,
    startedAt: run.startedAt.toISOString(),
    useProxy: config.useProxy,
    maxProducts: config.maxProducts,
    session,
    robots,
    tasks: config.startUrls.map((url): ScrapeTask => (config.tier === "html_ai" ? { type: "ai", url } : { type: "shopify", startUrl: url, page: 1 })),
  };
}

async function get(runId: string, plan: ScrapePlan, url: string, accept?: string, maxBytes?: number) {
  const origin = new URL(url).origin;
  if (!allowedByRobots(plan.robots[origin] ?? "", url)) throw new RobotsBlockedError(`The site's robots rules do not allow reading ${new URL(url).pathname}.`);
  const page = await fetchSupplierPage(url, { useProxy: plan.useProxy, accept, maxBytes, session: plan.session ? { cookie: decryptSecret(plan.session.cookieEncrypted), host: plan.session.host } : null });
  await record(runId, `Read ${new URL(url).pathname}${new URL(url).search}`, { pagesFetched: 1, proxyRequests: page.viaProxy ? 1 : 0 });
  return page;
}

async function save(runId: string, plan: ScrapePlan, found: Awaited<ReturnType<typeof parseJsonLdProducts>>) {
  // Signed in to a trade portal, the price on the page is what the studio pays, not the retail price.
  const products = plan.session ? found.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, tradeCents: v.retailCents, retailCents: null })) })) : found;
  const counts = await upsertProducts(plan.studioId, plan.supplierId, products, "scrape");
  await record(runId, `Saved ${counts.seen} products (${counts.created} new, ${counts.pricesChanged} price changes).`, { productsSeen: counts.seen, productsNew: counts.created, pricesChanged: counts.pricesChanged });
  return counts.seen;
}

// remaining is how many more products this run may save before it reaches the supplier's cap.
export async function processTask(runId: string, plan: ScrapePlan, task: ScrapeTask, remaining: number): Promise<TaskResult> {
  try {
    if (task.type === "shopify") {
      const origin = new URL(task.startUrl).origin;
      let products: ReturnType<typeof parseShopifyProducts> = [];
      try {
        const page = await get(runId, plan, shopifyFeedUrl(task.startUrl, task.page), "application/json");
        products = parseShopifyProducts(JSON.parse(page.text), origin);
      } catch (error) {
        if (error instanceof RobotsBlockedError && task.page === 1 && !plan.session) {
          await record(runId, "The site does not allow its product feed to be read. Looking for a sitemap instead.");
          return { seen: 0, newTasks: sitemapTasks(plan, task.startUrl) };
        }
        if (error instanceof PermanentScrapeError) throw error;
        // Not a Shopify store, or the feed is closed. Try the sitemap and page data instead.
        if (task.page === 1 && (error instanceof SyntaxError || (error instanceof FetchStatusError && error.status < 500))) {
          // A trade portal rarely has a sitemap of its trade pages, so the start page itself is read instead.
          if (plan.session) {
            await record(runId, "No product feed found. Reading the start page instead.");
            return { seen: 0, newTasks: [{ type: "ai", url: task.startUrl }] };
          }
          await record(runId, "No product feed found. Looking for a sitemap instead.");
          return { seen: 0, newTasks: sitemapTasks(plan, task.startUrl) };
        }
        throw error;
      }
      if (!products.length) {
        if (task.page === 1) {
          if (plan.session) {
            await record(runId, "The product feed was empty. Reading the start page instead.");
            return { seen: 0, newTasks: [{ type: "ai", url: task.startUrl }] };
          }
          await record(runId, "The product feed was empty. Looking for a sitemap instead.");
          return { seen: 0, newTasks: sitemapTasks(plan, task.startUrl) };
        }
        return { seen: 0, newTasks: [] };
      }
      const seen = await save(runId, plan, products.slice(0, remaining));
      // A full page means there may be more. The run's cap decides whether the next page is fetched.
      return { seen, newTasks: products.length >= SHOPIFY_PAGE_SIZE || products.length > remaining ? [{ ...task, page: task.page + 1 }] : [] };
    }

    if (task.type === "sitemap") {
      // Product sitemaps of large ranges run to tens of megabytes.
      const map = parseSitemap((await get(runId, plan, task.url, "application/xml,text/xml,application/gzip", 48 * 1024 * 1024)).text);
      if (map.sitemaps.length && task.depth < 2) {
        return { seen: 0, newTasks: chooseChildSitemaps(map.sitemaps).map((url) => ({ type: "sitemap", url, depth: task.depth + 1 })) };
      }
      const origin = new URL(task.url).origin;
      let urls = productUrlsFromSitemap(task.url, map.urls, origin).slice(0, plan.maxProducts);
      // Some shops keep every product at the top level of the site with nothing in the address to tell
      // them apart. Those pages are then all read, and only the ones that describe a product are kept.
      const unsure = !urls.length;
      if (unsure) urls = topLevelPages(map.urls, origin).slice(0, plan.maxProducts);
      await record(runId, unsure && urls.length ? `Found ${urls.length} pages in the sitemap that may be products.` : `Found ${urls.length} product pages in the sitemap.`);
      const batches: ScrapeTask[] = [];
      for (let i = 0; i < urls.length; i += PAGE_BATCH) batches.push({ type: "pages", urls: urls.slice(i, i + PAGE_BATCH), ...(unsure ? { unsure } : {}) });
      return { seen: 0, newTasks: batches };
    }

    if (task.type === "pages") {
      const found = [];
      for (const url of task.urls) {
        try {
          const page = await get(runId, plan, url, "text/html");
          const structured = parseJsonLdProducts(page.text, url);
          // The block that describes this page's own product is preferred over related products on the same page.
          const own = structured.find((p) => p.url && new URL(p.url).pathname === new URL(url).pathname) ?? structured[0];
          // Without a product block, the page's preview tags are used, but only where the page is known to be a product.
          // A product block that names no picture borrows the page's preview picture.
          const preview = own && !own.imageUrl ? parseMetaProduct(page.text, url)[0]?.imageUrl ?? null : null;
          // Sizes are often in the page's own text when the product block leaves them out.
          const sizes = own ? (own.sizes ?? parseDimensions(stripHtml(page.text))) : null;
          found.push(...(own ? [{ ...own, url, imageUrl: own.imageUrl ?? preview, sizes, pageRead: true }] : task.unsure ? [] : parseMetaProduct(page.text, url).map((p) => ({ ...p, pageRead: true }))));
        } catch (error) {
          if (error instanceof FetchStatusError && error.status >= 500) throw error;
          await record(runId, `Skipped ${new URL(url).pathname}: ${error instanceof Error ? error.message : "could not be read"}`);
        }
        await wait(400);
      }
      return { seen: found.length ? await save(runId, plan, found.slice(0, remaining)) : 0, newTasks: [] };
    }

    const page = await get(runId, plan, task.url, "text/html");
    const structured = parseJsonLdProducts(page.text, page.url);
    const found = structured.length > 1 ? structured : await extractProductsFromPage(page.text, page.url);
    if (!found.length) await record(runId, `No products were found on ${new URL(task.url).pathname}.`);
    return { seen: found.length ? await save(runId, plan, found.slice(0, remaining)) : 0, newTasks: [] };
  } catch (error) {
    // 4xx answers and blocked addresses will not change on a retry.
    if (error instanceof FetchStatusError && error.status >= 400 && error.status < 500 && error.status !== 429) throw new PermanentScrapeError(error.message);
    if (error instanceof FetchBlockedError && !(error instanceof FetchStatusError)) throw new PermanentScrapeError(error.message);
    throw error;
  }
}

const sitemapTasks = (plan: ScrapePlan, startUrl: string): ScrapeTask[] => sitemapCandidates(startUrl, plan.robots[new URL(startUrl).origin] ?? "").map((url) => ({ type: "sitemap", url, depth: 0 }));

export async function noteTaskFailure(runId: string, task: ScrapeTask, message: string) {
  const where = task.type === "shopify" ? `product feed page ${task.page}` : task.type === "pages" ? `${task.urls.length} product pages` : new URL(task.url).pathname;
  await record(runId, `Could not finish ${where}: ${message}`);
}

export async function finishRun(runId: string, plan: ScrapePlan, outcome: { failures: number; capped: boolean; seen: number }) {
  // Only a complete, clean run is trusted to say a product has gone.
  let discontinued = 0;
  if (!outcome.failures && !outcome.capped && outcome.seen > 0) discontinued = await markDiscontinued(plan.studioId, plan.supplierId, new Date(plan.startedAt));

  // Tell projects about prices that moved and products that went out of stock or were discontinued. Never stops the import.
  const alerts = await raiseAlertsSafely(plan.studioId, plan.supplierId, new Date(plan.startedAt));

  // Stored pictures, style matching vectors and looks are done by the ingest pipeline, which the scrape workflow
  // queues for the whole supplier once this returns (workflows/scrape-supplier.ts). It works through every product
  // still missing them, in batches, until none are left.

  // Sizes are rarely in a product feed. A slice of the products still without any have their own pages read
  // on each run, so a range fills in over a few runs without one run reading thousands of pages.
  let sized = 0;
  try {
    for (let i = 0; i < 3; i++) {
      const result = await fillMissingSizes(plan.studioId, plan.supplierId, { limit: 40, useProxy: plan.useProxy });
      sized += result.sized;
      if (result.stopped || result.checked < 40) break;
    }
  } catch (error) {
    console.error("Reading product sizes failed", error);
  }

  const status = outcome.seen === 0 ? "failed" : outcome.failures || outcome.capped ? "partial" : "succeeded";
  const summary = [
    outcome.capped ? `Stopped at the limit of ${plan.maxProducts} products. Raise the limit in the import settings to bring in more.` : null,
    outcome.failures ? `${outcome.failures === 1 ? "1 part" : `${outcome.failures} parts`} of the site could not be read.` : null,
    outcome.seen === 0 ? "No products were found. Check the start page, or try the other import method." : null,
  ]
    .filter(Boolean)
    .join(" ");
  await db
    .update(scrapeRuns)
    .set({ status, discontinued, finishedAt: new Date(), error: summary || null })
    .where(and(eq(scrapeRuns.id, runId)));
  await record(runId, `Finished. ${discontinued} marked discontinued, ${sized} sizes found${alerts ? `, ${alerts === 1 ? "1 project alert" : `${alerts} project alerts`} raised` : ""}. Preparing products for search and look-alikes in the background.`);
}
