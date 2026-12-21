// Finding a trend source's small logo: the site icon its home page names. Pure, so it is unit tested. The fetching,
// resizing and storing live in lib/trends/source-logo.ts, which hands this module its requests.
//
// Only the site's own icons are looked at: the Apple touch icon, the largest <link rel="icon">, and a logo the page
// names in its meta tags, then /favicon.ico. Never article pictures. A site is asked for robots.txt first and its
// rules are followed. A site that refuses (401 or 403), asks us to slow down (429) or puts up a check page is left
// alone until the next monthly try, and no other request is made to it.

import { attr } from "@/lib/suppliers/logo-parse";
import { robotsAllows } from "./robots";

/** A picture this small on its longest side is kept only when nothing bigger is found. */
export const MIN_ICON_PX = 64;
/** A picture smaller than this is not kept at all: the initials look better than a blurry, enlarged favicon. */
export const MIN_KEEP_PX = 48;

// Icons that belong to a website platform rather than the publisher, by their SHA-256: WordPress's own favicon.ico,
// which some sites still serve. A source showing one of these would wear the wrong logo, so its initials show.
const STOCK_ICONS = new Set(["d5558cd419c8d46bdc958064cb97f963d1ea793866414c025906ec15033512ed"]);

/** Whether a downloaded icon (by its SHA-256 in hex) is a platform's stock icon rather than the publisher's own. */
export const isStockIcon = (sha256: string) => STOCK_ICONS.has(sha256.toLowerCase());
/** How many pictures one site is asked for, at most. */
export const MAX_ICON_DOWNLOADS = 3;

export type IconKind = "apple-touch-icon" | "icon" | "meta-logo" | "favicon";

export type IconCandidate = { kind: IconKind; url: string; size: number | null; vector: boolean };

const linkTags = (html: string) => html.match(/<link\b[^>]*>/gi) ?? [];
const metaTags = (html: string) => html.match(/<meta\b[^>]*>/gi) ?? [];
const relOf = (tag: string) => (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);

// Numbered entities such as &#038; (WordPress writes & that way), which the shared attribute reader leaves as they are.
const decodeNumbered = (value: string) => value.replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code: string) => {
  const n = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
});

function resolve(raw: string | null, pageUrl: string): string | null {
  const value = raw ? decodeNumbered(raw).trim() : null;
  if (!value || value.startsWith("data:")) return null;
  try {
    const url = new URL(value, pageUrl);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The largest size a sizes attribute declares, such as 180 for "180x180" or "32x32 180x180". Null for none or "any". */
export function declaredIconSize(sizes: string | null): number | null {
  let best = 0;
  for (const part of (sizes ?? "").toLowerCase().split(/\s+/)) {
    const match = part.match(/^(\d+)x(\d+)$/);
    if (match) best = Math.max(best, Math.max(Number(match[1]), Number(match[2])));
  }
  return best || null;
}

const isSvg = (url: string, type: string | null) => /svg/i.test(type ?? "") || /\.svg(\?|#|$)/i.test(url);

// An Apple touch icon with no size is almost always the 180px one iOS asks for.
const APPLE_DEFAULT_PX = 180;

/**
 * The home page's icons, best first. A square icon of at least 64px comes first, largest first (an SVG counts as
 * large, since it is drawn at any size); then a logo the page names in its meta tags; then the smaller icons; and
 * the site's /favicon.ico last. Duplicates are dropped. Pinned tab icons (mask-icon) are left out, since they are a
 * single colour outline.
 */
export function pickIconCandidates(html: string, pageUrl: string): IconCandidate[] {
  const head = html.slice(0, 400_000);
  const found: IconCandidate[] = [];
  for (const tag of linkTags(head)) {
    const rel = relOf(tag);
    if (rel.includes("mask-icon")) continue;
    const apple = rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed");
    if (!apple && !rel.includes("icon")) continue;
    const url = resolve(attr(tag, "href"), pageUrl);
    if (!url) continue;
    const vector = isSvg(url, attr(tag, "type"));
    const size = declaredIconSize(attr(tag, "sizes")) ?? (apple ? APPLE_DEFAULT_PX : null);
    found.push({ kind: apple ? "apple-touch-icon" : "icon", url, size, vector });
  }
  for (const tag of metaTags(head)) {
    const key = (attr(tag, "property") ?? attr(tag, "itemprop") ?? attr(tag, "name") ?? "").toLowerCase();
    if (key !== "og:logo" && key !== "logo") continue;
    const url = resolve(attr(tag, "content"), pageUrl);
    if (url) found.push({ kind: "meta-logo", url, size: null, vector: isSvg(url, null) });
  }

  const big = (c: IconCandidate) => c.vector || (c.size ?? 0) >= MIN_ICON_PX;
  const rank = (c: IconCandidate) => (big(c) && c.kind !== "meta-logo" ? 0 : c.kind === "meta-logo" ? 1 : 2);
  // Within a rank: larger first, an SVG ahead of any bitmap, an Apple touch icon ahead of an equal plain icon.
  const weight = (c: IconCandidate) => (c.vector ? 10_000 : Math.min(c.size ?? 0, 512)) + (c.kind === "apple-touch-icon" ? 0.5 : 0);
  const seen = new Set<string>();
  const ordered = found
    .filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)))
    .sort((a, b) => rank(a) - rank(b) || weight(b) - weight(a));
  const fallback = resolve("/favicon.ico", pageUrl);
  if (fallback && !seen.has(fallback)) ordered.push({ kind: "favicon", url: fallback, size: null, vector: false });
  return ordered;
}

