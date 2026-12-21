import "server-only";
import { extractProductPage } from "@/lib/ai/extract-product-page";
import { FetchBlockedError, FetchStatusError, safeFetch, type SafeResponse } from "@/lib/net/safe-fetch";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";
import { robotsAllows } from "@/lib/scraping/site";
import { documentLinks, extractFromHtml, fillGaps, looksLikeBlockPage, mergeShopify, shopifyProductJsonUrl, type ClippedPage } from "./extract";
import { safeError } from "@/lib/log/safe-error";

// Reads one product page a signed-in designer asked for. It visits as itself, follows the site's rules for
// automated visitors, and never goes around a refusal: no proxy, no pretending to be a browser, no retries
// from another address. When a site says no, the designer is told so and can enter the product by hand.

export const CLIP_USER_AGENT = BOT_USER_AGENT;
const PAGE_BYTES = 3 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 12000;

export type ClipFailure = "invalid" | "robots" | "refused" | "not_found" | "unreachable" | "not_a_page" | "nothing_found";

export class ClipFetchError extends Error {
  constructor(
    public code: ClipFailure,
    message: string,
  ) {
    super(message);
  }
}

// Browser tests read a pretend product page served by the app itself, which the address checks would
// rightly refuse. Only that one path on the local machine is let through, and never in production.
const TEST_PAGE = /^http:\/\/(localhost|127\.0\.0\.1):\d+\/api\/clipper\/test-page\//;
export const testPagesOn = () => process.env.CLIPPER_TEST_PAGES === "1" && process.env.NODE_ENV !== "production";

// One direct request as ourselves. Also used to copy a clipped product's pictures and files.
export async function clipGet(url: string, accept: string, maxBytes: number, timeoutMs = PAGE_TIMEOUT_MS): Promise<SafeResponse> {
  if (testPagesOn() && TEST_PAGE.test(url)) {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": CLIP_USER_AGENT, Accept: accept } });
    if (!response.ok) throw new FetchStatusError(response.status);
    return { url, contentType: (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), body: Buffer.from(await response.arrayBuffer()).subarray(0, maxBytes) };
  }
  // No fetchImpl is passed, so the request always goes direct. The paid proxy is for supplier imports only.
  return safeFetch(url, { maxBytes, accept, timeoutMs, userAgent: CLIP_USER_AGENT });
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

async function robotsFor(origin: string): Promise<string> {
  if (testPagesOn() && TEST_PAGE.test(`${origin}/api/clipper/test-page/`)) return "";
  try {
    return (await clipGet(`${origin}/robots.txt`, "text/plain", 512 * 1024, 8000)).body.toString("utf8");
  } catch (error) {
    // A site with no robots file allows everything. Any other answer means its rules are unknown.
    if (error instanceof FetchStatusError && error.status >= 400 && error.status < 500 && error.status !== 429) return "";
    if (error instanceof FetchBlockedError && !(error instanceof FetchStatusError)) throw new ClipFetchError("invalid", error.message);
    throw new ClipFetchError("unreachable", `${hostOf(origin)} could not be reached to check its rules for automated visitors, so the page was not opened. Try again shortly, or enter the product by hand.`);
  }
}

function assertAllowed(robots: string, url: string) {
  const u = new URL(url);
  if (!robotsAllows(robots, u.pathname + u.search)) throw new ClipFetchError("robots", `${hostOf(url)} asks automated visitors not to read this page, so it was not opened. Enter the product by hand, or use the Web Clipper while you look at the page yourself.`);
}

function explain(error: unknown, url: string): ClipFetchError {
  if (error instanceof ClipFetchError) return error;
  const host = hostOf(url);
  if (error instanceof FetchStatusError) {
    if ([401, 403, 407, 429, 451, 503].includes(error.status)) return new ClipFetchError("refused", `${host} would not let this page be read automatically (it answered ${error.status}). Studio Anju does not work around a site's block. Enter the product by hand, or use the Web Clipper while you look at the page yourself.`);
    if (error.status === 404 || error.status === 410) return new ClipFetchError("not_found", `${host} says that page does not exist. Check the link and try again.`);
    return new ClipFetchError("unreachable", `${host} could not show that page just now (it answered ${error.status}). Try again shortly, or enter the product by hand.`);
  }
  if (error instanceof FetchBlockedError) return new ClipFetchError("invalid", error.message);
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return new ClipFetchError("unreachable", `${host} took too long to answer. Try again shortly, or enter the product by hand.`);
  return new ClipFetchError("unreachable", `${host} could not be reached. Check the link, or enter the product by hand.`);
}

export type ReadResult = { page: ClippedPage; url: string };

export async function readProductPage(input: string): Promise<ReadResult> {
  let start: URL;
  try {
    start = new URL(input);
  } catch {
    throw new ClipFetchError("invalid", "That is not a valid web address.");
  }
  if (start.protocol !== "https:" && start.protocol !== "http:") throw new ClipFetchError("invalid", "Only web links starting with http or https can be used.");

  let response: SafeResponse;
  let robots: string;
  try {
    robots = await robotsFor(start.origin);
    assertAllowed(robots, start.toString());
    response = await clipGet(start.toString(), "text/html,application/xhtml+xml", PAGE_BYTES);
    // A redirect can land on another site. Its rules are checked too before anything is read.
    if (new URL(response.url).origin !== start.origin) robots = await robotsFor(new URL(response.url).origin);
    if (response.url !== start.toString()) assertAllowed(robots, response.url);
  } catch (error) {
    throw explain(error, start.toString());
  }

  const url = response.url;
  if (response.contentType && !/html|xml/.test(response.contentType)) throw new ClipFetchError("not_a_page", "That link is a file, not a product page. Paste the link to the page that shows the product.");
  const html = response.body.toString("utf8");
  if (looksLikeBlockPage(html)) throw new ClipFetchError("refused", `${hostOf(url)} showed a check for automated visitors in place of the page. Studio Anju does not work around a site's block. Enter the product by hand, or use the Web Clipper while you look at the page yourself.`);

  let page = extractFromHtml(html, url);

  // Shopify shops publish the same product as JSON beside the page. One more polite request fills the gallery and options.
  const feed = shopifyProductJsonUrl(url, html);
  if (feed && robotsAllows(robots, new URL(feed).pathname)) {
    try {
      const json = await clipGet(feed, "application/json", 1024 * 1024, 8000);
      page = mergeShopify(page, JSON.parse(json.body.toString("utf8")), url);
    } catch {
      // The page itself was read. The feed is a bonus.
    }
  }

  // The AI reader is the fallback: for a page with no product data, or one whose data has no price.
  if (!page || page.priceCents == null) {
    try {
      const read = await extractProductPage(html, url);
      if (read) page = page ? fillGaps(page, read) : { ...read, documents: documentLinks(html, url) };
    } catch (error) {
      console.error("Reading a product page with AI failed", safeError(error));
    }
  }
  if (!page) throw new ClipFetchError("nothing_found", "No product could be found on that page. Check it is the page for one product, or enter the product by hand.");
  return { page, url };
}
