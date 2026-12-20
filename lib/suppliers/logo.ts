import "server-only";
import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { cacheLife, cacheTag } from "next/cache";
import { catalogueSuppliersChanged, catalogueTags } from "@/lib/catalogue/cached";
import { db } from "@/lib/db";
import { supplierLogos, suppliers } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { safeFetch } from "@/lib/net/safe-fetch";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";
import { sitemapsFromRobots } from "@/lib/scraping/site";
import { allowedByRobots, fetchSupplierPage, loadRobots } from "@/lib/scraping/supplier-fetch";
import { backgroundFor, findLogoCandidates, homeAlternatesFromSitemap, iconsFromManifest, looksLikeShell, MIN_LOGO_PX, ogLooksLikeLogo, pngsFromIco, sanitiseSvg, type LogoCandidate, type SupplierMark } from "./logo-parse";

// Each supplier's logo: found on its home page, or uploaded by the studio, and kept as a 128px square PNG in
// private storage. Logos live in the supplier_logos table. Until that table exists (its migration is run by the
// owner) every read here returns nothing, every write is skipped, and no supplier site is fetched.

export type { SupplierMark } from "./logo-parse";

const userAgent = BOT_USER_AGENT;
const LOGO_SIZE = 128;
// The logo fits inside this box, leaving a little clear room around it.
const LOGO_INNER = 120;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
// How many pictures a fetch downloads before giving up, to stay polite.
const MAX_DOWNLOADS = 5;
// A fetch that found nothing is tried again by the nightly run after this many days.
const RETRY_DAYS = 30;

/** Postgres "undefined_table" or "undefined_column", wherever the driver put it. */
export function logosMissing(error: unknown): boolean {
  for (let e = error as { code?: string; cause?: unknown; message?: string } | undefined, depth = 0; e && depth < 5; e = e.cause as typeof e, depth++) {
    if (e.code === "42P01" || e.code === "42703" || /relation "supplier_logos" does not exist/.test(e.message ?? "")) return true;
  }
  return false;
}

/** The address a stored logo is served from. It changes with each new logo so browsers never show a stale one. */
export function logoSrc(supplierId: string, updatedAt: Date) {
  return `/api/suppliers/${supplierId}/logo?v=${updatedAt.getTime().toString(36)}`;
}

/**
 * Each supplier's logo, by supplier id, for the studio's suppliers (or just the ones named). A supplier with no
 * logo has a mark with no picture, shown as its initials. Returns null when logos are not set up yet, and then
 * no tile is shown at all.
 */
export async function loadSupplierLogos(studioId: string, supplierIds?: string[]): Promise<Record<string, SupplierMark> | null> {
  if (supplierIds && !supplierIds.length) return {};
  try {
    const rows = await db
      .select({ supplierId: supplierLogos.supplierId, blobPathname: supplierLogos.blobPathname, background: supplierLogos.background, updatedAt: supplierLogos.updatedAt })
      .from(supplierLogos)
      .where(and(eq(supplierLogos.studioId, studioId), supplierIds ? inArray(supplierLogos.supplierId, [...new Set(supplierIds)]) : undefined));
    const marks: Record<string, SupplierMark> = {};
    for (const r of rows) marks[r.supplierId] = { src: r.blobPathname ? logoSrc(r.supplierId, r.updatedAt) : null, background: r.background };
    return marks;
  } catch (error) {
    if (logosMissing(error)) return null;
    throw error;
  }
}

/**
 * Every supplier's logo for the catalogue's cards, kept between searches like the supplier list for the filters
 * and dropped with it when a logo changes.
 */
export async function cachedSupplierLogos(studioId: string): Promise<Record<string, SupplierMark> | null> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  cacheTag(catalogueTags.suppliers(studioId));
  return loadSupplierLogos(studioId);
}

export type SupplierLogoInfo = { src: string | null; background: string | null; source: "auto" | "manual"; sourceUrl: string | null; fetchedAt: Date | null; error: string | null };

