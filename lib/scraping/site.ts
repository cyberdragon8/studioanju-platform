import { BOT_NAME, EARLIER_BOT_NAMES } from "@/lib/net/user-agent";
import { decodeEntities } from "./entities";

// Helpers for finding a site's pages politely: its sitemap and its robots rules. Pure functions.

export function parseSitemap(xml: string): { sitemaps: string[]; urls: string[] } {
  const locs = (block: string) => [...block.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
  if (/<sitemapindex/i.test(xml)) return { sitemaps: locs(xml), urls: [] };
  return { sitemaps: [], urls: [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)].flatMap((m) => locs(m[1]).slice(0, 1)) };
}

// Each page a sitemap lists with its lastmod, the date the site says the page last changed. Null when it gives none
// or gives one that is not a date.
export function parseSitemapEntries(xml: string): { url: string; lastmod: string | null }[] {
  const out: { url: string; lastmod: string | null }[] = [];
  for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/i.exec(block[1]);
    if (!loc) continue;
    const raw = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(block[1])?.[1];
    const time = raw ? Date.parse(raw) : NaN;
    out.push({ url: decodeEntities(loc[1]), lastmod: Number.isNaN(time) ? null : new Date(time).toISOString() });
  }
  return out;
}

export const looksLikeProductUrl = (url: string) => /\/(products?|p|item|shop)\/[^/?#]+\/?(\?.*)?$/i.test(new URL(url).pathname + new URL(url).search) && !/\.(jpg|jpeg|png|webp|gif|pdf)$/i.test(url);

const ASSET = /\.(jpe?g|png|webp|gif|svg|pdf|zip|mp4|css|js|xml|gz)(\?.*)?$/i;

// The product pages listed in one sitemap. A sitemap that is named as the product sitemap is trusted to
// list product pages whatever their addresses look like. In any other sitemap the address has to look like one.
export function productUrlsFromSitemap(sitemapUrl: string, urls: string[], origin: string): string[] {
  const named = /product/i.test(sitemapUrl);
  const kept = urls.filter((u) => {
    try {
      const parsed = new URL(u);
      if (parsed.origin !== origin || ASSET.test(parsed.pathname) || /^\/(assets?|media|static)\//i.test(parsed.pathname) || parsed.pathname === "/") return false;
      return named ? true : looksLikeProductUrl(u);
    } catch {
      return false;
    }
  });
  return [...new Set(kept)];
}

// Pages that sit directly under the site's home page, such as /oak-dining-table. Section pages, which end
// in a slash, are left out.
export function topLevelPages(urls: string[], origin: string): string[] {
  const kept = urls.filter((u) => {
    try {
      const parsed = new URL(u);
      return parsed.origin === origin && /^\/[^/]+$/.test(parsed.pathname) && !ASSET.test(parsed.pathname);
    } catch {
      return false;
    }
  });
  return [...new Set(kept)];
}

// The sitemaps a site names in its robots.txt.
export function sitemapsFromRobots(robotsTxt: string): string[] {
  const found: string[] = [];
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const match = /^\s*sitemap\s*:\s*(\S+)/i.exec(raw);
    if (!match) continue;
    try {
      found.push(new URL(match[1]).toString());
    } catch {
      // A line that is not an address is skipped.
    }
  }
  return [...new Set(found)];
}

// Where to look for a site's sitemap, best guess first. The site's own robots.txt list is preferred. A start
// page inside a section of the site, such as a country store at /au, keeps only that section's sitemaps.
export function sitemapCandidates(startUrl: string, robotsTxt: string): string[] {
  const start = new URL(startUrl);
  const section = start.pathname.replace(/\/+$/, "");
  // Sites often list the plain http address. The same host over https is used instead.
  const listed = sitemapsFromRobots(robotsTxt)
    .map((u) => {
      const parsed = new URL(u);
      if (parsed.hostname.replace(/^www\./, "") === start.hostname.replace(/^www\./, "")) {
        parsed.protocol = start.protocol;
        parsed.host = start.host;
      }
      return parsed.toString();
    })
    .filter((u) => new URL(u).origin === start.origin);
  if (section) {
    const inSection = listed.filter((u) => new URL(u).pathname.startsWith(`${section}/`));
    if (inSection.length) return inSection.slice(0, 5);
    return [`${start.origin}${section}/sitemap.xml`];
  }
  return listed.length ? listed.slice(0, 5) : [`${start.origin}/sitemap.xml`];
}

// Which of the sitemaps listed in an index to read. Product sitemaps are all read. Without any, the first few are.
export function chooseChildSitemaps(sitemaps: string[]): string[] {
  const product = sitemaps.filter((u) => /product/i.test(u));
  return product.length ? product.slice(0, 60) : sitemaps.slice(0, 10);
}

export const AGENT = BOT_NAME;

// Reads robots.txt and answers whether our crawler may fetch a path. A group naming the reader (by its name now or
// the name it used before) applies; without one, the group for every crawler ("*") does. Follows the longest
// matching rule.
export function robotsAllows(robotsTxt: string, path: string, agent = AGENT): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const split = line.indexOf(":");
    if (split < 0) continue;
    const field = line.slice(0, split).trim().toLowerCase();
    const value = line.slice(split + 1).trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    } else lastWasAgent = false;
  }
  const names = [agent, ...(agent === AGENT ? EARLIER_BOT_NAMES : [])].map((n) => n.toLowerCase());
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && names.some((n) => n.includes(a))));
  const applicable = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));

  let best: { allow: boolean; length: number } | null = null;
  for (const rule of applicable.flatMap((g) => g.rules)) {
    const regex = new RegExp(`^${rule.pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
    if (regex.test(path) && (!best || rule.pattern.length > best.length || (rule.pattern.length === best.length && rule.allow))) best = { allow: rule.allow, length: rule.pattern.length };
  }
  return best ? best.allow : true;
}

// The usual places a site keeps its sitemap. Tried in turn when the sitemap a site names in its robots.txt, or the
// first guess, is missing.
const USUAL_SITEMAPS = ["/sitemap.xml", "/sitemap_index.xml", "/product-sitemap.xml"];

// Where else to look for a sitemap once the first choice turns out to be missing. A start page inside a section of the
// site looks in that section first. Addresses already being read are left out.
export function fallbackSitemaps(startUrl: string, alreadyTried: string[]): string[] {
  const start = new URL(startUrl);
  const section = start.pathname.replace(/\/+$/, "");
  const places = [...(section ? USUAL_SITEMAPS.map((p) => `${start.origin}${section}${p}`) : []), ...USUAL_SITEMAPS.map((p) => `${start.origin}${p}`)];
  const tried = new Set(alreadyTried.map((u) => new URL(u).toString()));
  return [...new Set(places)].filter((u) => !tried.has(u));
}

// Pages that are plainly not products, whatever their address looks like.
const NOT_PRODUCT = /^\/(cart|checkout|account|customer|login|sign-?in|sign-?up|register|search|contact|about|blog|news|journal|faq|privacy|privacy-policy|terms|policies|pages|careers|wishlist|showrooms?|stockists?|gallery)(\/|$)/i;
const PRODUCT_SECTION = /^\/(p|products?|items?|shop)\/[^/]+/i;
// Filter and listing pages inside a range, such as /current-range/tags/round or /sofas/page/2.
const LISTING_PART = /\/(tags?|category|categories|filter|filters|sort|page)(\/|$)/i;

/**
 * The product pages a range or collection page links to. A link counts when it stays on the same site and either sits
 * under the range page's own address (such as /limited-edition/adonis-gilded from /limited-edition) or under a product
 * section such as /p/ or /products/. Links to a page that other links on the page sit under, such as a range at /p/vida
 * next to /p/vida/sonoma, are left out, so only the products themselves are read. robots.txt is honoured.
 */
export function productLinksOnPage(html: string, pageUrl: string, robotsTxt = ""): string[] {
  const page = new URL(pageUrl);
  const host = page.hostname.replace(/^www\./, "");
  const own = page.pathname.replace(/\/+$/, "");
  const found = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities((match[1] ?? match[2]).trim()), page);
    } catch {
      continue;
    }
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.hostname.replace(/^www\./, "") !== host) continue;
    const path = url.pathname.replace(/\/+$/, "");
    if (!path || path === own || ASSET.test(path) || NOT_PRODUCT.test(path) || LISTING_PART.test(path)) continue;
    const underPage = Boolean(own) && path.startsWith(`${own}/`);
    if (!underPage && !PRODUCT_SECTION.test(path) && !looksLikeProductUrl(url.toString())) continue;
    if (!robotsAllows(robotsTxt, path)) continue;
    found.add(`${page.origin}${path}`);
  }
  const all = [...found];
  const paths = all.map((u) => new URL(u).pathname);
  return all.filter((u) => {
    const path = new URL(u).pathname;
    return !paths.some((other) => other !== path && other.startsWith(`${path}/`));
  });
}

// How many product pages a page links to under its own address. A page with several is a range page, not a product.
export const linkedChildren = (html: string, pageUrl: string): number => {
  const own = new URL(pageUrl).pathname.replace(/\/+$/, "");
  return own ? productLinksOnPage(html, pageUrl).filter((u) => new URL(u).pathname.startsWith(`${own}/`)).length : 0;
};
