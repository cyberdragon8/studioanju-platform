import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { trendItems, trendSources } from "@/lib/db/schema";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { MAX_ITEMS_PER_SOURCE } from "./cost";
import { isRecent, parseFeed, toStoredItem } from "./feed";
import { FEED_USER_AGENT, robotsAllows } from "./robots";

// Monthly collection: reads each enabled source's official feed and keeps only the headline, link, date, source and
// the feed's own short summary (lib/trends/feed.ts). Pages are never opened, articles never copied, pictures never
// stored. robots.txt is read first and honoured; a site that says no is skipped and the reason is shown on the
// Sources tab. Sources with no feed are reference links and are never fetched.

const FEED_MAX_BYTES = 3 * 1024 * 1024;
const ROBOTS_MAX_BYTES = 256 * 1024;
const PARALLEL = 5;

/** robots.txt for one site, read once per collection. Missing (404) means no rules. */
async function robotsFor(origin: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
  if (!cache.has(origin)) {
    cache.set(
      origin,
      safeFetch(`${origin}/robots.txt`, { maxBytes: ROBOTS_MAX_BYTES, timeoutMs: 10_000, userAgent: FEED_USER_AGENT, accept: "text/plain" })
        .then((r) => r.body.toString("utf8"))
        .catch((error) => {
          // No robots.txt at all allows everything. A site that will not answer is treated the same as one that says no.
          if (error instanceof FetchStatusError && (error.status === 404 || error.status === 410)) return null;
          throw error;
        }),
    );
  }
  return cache.get(origin)!;
}

export type SourceForCollect = { id: string; key: string; name: string; feedUrl: string };

/** Reads one feed and returns what may be kept. Throws with a short reason when the feed cannot be read. */
export async function readFeed(source: SourceForCollect, now: Date, robotsCache = new Map<string, Promise<string | null>>()) {
  const url = new URL(source.feedUrl);
  const robots = await robotsFor(url.origin, robotsCache).catch(() => {
    throw new Error("The site's robots.txt could not be read, so its feed was skipped.");
  });
  if (!robotsAllows(robots, `${url.pathname}${url.search}`)) throw new Error("The site's robots.txt asks readers like ours not to read this feed.");
  const response = await safeFetch(url.toString(), { maxBytes: FEED_MAX_BYTES, timeoutMs: 15_000, userAgent: FEED_USER_AGENT, accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" });
  const text = response.body.toString("utf8");
  const raw = parseFeed(text);
  if (!raw.length && !/<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 4000))) throw new Error("That address is not an RSS or Atom feed.");
  return raw
    .map((r) => toStoredItem(r, source))
    .filter((i): i is NonNullable<typeof i> => i !== null && isRecent(i, now))
    .slice(0, MAX_ITEMS_PER_SOURCE);
}

export type CollectResult = { sources: number; read: number; added: number; failed: number };

/** Collects every enabled feed of one studio. Each source records when it was read and any problem. */
export async function collectFeeds(studioId: string, now = new Date()): Promise<CollectResult> {
  const sources = await db
    .select({ id: trendSources.id, key: trendSources.key, name: trendSources.name, feedUrl: trendSources.feedUrl })
    .from(trendSources)
    .where(and(eq(trendSources.studioId, studioId), eq(trendSources.enabled, true), isNotNull(trendSources.feedUrl)));
  const robotsCache = new Map<string, Promise<string | null>>();
  const result: CollectResult = { sources: sources.length, read: 0, added: 0, failed: 0 };
  for (let i = 0; i < sources.length; i += PARALLEL) {
    await Promise.all(
      sources.slice(i, i + PARALLEL).map(async (s) => {
        try {
          const items = await readFeed({ ...s, feedUrl: s.feedUrl! }, now, robotsCache);
          result.read += 1;
          if (items.length) {
            const inserted = await db
              .insert(trendItems)
              .values(items.map((item) => ({ studioId, sourceId: s.id, kind: "feed" as const, title: item.title, url: item.url, publishedAt: item.publishedAt, summary: item.summary, key: item.key })))
              .onConflictDoNothing()
              .returning({ id: trendItems.id });
            result.added += inserted.length;
          }
          await db.update(trendSources).set({ lastCollectedAt: now, lastError: null, updatedAt: now }).where(eq(trendSources.id, s.id));
        } catch (error) {
          result.failed += 1;
          const reason = error instanceof Error ? error.message : "The feed could not be read.";
          await db.update(trendSources).set({ lastError: reason.slice(0, 200), updatedAt: now }).where(eq(trendSources.id, s.id));
        }
      }),
    );
  }
  return result;
}
