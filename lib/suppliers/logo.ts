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
import { AGENT } from "@/lib/scraping/site";
import { allowedByRobots, fetchSupplierPage, loadRobots } from "@/lib/scraping/supplier-fetch";
import { backgroundFor, findLogoCandidates, logoSized, pngsFromIco, sanitiseSvg, type LogoCandidate, type SupplierMark } from "./logo-parse";

// Each supplier's logo: found on its home page, or uploaded by the studio, and kept as a 128px square PNG in
// private storage. Logos live in the supplier_logos table. Until that table exists (its migration is run by the
// owner) every read here returns nothing, every write is skipped, and no supplier site is fetched.

export type { SupplierMark } from "./logo-parse";

const userAgent = `Mozilla/5.0 (compatible; ${AGENT}/1.0; +https://studioanju.com.au)`;
const LOGO_SIZE = 128;
const LOGO_INNER = 112;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
// How many of the candidates a fetch downloads before giving up, to stay polite.
const MAX_DOWNLOADS = 3;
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
 * clear background, plus the tile colour that suits it. SVGs are cleaned before they are drawn. Returns null when
 * the file is not a picture we can read.
 */
export async function normaliseLogo(bytes: Buffer): Promise<{ png: Buffer; background: string; width: number; height: number } | null> {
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
    const meta = await sharp(input, { density: vector ? 288 : undefined, limitInputPixels: 40_000_000 }).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (!width || !height) return null;
    // Blank margins around the logo are cut off first so it fills its tile. A logo that is all margin stays as is.
    const base = () => sharp(input, { density: vector ? 288 : undefined, limitInputPixels: 40_000_000, animated: false }).ensureAlpha();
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
    return { png, background: backgroundFor(raw), width, height };
  } catch {
    return null;
  }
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

export type LogoFetchResult = { ok: true; kind: LogoCandidate["kind"]; sourceUrl: string | null; background: string; png?: Buffer } | { ok: false; reason: "unavailable" | "not_found" | "no_website" | "manual" | "robots" | "unreachable" | "none_found"; message: string };

/**
 * Finds a supplier's logo on its home page and keeps it. Makes one request for the site's robots.txt, one for
 * the home page, and at most three for pictures, all as StudioAnjuBot, never through the proxy and never signed
 * in. A logo the studio uploaded is kept unless replaceManual is set (the Refresh Logo button).
 * With dryRun nothing is stored: the result says what would have been kept.
 */
export async function fetchSupplierLogo(supplierId: string, options: { replaceManual?: boolean; dryRun?: boolean } = {}): Promise<LogoFetchResult> {
  const [supplier] = await db.select({ id: suppliers.id, studioId: suppliers.studioId, website: suppliers.website }).from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
  if (!supplier) return { ok: false, reason: "not_found", message: "That supplier no longer exists." };
  let existing: { source: "auto" | "manual"; blobPathname: string | null } | undefined;
  if (!options.dryRun) {
    try {
      [existing] = await db.select({ source: supplierLogos.source, blobPathname: supplierLogos.blobPathname }).from(supplierLogos).where(eq(supplierLogos.supplierId, supplierId)).limit(1);
    } catch (error) {
      if (logosMissing(error)) return { ok: false, reason: "unavailable", message: "Logos are not set up yet." };
      throw error;
    }
  }
  if (existing?.source === "manual" && existing.blobPathname && !options.replaceManual) return { ok: false, reason: "manual", message: "This supplier has an uploaded logo, which is kept." };

  const fail = async (reason: Exclude<Extract<LogoFetchResult, { ok: false }>["reason"], "unavailable" | "not_found" | "manual">, message: string): Promise<LogoFetchResult> => {
    if (!options.dryRun) await noteFailure(supplier.studioId, supplier.id, message);
    return { ok: false, reason, message };
  };

  let home: URL;
  try {
    home = new URL("/", supplier.website ?? "");
  } catch {
    return fail("no_website", "Add the supplier's website first.");
  }
  const robots = await loadRobots(home.origin, false).catch(() => null);
  if (robots == null) return fail("unreachable", "Their website could not be reached.");
  if (!allowedByRobots(robots, home.toString())) return fail("robots", "Their website asks robots not to read its home page.");
  const page = await fetchSupplierPage(home.toString(), { useProxy: false, accept: "text/html", maxBytes: 3 * 1024 * 1024 }).catch(() => null);
  if (!page) return fail("unreachable", "Their website could not be reached.");

  const candidates = findLogoCandidates(page.text, page.url);
  let downloads = 0;
  for (const candidate of candidates) {
    const remote = Boolean(candidate.url && !candidate.url.startsWith("data:"));
    if (remote && downloads >= MAX_DOWNLOADS) break;
    if (remote) downloads++;
    const bytes = await candidateBytes(candidate, robots, home.origin);
    if (!bytes) continue;
    const logo = await normaliseLogo(bytes);
    if (!logo) continue;
    // A share picture counts only when its real size is a logo's, not a banner's.
    if (candidate.kind === "og-image" && !logoSized(logo.width, logo.height)) continue;
    const sourceUrl = candidate.url && !candidate.url.startsWith("data:") ? candidate.url : page.url;
    if (!options.dryRun) await storeLogo(supplier.studioId, supplier.id, logo, { source: "auto", sourceUrl });
    return { ok: true, kind: candidate.kind, sourceUrl, background: logo.background, png: options.dryRun ? logo.png : undefined };
  }
  return fail("none_found", "No logo could be found on their home page.");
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