/** One supplier's logo and where it came from, null when it has none yet, or "unavailable" before the migration. */
export async function getSupplierLogo(studioId: string, supplierId: string): Promise<SupplierLogoInfo | null | "unavailable"> {
  try {
    const [row] = await db.select().from(supplierLogos).where(and(eq(supplierLogos.studioId, studioId), eq(supplierLogos.supplierId, supplierId))).limit(1);
    if (!row) return null;
    return { src: row.blobPathname ? logoSrc(row.supplierId, row.updatedAt) : null, background: row.background, source: row.source, sourceUrl: row.sourceUrl, fetchedAt: row.fetchedAt, error: row.error };
  } catch (error) {
    if (logosMissing(error)) return "unavailable";
    throw error;
  }
}

/** The stored file for one supplier's logo, for the route that serves it. */
export async function logoFile(studioId: string, supplierId: string): Promise<{ pathname: string; contentType: string } | null> {
  try {
    const [row] = await db
      .select({ pathname: supplierLogos.blobPathname, contentType: supplierLogos.contentType })
      .from(supplierLogos)
      .where(and(eq(supplierLogos.studioId, studioId), eq(supplierLogos.supplierId, supplierId)))
      .limit(1);
    return row?.pathname ? { pathname: row.pathname, contentType: row.contentType ?? "image/png" } : null;
  } catch (error) {
    if (logosMissing(error)) return null;
    throw error;
  }
}

/**
 * Turns a downloaded or uploaded picture into the logo we keep: a 128px square PNG with the logo centred on a
 * clear background, plus the tile colour that suits it. A wide written name fills the width with a little room
 * either side. SVGs are cleaned before they are drawn. Returns null when the file is not a picture we can read.
 * width and height are the picture's own size, and vector says it was drawn from an SVG, so size does not matter.
 */
export async function normaliseLogo(bytes: Buffer): Promise<{ png: Buffer; background: string; width: number; height: number; vector: boolean } | null> {
  let input: Buffer | null = null;
  let vector = false;
  if (sniffImage(bytes)) input = bytes;
  else if (pngsFromIco(bytes).length) input = Buffer.from(pngsFromIco(bytes)[0]);
  else {
    const text = bytes.subarray(0, MAX_LOGO_BYTES).toString("utf8");
    if (/<svg\b/i.test(text)) {
      const clean = sanitiseSvg(text);
      if (clean) {
        input = Buffer.from(clean, "utf8");
        vector = true;
      }
    }
  }
  if (!input) return null;
  try {
    const density = vector ? 288 : undefined;
    const meta = await sharp(input, { density, limitInputPixels: 40_000_000 }).metadata();
    // An SVG is measured at its own size, not the size it is drawn at here.
    const scale = vector ? 72 / 288 : 1;
    const width = Math.round((meta.width ?? 0) * scale);
    const height = Math.round((meta.height ?? 0) * scale);
    if (!meta.width || !meta.height) return null;
    // Blank margins around the logo are cut off first so it fills its tile. A logo that is all margin stays as is.
    const base = () => sharp(input, { density, limitInputPixels: 40_000_000, animated: false }).ensureAlpha();
    const trimmed = await base()
      .trim({ threshold: 12 })
      .png()
      .toBuffer()
      .catch(() => base().png().toBuffer());
    const fitted = await sharp(trimmed).resize(LOGO_INNER, LOGO_INNER, { fit: "inside", kernel: "lanczos3" }).png().toBuffer({ resolveWithObject: true });
    const padX = LOGO_SIZE - fitted.info.width;
    const padY = LOGO_SIZE - fitted.info.height;
    const png = await sharp(fitted.data)
      .extend({ left: Math.floor(padX / 2), right: Math.ceil(padX / 2), top: Math.floor(padY / 2), bottom: Math.ceil(padY / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const raw = await sharp(png).ensureAlpha().raw().toBuffer();
    return { png, background: backgroundFor(raw), width, height, vector };
  } catch {
    return null;
  }
}

/** Robots rules for each site a fetch touches, loaded once. Null when the site could not be reached at all. */
type RobotsCache = Map<string, string | null>;
async function robotsFor(cache: RobotsCache, origin: string): Promise<string | null> {
  if (!cache.has(origin)) cache.set(origin, await loadRobots(origin, false).catch(() => null));
  return cache.get(origin) ?? null;
}

/** Downloads one candidate's picture, politely, or reads it from the page when it is drawn inline. */
async function candidateBytes(candidate: LogoCandidate, robots: string, origin: string): Promise<Buffer | null> {
  if (candidate.svg) return Buffer.from(candidate.svg, "utf8");
  const url = candidate.url!;
  if (url.startsWith("data:")) {
    const match = url.match(/^data:(image\/[a-z0-9+.-]+)(;base64)?,(.*)$/i);
    if (!match) return null;
    return match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]), "utf8");
  }
  // The supplier's own robots rules are followed for pictures on its own site.
  if (new URL(url).origin === origin && !allowedByRobots(robots, url)) return null;
  const response = await safeFetch(url, { maxBytes: MAX_LOGO_BYTES, accept: "image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5", timeoutMs: 15000, userAgent }).catch(() => null);
  return response?.body.length ? response.body : null;
}

