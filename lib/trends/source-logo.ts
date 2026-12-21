import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/lib/db";
import { trendSources } from "@/lib/db/schema";
import { isMissingTable } from "@/lib/learn/db-errors";
import { sniffImage } from "@/lib/inspiration/image-type";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";
import { backgroundFor, pngsFromIco, sanitiseSvg } from "@/lib/suppliers/logo-parse";
import { trendsReady } from "./ready";
import { bitmapFromIco, findSourceIcon, isStockIcon, sourceHomeAddresses, type IconFetcher, type IconResult } from "./source-logo-pick";

// Each trend source's small logo: its site icon, read once from its home page (lib/trends/source-logo-pick.ts) and
// kept as a 128px PNG in private storage. The browser only ever loads it from our own address
// (app/api/trends/sources/[sourceId]/logo), never from the publisher's site. A source with no logo shows its
// initials. The logo columns have their own migration: until it is run nothing here reads or writes them, and no
// site is fetched.

const LOGO_PX = 128;
const MAX_ICON_BYTES = 1024 * 1024;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_ROBOTS_BYTES = 256 * 1024;
// A source with no usable icon is looked at again after this many days, never sooner.
const RETRY_DAYS = 30;

let ready: { value: boolean; at: number } | null = null;

/** Whether the logo columns exist on trend_sources. A yes is kept for good; a no is checked again after five minutes. */
export async function sourceLogosReady(): Promise<boolean> {
  if (ready && (ready.value || Date.now() - ready.at < 5 * 60_000)) return ready.value;
  try {
    if (!(await trendsReady())) {
      ready = { value: false, at: Date.now() };
      return false;
    }
    const rows = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'trend_sources' and column_name in ('logo_pathname', 'logo_checked_at')`,
    );
    ready = { value: Number(rows.rows[0]?.n ?? 0) === 2, at: Date.now() };
  } catch {
    ready = { value: false, at: Date.now() };
  }
  return ready.value;
}

/** The address a stored logo is served from. It changes with each new file, so browsers may keep it for a week. */
export function sourceLogoSrc(sourceId: string, pathname: string): string {
  const version = pathname.match(/logo-([0-9a-f]{8})/)?.[1] ?? "1";
  return `/api/trends/sources/${sourceId}/logo?v=${version}`;
}

/** The studio's stored source logos by source id, and every source's id by its name in lower case. */
export type SourceLogoIndex = { logos: Record<string, string>; ids: Record<string, string> };

/**
 * Each source's logo address by its id, and each source's id by its name in lower case, so a mark given only a name
 * (an older brief's Where It Comes From) still finds the same logo as the Sources list. Empty before the migration
 * and on any trouble: the initials show.
 */
export async function loadSourceLogos(studioId: string): Promise<SourceLogoIndex> {
  const empty: SourceLogoIndex = { logos: {}, ids: {} };
  if (!(await sourceLogosReady())) return empty;
  try {
    const rows = await db.select({ id: trendSources.id, name: trendSources.name, pathname: trendSources.logoPathname }).from(trendSources).where(eq(trendSources.studioId, studioId));
    const index: SourceLogoIndex = { logos: {}, ids: {} };
    for (const r of rows) {
      index.ids[r.name.trim().toLowerCase()] = r.id;
      if (r.pathname) index.logos[r.id] = sourceLogoSrc(r.id, r.pathname);
    }
    return index;
  } catch (error) {
    if (!isMissingTable(error)) console.error("Reading trend source logos failed", error instanceof Error ? error.message : error);
    return empty;
  }
}

/** The stored file for one source's logo, for the route that serves it. */
export async function sourceLogoFile(studioId: string, sourceId: string): Promise<string | null> {
  if (!(await sourceLogosReady())) return null;
  try {
    const [row] = await db
      .select({ pathname: trendSources.logoPathname })
      .from(trendSources)
      .where(and(eq(trendSources.studioId, studioId), eq(trendSources.id, sourceId)))
      .limit(1);
    return row?.pathname ?? null;
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

/** Removes a source's stored logo file, before the source itself is removed. Quiet when there is none. */
export async function deleteSourceLogo(studioId: string, sourceId: string): Promise<void> {
  const pathname = await sourceLogoFile(studioId, sourceId).catch(() => null);
  if (pathname) await del(pathname).catch(() => undefined);
}

/**
 * Turns a downloaded icon into the logo we keep: a 128px square PNG, the icon centred and never cropped, on white,
 * or on near black when the icon is a pale shape on a clear background that would vanish on white. SVGs are cleaned
 * before they are drawn. Null when the file is not a picture we can read.
 */
export async function readIcon(bytes: Uint8Array): Promise<{ input: Buffer; size: number; vector: boolean } | null> {
  const buffer = Buffer.from(bytes);
  let input: Buffer | null = null;
  let vector = false;
  const bitmap = sniffImage(buffer) || pngsFromIco(buffer).length ? null : bitmapFromIco(buffer);
  if (sniffImage(buffer)) input = buffer;
  else if (pngsFromIco(buffer).length) input = Buffer.from(pngsFromIco(buffer)[0]);
  else if (bitmap) input = await sharp(Buffer.from(bitmap.rgba), { raw: { width: bitmap.width, height: bitmap.height, channels: 4 } }).png().toBuffer().catch(() => null);
  else {
    const text = buffer.subarray(0, MAX_ICON_BYTES).toString("utf8");
    const clean = /<svg\b/i.test(text) ? sanitiseSvg(text) : null;
    if (clean) {
      input = Buffer.from(clean, "utf8");
      vector = true;
    }
  }
  if (!input) return null;
  try {
    const meta = await sharp(input, { density: vector ? 288 : undefined, limitInputPixels: 25_000_000 }).metadata();
    if (!meta.width || !meta.height) return null;
    return { input, size: vector ? Number.POSITIVE_INFINITY : Math.max(meta.width, meta.height), vector };
  } catch {
    return null;
  }
}

export async function iconToLogo(bytes: Uint8Array): Promise<Buffer | null> {
  const icon = await readIcon(bytes);
  if (!icon) return null;
  try {
    const fitted = await sharp(icon.input, { density: icon.vector ? 288 : undefined, limitInputPixels: 25_000_000, animated: false })
      .ensureAlpha()
      .resize(LOGO_PX, LOGO_PX, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" })
      .png()
      .toBuffer();
    const raw = await sharp(fitted).ensureAlpha().raw().toBuffer();
    return await sharp(fitted).flatten({ background: backgroundFor(raw) }).png({ compressionLevel: 9 }).toBuffer();
  } catch {
    return null;
  }
}

/** The finder's requests, made as the platform's one plainly named reader, never through a proxy, never signed in. */
const fetcher: IconFetcher = {
  async text(url, accept) {
    try {
      const r = await safeFetch(url, { maxBytes: url.endsWith("/robots.txt") ? MAX_ROBOTS_BYTES : MAX_PAGE_BYTES, accept, timeoutMs: 15_000, userAgent: BOT_USER_AGENT });
      return { status: 200, url: r.url, text: r.body.toString("utf8") };
    } catch (error) {
      if (error instanceof FetchStatusError) return { status: error.status, url, text: "" };
      throw error;
    }
  },
  async bytes(url) {
    try {
      const r = await safeFetch(url, { maxBytes: MAX_ICON_BYTES, accept: "image/png,image/svg+xml,image/x-icon,image/webp,image/*;q=0.8", timeoutMs: 15_000, userAgent: BOT_USER_AGENT });
      return { status: 200, body: r.body };
    } catch (error) {
      if (error instanceof FetchStatusError) return { status: error.status, body: new Uint8Array() };
      throw error;
    }
  },
  async measure(body) {
    if (isStockIcon(createHash("sha256").update(body).digest("hex"))) return null;
    const icon = await readIcon(body);
    return icon ? { size: icon.size } : null;
  },
};

const due = () => and(isNull(trendSources.logoPathname), or(isNull(trendSources.logoCheckedAt), lt(trendSources.logoCheckedAt, sql`now() - make_interval(days => ${RETRY_DAYS})`)));

const running = new Set<string>();

/**
 * Looks for the logo of each source that has none yet: never looked at, or looked at and none found more than a month
 * ago. One source at a time, and one look per site in a run (sources on the same site share it), until the time runs
 * out. Each source is marked as looked at before its site is asked, so two runs never ask the same site twice.
 * Never throws, and does nothing before the migration. Called after the Trends page is shown and by the monthly job.
 */
export async function fetchSourceLogos(studioId: string, options: { limit?: number; budgetMs?: number } = {}): Promise<{ tried: number; found: number }> {
  const result = { tried: 0, found: 0 };
  if (running.has(studioId)) return result;
  running.add(studioId);
  try {
    if (!(await sourceLogosReady())) return result;
    const sources = await db
      .select({ id: trendSources.id, website: trendSources.website })
      .from(trendSources)
      .where(and(eq(trendSources.studioId, studioId), due()))
      .orderBy(sql`${trendSources.logoCheckedAt} asc nulls first`, asc(trendSources.name))
      .limit(options.limit ?? 40);
    if (!sources.length) return result;
    const stopAt = Date.now() + (options.budgetMs ?? 45_000);
    const bySite = new Map<string, { icon: IconResult; png: Buffer | null }>();
    for (const source of sources) {
      if (Date.now() > stopAt) break;
      const home = sourceHomeAddresses(source.website)[0];
      const site = home ? new URL(home).origin : `none:${source.id}`;
      const claimed = await db
        .update(trendSources)
        .set({ logoCheckedAt: new Date() })
        .where(and(eq(trendSources.id, source.id), due()))
        .returning({ id: trendSources.id });
      if (!claimed.length) continue;
      result.tried++;
      let found = bySite.get(site);
      if (!found) {
        const icon = await findSourceIcon(source.website, fetcher).catch((): IconResult => ({ ok: false, reason: "unreachable", requests: 0 }));
        found = { icon, png: icon.ok ? await iconToLogo(icon.body) : null };
        bySite.set(site, found);
      }
      if (!found.png) continue;
      const pathname = `studios/${studioId}/trend-sources/${source.id}/logo-${randomUUID()}.png`;
      await put(pathname, found.png, { access: "private", contentType: "image/png", addRandomSuffix: false });
      const saved = await db
        .update(trendSources)
        .set({ logoPathname: pathname })
        .where(and(eq(trendSources.id, source.id), isNull(trendSources.logoPathname)))
        .returning({ id: trendSources.id });
      if (saved.length) result.found++;
      else await del(pathname).catch(() => undefined);
    }
  } catch (error) {
    console.error("Fetching trend source logos failed", error instanceof Error ? error.message : error);
  } finally {
    running.delete(studioId);
  }
  return result;
}
