// New and changed: which product pages and feed products a weekly update reads again, and which it skips because
// nothing about them has moved. Pure, so the tests can check the rules.
//
// Page by page suppliers: the sitemap is read every time, but a product page is read only when it is new, when the
// sitemap's lastmod is later than our last read, or when its product is marked discontinued. A sitemap that gives no
// lastmod has its known pages read in a rolling slice, about a quarter each week, so every price is checked roughly
// monthly. A full refresh reads every page.
//
// Shopify suppliers: the feed is read every time (one light request per 250 products), but a product whose version
// (its updated_at plus a fingerprint of its prices and stock) matches what we saved is skipped.

/** About this share of known pages without a lastmod is read again on each update. */
export const ROLLING_SHARE = 4;
/** A page read within this many days is never in the rolling slice, so a nightly schedule does not read it daily. */
export const ROLLING_MIN_AGE_DAYS = 6;

export type ListedPage = { url: string; lastmod: string | null };
export type KnownPage = { lastmod: Date | null; lastReadAt: Date | null };

export type PageChoice = {
  /** Pages to read, new ones first. */
  read: string[];
  /** Pages left alone this time. Their products are still listed, so they are not discontinued. */
  skipped: string[];
  counts: { new: number; changed: number; rolling: number; unchanged: number };
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function choosePagesToRead(listed: ListedPage[], known: Map<string, KnownPage>, options: { full: boolean; now: Date; discontinued?: Set<string> }): PageChoice {
  const fresh: string[] = [];
  const changed: string[] = [];
  const undated: { url: string; lastReadAt: number }[] = [];
  const unchanged: string[] = [];
  for (const page of listed) {
    const record = known.get(page.url);
    if (!record?.lastReadAt) {
      fresh.push(page.url);
      continue;
    }
    if (options.full || options.discontinued?.has(page.url)) {
      changed.push(page.url);
      continue;
    }
    if (page.lastmod) {
      if (new Date(page.lastmod).getTime() > record.lastReadAt.getTime()) changed.push(page.url);
      else unchanged.push(page.url);
      continue;
    }
    undated.push({ url: page.url, lastReadAt: record.lastReadAt.getTime() });
  }

  // The rolling slice: the known pages without a lastmod that were read longest ago, about a quarter of them.
  const cutoff = options.now.getTime() - ROLLING_MIN_AGE_DAYS * DAY_MS;
  const quota = Math.ceil(undated.length / ROLLING_SHARE);
  const due = undated
    .filter((p) => p.lastReadAt <= cutoff)
    .sort((a, b) => a.lastReadAt - b.lastReadAt || a.url.localeCompare(b.url))
    .slice(0, quota)
    .map((p) => p.url);
  const dueSet = new Set(due);
  for (const p of undated) if (!dueSet.has(p.url)) unchanged.push(p.url);

  return {
    read: [...fresh, ...changed, ...due],
    skipped: unchanged,
    counts: { new: fresh.length, changed: changed.length, rolling: due.length, unchanged: unchanged.length },
  };
}

export type StoredProduct = { sourceVersion: string | null; discontinuedAt: Date | null };

/**
 * Splits feed products into those to save and those whose version matches what we saved. A product that is new,
 * has no saved version, or is marked discontinued is always saved. A full refresh saves everything.
 */
export function splitUnchanged<T extends { externalId: string; sourceVersion?: string | null }>(found: T[], stored: Map<string, StoredProduct>, full: boolean): { save: T[]; unchanged: T[] } {
  if (full) return { save: found, unchanged: [] };
  const save: T[] = [];
  const unchanged: T[] = [];
  for (const product of found) {
    const before = stored.get(product.externalId);
    if (before && product.sourceVersion && before.sourceVersion === product.sourceVersion && !before.discontinuedAt) unchanged.push(product);
    else save.push(product);
  }
  return { save, unchanged };
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;

/** The log line for a sitemap: "Checked 882 pages: 12 new, 30 changed, 840 unchanged." */
export function pageChoiceText(choice: PageChoice, full: boolean, where = "in the sitemap"): string {
  const total = choice.read.length + choice.skipped.length;
  if (full) return `Full refresh: reading all ${plural(total, "page", "pages")} (${choice.counts.new.toLocaleString("en-AU")} new).`;
  const parts = [`${choice.counts.new.toLocaleString("en-AU")} new`, `${choice.counts.changed.toLocaleString("en-AU")} changed`];
  if (choice.counts.rolling) parts.push(`${choice.counts.rolling.toLocaleString("en-AU")} due for a price check`);
  parts.push(`${choice.counts.unchanged.toLocaleString("en-AU")} unchanged`);
  return `Checked ${plural(total, "page", "pages")} ${where}: ${parts.join(", ")}. Reading ${plural(choice.read.length, "page", "pages")}.`;
}