/** A small text file from the supplier's site, such as a manifest or sitemap, when robots allow it. */
async function readText(url: string, robots: string, origin: string, accept: string): Promise<{ url: string; text: string } | null> {
  if (new URL(url).origin === origin && !allowedByRobots(robots, url)) return null;
  const page = await fetchSupplierPage(url, { useProxy: false, accept, maxBytes: 3 * 1024 * 1024 }).catch(() => null);
  return page ? { url: page.url, text: page.text } : null;
}

/** The addresses to try for a supplier's home page: the website as saved (which may be a country page such as /au), its site root, then the same site with or without www. */
export function homeAddresses(website: string | null): string[] {
  let saved: URL;
  try {
    saved = new URL(website ?? "");
  } catch {
    return [];
  }
  if (saved.protocol !== "https:" && saved.protocol !== "http:") return [];
  saved.hash = "";
  const twin = new URL("/", saved);
  twin.hostname = twin.hostname.startsWith("www.") ? twin.hostname.slice(4) : `www.${twin.hostname}`;
  return [...new Set([saved.toString(), new URL("/", saved).toString(), twin.toString()])];
}

/** Saves a new logo file and its details, and removes the file it replaces. */
async function storeLogo(studioId: string, supplierId: string, logo: { png: Buffer; background: string }, details: { source: "auto" | "manual"; sourceUrl: string | null; background?: string | null }) {
  const pathname = `studios/${studioId}/suppliers/${supplierId}/logo-${randomUUID()}.png`;
  await put(pathname, logo.png, { access: "private", contentType: "image/png", addRandomSuffix: false });
  const [before] = await db.select({ pathname: supplierLogos.blobPathname, background: supplierLogos.background, source: supplierLogos.source }).from(supplierLogos).where(eq(supplierLogos.supplierId, supplierId)).limit(1);
  const now = new Date();
  const values = {
    blobPathname: pathname,
    contentType: "image/png",
    sourceUrl: details.sourceUrl,
    source: details.source,
    background: details.background ?? logo.background,
    fetchedAt: now,
    error: null,
    updatedAt: now,
  };
  await db.insert(supplierLogos).values({ supplierId, studioId, ...values }).onConflictDoUpdate({ target: supplierLogos.supplierId, set: values });
  if (before?.pathname && before.pathname !== pathname) await del(before.pathname).catch(() => undefined);
  catalogueSuppliersChanged(studioId);
}

/** Notes a fetch that found nothing, so the nightly run waits before trying again. A stored logo is kept. */
async function noteFailure(studioId: string, supplierId: string, message: string) {
  const now = new Date();
  await db
    .insert(supplierLogos)
    .values({ supplierId, studioId, fetchedAt: now, error: message, updatedAt: now })
    // With a logo already kept, its date stays the date it was found.
    .onConflictDoUpdate({ target: supplierLogos.supplierId, set: { fetchedAt: sql`case when ${supplierLogos.blobPathname} is null then ${now.toISOString()}::timestamptz else ${supplierLogos.fetchedAt} end`, error: message } });
}