/** The pages to try for a source's site icon: its website as saved (which may be a section such as /belle/), then its site root. */
export function sourceHomeAddresses(website: string | null | undefined): string[] {
  let saved: URL;
  try {
    saved = new URL(website ?? "");
  } catch {
    return [];
  }
  if (saved.protocol !== "https:" && saved.protocol !== "http:") return [];
  saved.hash = "";
  return [...new Set([saved.toString(), new URL("/", saved).toString()])];
}

/** What a robots.txt answer means: rules to follow, no rules at all (none published), or stop and leave the site alone. */
export function robotsAnswer(status: number): "rules" | "none" | "stop" {
  if (status >= 200 && status < 300) return "rules";
  // No robots.txt at all allows everything.
  if (status === 404 || status === 410) return "none";
  // Refused, rate limited, or the site is having trouble: no other request is made.
  return "stop";
}

/** A response that means the site does not want automated readers right now: refused, rate limited, or a check page. */
export function refusesReaders(status: number, text = ""): boolean {
  if (status === 401 || status === 403 || status === 429 || status === 503) return true;
  return looksLikeChallenge(text);
}

/** A "checking your browser" or captcha page, rather than the site itself. */
export function looksLikeChallenge(text: string): boolean {
  const head = text.slice(0, 20_000);
  return /<title>\s*(just a moment|attention required|access denied|verify you are human|are you a robot)/i.test(head) || /cf-chl-|challenge-platform|cf_chl_opt|g-recaptcha|h-captcha|px-captcha|_Incapsula_Resource|datadome/i.test(head);
}

/** The requests the finder makes, supplied by the server module (and by the tests). */
export type IconFetcher = {
  /** A text file. Resolves with the status for any answer; throws only when the site could not be reached. */
  text(url: string, accept: string): Promise<{ status: number; url: string; text: string }>;
  /** A picture. Resolves with the status for any answer; throws only when the site could not be reached. */
  bytes(url: string): Promise<{ status: number; body: Uint8Array }>;
  /** Reads a downloaded picture: null when it is not one we can use, otherwise its size (Infinity for an SVG). */
  measure(body: Uint8Array): Promise<{ size: number } | null>;
};

export type IconResult =
  | { ok: true; body: Uint8Array; sourceUrl: string; size: number; requests: number }
  | { ok: false; reason: "no_website" | "robots" | "refused" | "unreachable" | "none_found"; requests: number };

/**
 * Finds one source's site icon, politely: robots.txt once per site, the home page (or its site root when the saved
 * page cannot be read), and at most three pictures. Stops at the first refusal, rate limit or check page. The first
 * picture of at least 64px (or an SVG) is kept, otherwise the largest one found if it is at least 48px.
 */
