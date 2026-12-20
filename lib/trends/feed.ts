// Reading RSS and Atom feeds, and what is kept from each item. Pure, so it is unit tested.
//
// Only what a feed offers for syndication is read, and only five things are kept: the headline, the link, the date,
// the source, and the short summary the feed itself gives (its description or summary, never content:encoded, the
// full article). Pictures, authors, categories and article text are dropped, and the summary is cut to a few
// sentences. See toStoredItem.

/** One item as read from a feed, before anything is dropped. Feeds carry much more; only these are read at all. */
export type RawFeedItem = { title: string; link: string | null; id: string | null; date: string | null; summary: string | null };

/** What is stored for a feed item. Nothing else is ever kept. */
export type StoredFeedItem = { title: string; url: string; publishedAt: Date | null; summary: string | null; source: string; key: string };

/** The fields a stored feed item has, for the test that nothing else slips in. */
export const STORED_FEED_FIELDS = ["title", "url", "publishedAt", "summary", "source", "key"] as const;

export const MAX_TITLE = 240;
export const MAX_SUMMARY = 360;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "...", mdash: ", ", ndash: ", ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"' };

/** Decodes the common named entities and every numeric one. Dashes become commas (no dashes in the app's text). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return "";
      if (n === 0x2013 || n === 0x2014) return ", ";
      return String.fromCodePoint(n);
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const unwrapCdata = (text: string) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

/** Plain text from a bit of feed HTML: no tags, no pictures, no scripts, entities decoded, spaces tidied. */
export function plainText(html: string | null | undefined): string {
  if (!html) return "";
  const once = unwrapCdata(html);
  // Escaped HTML inside a description is common: decode once, then strip what that reveals.
  const decoded = /&lt;[a-z/!]/i.test(once) ? decodeEntities(once) : once;
  return decodeEntities(
    decoded
      .replace(/<(script|style|figure|figcaption|iframe|noscript)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[–—]/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

/** Cuts text at a word near `max` characters, ending in "..." when it was cut. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}

function tag(block: string, name: string): string | null {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i");
  const m = block.match(re);
  return m ? unwrapCdata(m[1]).trim() : null;
}

function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const attr = (attrs: string, name: string) => attrs.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1] ?? null;
  const alternate = links.find((a) => !attr(a, "rel") || attr(a, "rel") === "alternate");
  return alternate ? attr(alternate, "href") : null;
}

/** The items of an RSS 2.0, RSS 1.0 or Atom feed, at most `max`. Anything that is not a feed gives none. */
export function parseFeed(xml: string, max = 60): RawFeedItem[] {
  const text = xml.slice(0, 3_000_000);
  const isAtom = /<feed[\s>]/i.test(text.slice(0, 2000)) && !/<rss[\s>]/i.test(text.slice(0, 2000));
  const blocks = [...text.matchAll(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]).slice(0, max);
  return blocks.map((block) => {
    if (isAtom) {
      return {
        title: plainText(tag(block, "title")),
        link: atomLink(block),
        id: tag(block, "id"),
        date: tag(block, "published") ?? tag(block, "updated"),
        summary: tag(block, "summary"),
      };
    }
    const link = tag(block, "link");
    return {
      title: plainText(tag(block, "title")),
      link: link ? decodeEntities(link) : null,
      id: tag(block, "guid"),
      date: tag(block, "pubDate") ?? tag(block, "dc:date") ?? tag(block, "published") ?? tag(block, "updated"),
      // The feed's own short description. Never content:encoded, which is the whole article.
      summary: tag(block, "description") ?? tag(block, "summary"),
    };
  });
}

const httpUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** A short stable key for an item, from its link (or id), so the same item is never kept twice. */
export function itemKey(sourceKey: string, link: string): string {
  // FNV-1a, twice with different seeds, as 16 hex characters. Not for security, only to tell items apart.
  const hash = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < link.length; i++) {
      h ^= link.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `feed:${sourceKey}:${hash(0x811c9dc5)}${hash(0x01000193)}`;
}

/**
 * The only thing ever stored from a feed item: headline, link, date, source and the feed's own short summary, as
 * plain text and cut short. Null for an item with no headline or no web link. Whatever else the item carried is gone.
 */
export function toStoredItem(raw: RawFeedItem, source: { key: string; name: string }): StoredFeedItem | null {
  const title = clip(plainText(raw.title), MAX_TITLE);
  const url = httpUrl(raw.link) ?? httpUrl(raw.id);
  if (!title || !url) return null;
  const when = raw.date ? new Date(raw.date.trim()) : null;
  const summary = clip(plainText(raw.summary), MAX_SUMMARY);
  return { title, url, publishedAt: when && Number.isFinite(when.getTime()) ? when : null, summary: summary || null, source: source.name, key: itemKey(source.key, url) };
}

/** Whether an item is recent enough for this month's brief: dated within `days`, or undated (kept, it is new to us). */
export const isRecent = (item: Pick<StoredFeedItem, "publishedAt">, now: Date, days = 45) => !item.publishedAt || now.getTime() - item.publishedAt.getTime() <= days * 86_400_000;