export type LogoFetchResult =
  | { ok: true; kind: LogoCandidate["kind"]; sourceUrl: string | null; background: string; width: number; height: number; png?: Buffer }
  | { ok: false; reason: "unavailable" | "not_found" | "no_website" | "manual" | "robots" | "unreachable" | "none_found" | "none_better"; message: string };

/**
 * Finds a supplier's logo on its home page and keeps it. Polite: robots.txt is read and followed, every request
 * is made as the CatalogueReader bot (lib/net/user-agent.ts), never through the proxy and never signed in, and a site gets a handful of requests at
 * most (the home page, a manifest or sitemap where needed, and up to five pictures).
 *
 * Candidates are tried best first (see findLogoCandidates). The first picture at least 64px on its longest side,
 * or drawn from an SVG, is kept. When every picture is smaller, the largest is kept. A logo the studio uploaded
 * is never touched unless replaceManual is set (the Refresh Logo button). With onlyIfBetterThanIcon a logo is
 * stored only when it is better than a favicon, so a favicon already kept is not swapped for another. With dryRun
 * nothing is stored and nothing is written: the result says what would have been kept. trace, when given, is told
 * each step, for the backfill script's --explain.
 */
export async function fetchSupplierLogo(supplierId: string, options: { replaceManual?: boolean; dryRun?: boolean; onlyIfBetterThanIcon?: boolean; trace?: (line: string) => void } = {}): Promise<LogoFetchResult> {
  const [supplier] = await db.select({ id: suppliers.id, studioId: suppliers.studioId, website: suppliers.website }).from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
  if (!supplier) return { ok: false, reason: "not_found", message: "That supplier no longer exists." };
  let existing: { source: "auto" | "manual"; blobPathname: string | null } | undefined;
  try {
    [existing] = await db.select({ source: supplierLogos.source, blobPathname: supplierLogos.blobPathname }).from(supplierLogos).where(eq(supplierLogos.supplierId, supplierId)).limit(1);
  } catch (error) {
    if (logosMissing(error)) return { ok: false, reason: "unavailable", message: "Logos are not set up yet." };
    throw error;
  }
  if (existing?.source === "manual" && existing.blobPathname && !options.replaceManual) return { ok: false, reason: "manual", message: "This supplier has an uploaded logo, which is kept." };

  const fail = async (reason: Exclude<Extract<LogoFetchResult, { ok: false }>["reason"], "unavailable" | "not_found" | "manual" | "none_better">, message: string): Promise<LogoFetchResult> => {
    if (!options.dryRun) await noteFailure(supplier.studioId, supplier.id, message);
    return { ok: false, reason, message };
  };

  const homes = homeAddresses(supplier.website);
  if (!homes.length) return fail("no_website", "Add the supplier's website first.");
  const robotsCache: RobotsCache = new Map();
  let page: { url: string; text: string } | null = null;
  let blocked = false;
  for (const home of homes) {
    const robots = await robotsFor(robotsCache, new URL(home).origin);
    if (robots == null) continue;
    if (!allowedByRobots(robots, home)) {
      blocked = true;
      continue;
    }
    page = await readText(home, robots, new URL(home).origin, "text/html");
    if (page) break;
  }
  if (!page) return blocked ? fail("robots", "Their website asks robots not to read its home page.") : fail("unreachable", "Their website could not be reached.");
  const origin = new URL(page.url).origin;
  const robots = (await robotsFor(robotsCache, origin)) ?? "";

  const trace = options.trace ?? (() => undefined);
  trace(`home page ${page.url} (${page.text.length.toLocaleString("en-AU")} characters${looksLikeShell(page.text) ? ", drawn by script" : ""})`);
  let candidates = findLogoCandidates(page.text, page.url);
  // A page drawn entirely by script: the sitemap may name another version of the home page that is not.
  if (looksLikeShell(page.text)) {
    const sitemapUrl = sitemapsFromRobots(robots).find((u) => new URL(u).origin === origin) ?? `${origin}/sitemap.xml`;
    const sitemap = await readText(sitemapUrl, robots, origin, "application/xml,text/xml");
    const alternate = sitemap ? homeAlternatesFromSitemap(sitemap.text, page.url).find((u) => new URL(u).origin === origin) : undefined;
    const other = alternate ? await readText(alternate, robots, origin, "text/html") : null;
    if (other) candidates = [...findLogoCandidates(other.text, other.url).filter((c) => c.kind !== "guess" && c.kind !== "favicon"), ...candidates];
  }

  let best: { logo: NonNullable<Awaited<ReturnType<typeof normaliseLogo>>>; candidate: LogoCandidate; size: number } | null = null;
  const queue = [...candidates];
  const tried = new Set<string>();
  let downloads = 0;
  let manifestRead = false;
  while (queue.length) {
    const candidate = queue.shift()!;
    const key = candidate.url ?? candidate.svg ?? "";
    if (tried.has(key)) continue;
    tried.add(key);
    // The manifest is read once, and its icons take its place in the queue.
    if (candidate.manifest) {
      if (manifestRead) continue;
      manifestRead = true;
      const manifest = await readText(candidate.url, robots, origin, "application/manifest+json,application/json");
      if (manifest) queue.unshift(...iconsFromManifest(manifest.text, manifest.url));
      trace(`manifest ${candidate.url}: ${manifest ? "read" : "could not be read"}`);
      continue;
    }
    const remote = Boolean(candidate.url && !candidate.url.startsWith("data:"));
    if (remote && downloads >= MAX_DOWNLOADS) {
      trace(`stopped after ${MAX_DOWNLOADS} downloads`);
      break;
    }
    if (remote) downloads++;
    const what = `${candidate.kind} ${candidate.url ? candidate.url.slice(0, 160) : "inline svg"}`;
    const bytes = await candidateBytes(candidate, robots, origin);
    if (!bytes) {
      trace(`${what}: could not be downloaded`);
      continue;
    }
    const logo = await normaliseLogo(bytes);
    if (!logo) {
      trace(`${what}: not a picture that can be read`);
      continue;
    }
    // A share picture counts only when its real size is a logo's, not a banner's.
    if (candidate.kind === "og-image" && !ogLooksLikeLogo(candidate.url ?? "", logo.width, logo.height)) {
      trace(`${what}: ${logo.width}x${logo.height} is a banner, not a logo`);
      continue;
    }
    const size = logo.vector ? Number.POSITIVE_INFINITY : Math.max(logo.width, logo.height);
    trace(`${what}: ${logo.vector ? "vector" : `${logo.width}x${logo.height}`}${size < MIN_LOGO_PX ? ", too small, looking further" : ", kept"}`);
    if (!best || size > best.size) best = { logo, candidate, size };
    if (size >= MIN_LOGO_PX) break;
  }
  if (!best) return fail("none_found", "No logo could be found on their home page.");
  if (options.onlyIfBetterThanIcon && (best.candidate.kind === "favicon" || best.size < MIN_LOGO_PX)) return { ok: false, reason: "none_better", message: "Only a small icon was found, so the current logo is kept." };
  const { logo, candidate } = best;
  const sourceUrl = candidate.url && !candidate.url.startsWith("data:") ? candidate.url : page.url;
  if (!options.dryRun) await storeLogo(supplier.studioId, supplier.id, logo, { source: "auto", sourceUrl });
  return { ok: true, kind: candidate.kind, sourceUrl, background: logo.background, width: logo.width, height: logo.height, png: options.dryRun ? logo.png : undefined };
}