export async function findSourceIcon(website: string | null | undefined, io: IconFetcher): Promise<IconResult> {
  const homes = sourceHomeAddresses(website);
  let requests = 0;
  if (!homes.length) return { ok: false, reason: "no_website", requests };
  const robotsByOrigin = new Map<string, string | null | "stop">();
  const robotsFor = async (origin: string): Promise<string | null | "stop"> => {
    if (!robotsByOrigin.has(origin)) {
      requests++;
      const answer = await io.text(`${origin}/robots.txt`, "text/plain").catch(() => null);
      const kind = answer ? robotsAnswer(answer.status) : "stop";
      robotsByOrigin.set(origin, kind === "rules" ? answer!.text : kind === "none" ? null : "stop");
    }
    return robotsByOrigin.get(origin)!;
  };
  const allowed = (robots: string | null, url: string) => {
    const u = new URL(url);
    return robots === null || robotsAllows(robots, `${u.pathname}${u.search}`);
  };

  let page: { url: string; text: string } | null = null;
  let robotsSaidNo = false;
  for (const home of homes) {
    const robots = await robotsFor(new URL(home).origin);
    if (robots === "stop") return { ok: false, reason: "refused", requests };
    if (!allowed(robots, home)) {
      robotsSaidNo = true;
      continue;
    }
    requests++;
    const answer = await io.text(home, "text/html,application/xhtml+xml").catch(() => null);
    if (!answer) continue;
    if (refusesReaders(answer.status, answer.text)) return { ok: false, reason: "refused", requests };
    if (answer.status < 200 || answer.status >= 300) continue;
    // A redirect to another site is followed only where that site's robots.txt allows the page too.
    const landed = new URL(answer.url).origin;
    if (landed !== new URL(home).origin) {
      const other = await robotsFor(landed);
      if (other === "stop") return { ok: false, reason: "refused", requests };
      if (!allowed(other, answer.url)) {
        robotsSaidNo = true;
        continue;
      }
    }
    page = { url: answer.url, text: answer.text };
    break;
  }
  if (!page) return { ok: false, reason: robotsSaidNo ? "robots" : "unreachable", requests };

  let best: { body: Uint8Array; sourceUrl: string; size: number } | null = null;
  let downloads = 0;
  for (const candidate of pickIconCandidates(page.text, page.url)) {
    if (downloads >= MAX_ICON_DOWNLOADS) break;
    const origin = new URL(candidate.url).origin;
    // Pictures on the source's own site follow its robots.txt. Pictures elsewhere (a CDN) follow that site's.
    const robots = await robotsFor(origin);
    if (robots === "stop") {
      if (origin === new URL(page.url).origin) break;
      continue;
    }
    if (!allowed(robots, candidate.url)) continue;
    downloads++;
    requests++;
    const answer = await io.bytes(candidate.url).catch(() => null);
    if (!answer) continue;
    if (refusesReaders(answer.status)) break;
    if (answer.status < 200 || answer.status >= 300 || !answer.body.length) continue;
    const measured = await io.measure(answer.body);
    if (!measured) continue;
    if (!best || measured.size > best.size) best = { body: answer.body, sourceUrl: candidate.url, size: measured.size };
    if (measured.size >= MIN_ICON_PX) break;
  }
  return best && best.size >= MIN_KEEP_PX ? { ok: true, ...best, requests } : { ok: false, reason: "none_found", requests };
}

/**
 * The largest 32-bit bitmap picture inside an .ico file, as RGBA pixels, for icons that hold no PNG. Older 1, 4, 8
 * and 24-bit entries are skipped. Null when there is none.
 */
export function bitmapFromIco(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  if (bytes.length < 6 || bytes[0] !== 0 || bytes[1] !== 0 || bytes[2] !== 1 || bytes[3] !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let best: { width: number; height: number; rgba: Uint8Array } | null = null;
  for (let i = 0, count = view.getUint16(4, true); i < count && 6 + i * 16 + 16 <= bytes.length; i++) {
    const at = 6 + i * 16;
    const length = view.getUint32(at + 8, true);
    const offset = view.getUint32(at + 12, true);
    if (offset + 40 > bytes.length || offset + length > bytes.length || view.getUint32(offset, true) !== 40) continue;
    const width = view.getInt32(offset + 4, true);
    const height = Math.abs(view.getInt32(offset + 8, true)) / 2;
    const bits = view.getUint16(offset + 14, true);
    if (bits !== 32 || width <= 0 || height <= 0 || width > 512 || height > 512 || (best && width <= best.width)) continue;
    const start = offset + 40;
    if (start + width * height * 4 > bytes.length) continue;
    const rgba = new Uint8Array(width * height * 4);
    // Rows are stored bottom up, each pixel blue, green, red, alpha.
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = start + ((height - 1 - y) * width + x) * 4;
        const to = (y * width + x) * 4;
        rgba[to] = bytes[from + 2];
        rgba[to + 1] = bytes[from + 1];
        rgba[to + 2] = bytes[from];
        rgba[to + 3] = bytes[from + 3];
      }
    }
    best = { width, height, rgba };
  }
  return best;
}