/** Keeps a logo the studio uploaded. It wins over any found on the website. */
export async function saveUploadedLogo(studioId: string, supplierId: string, bytes: Buffer): Promise<{ ok: true } | { ok: false; message: string }> {
  const logo = await normaliseLogo(bytes);
  if (!logo) return { ok: false, message: "Upload a PNG, JPG, WebP or SVG logo" };
  try {
    await storeLogo(studioId, supplierId, logo, { source: "manual", sourceUrl: null });
    return { ok: true };
  } catch (error) {
    if (logosMissing(error)) return { ok: false, message: "Logos are not set up yet." };
    throw error;
  }
}

/** Sets the colour behind a supplier's logo. */
export async function setLogoBackground(studioId: string, supplierId: string, background: string): Promise<boolean> {
  try {
    const updated = await db
      .update(supplierLogos)
      .set({ background, updatedAt: new Date() })
      .where(and(eq(supplierLogos.studioId, studioId), eq(supplierLogos.supplierId, supplierId), isNotNull(supplierLogos.blobPathname)))
      .returning({ id: supplierLogos.supplierId });
    if (updated.length) catalogueSuppliersChanged(studioId);
    return updated.length > 0;
  } catch (error) {
    if (logosMissing(error)) return false;
    throw error;
  }
}

/**
 * Suppliers with a website and no logo yet, oldest attempt first: never tried, or tried and found nothing more
 * than a month ago. Empty before the migration.
 */
export async function suppliersNeedingLogos(limit: number): Promise<string[]> {
  try {
    const rows = await db
      .select({ id: suppliers.id })
      .from(suppliers)
      .leftJoin(supplierLogos, eq(supplierLogos.supplierId, suppliers.id))
      .where(
        and(
          eq(suppliers.active, true),
          isNotNull(suppliers.website),
          sql`${suppliers.website} <> ''`,
          or(isNull(supplierLogos.supplierId), and(isNull(supplierLogos.blobPathname), or(isNull(supplierLogos.fetchedAt), lt(supplierLogos.fetchedAt, sql`now() - make_interval(days => ${RETRY_DAYS})`)))),
        ),
      )
      .orderBy(sql`${supplierLogos.fetchedAt} asc nulls first`, suppliers.createdAt)
      .limit(limit);
    return rows.map((r) => r.id);
  } catch (error) {
    if (logosMissing(error)) return [];
    throw error;
  }
}

/** Fetches logos for suppliers that have none, one site at a time, until the time runs out. */
export async function fetchMissingLogos(options: { limit?: number; budgetMs?: number } = {}): Promise<{ tried: number; found: number }> {
  const ids = await suppliersNeedingLogos(options.limit ?? 25);
  const stopAt = Date.now() + (options.budgetMs ?? 120_000);
  let tried = 0;
  let found = 0;
  for (const id of ids) {
    if (Date.now() > stopAt) break;
    tried++;
    const result = await fetchSupplierLogo(id).catch(() => null);
    if (result?.ok) found++;
  }
  return { tried, found };
}

export type NamedSupplier = { id: string; name: string; studioId: string; logo: { source: "auto" | "manual"; blobPathname: string | null; sourceUrl: string | null } | null };

/** Suppliers by name, ignoring case, optionally in one studio, with the logo each has now. For the backfill script. */
export async function suppliersByNames(names: string[], studioId?: string): Promise<NamedSupplier[]> {
  const wanted = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (!wanted.length) return [];
  const rows = await db
    .select({ id: suppliers.id, name: suppliers.name, studioId: suppliers.studioId, source: supplierLogos.source, blobPathname: supplierLogos.blobPathname, sourceUrl: supplierLogos.sourceUrl, logoRow: supplierLogos.supplierId })
    .from(suppliers)
    .leftJoin(supplierLogos, eq(supplierLogos.supplierId, suppliers.id))
    .where(and(inArray(sql`lower(${suppliers.name})`, wanted), studioId ? eq(suppliers.studioId, studioId) : undefined))
    .orderBy(suppliers.name);
  return rows.map((r) => ({ id: r.id, name: r.name, studioId: r.studioId, logo: r.logoRow ? { source: r.source ?? "auto", blobPathname: r.blobPathname, sourceUrl: r.sourceUrl } : null }));
}
