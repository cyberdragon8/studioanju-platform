// Finding a supplier's logo on its home page, and making what was found safe to keep. Pure functions only: the
// fetching, resizing and storing live in lib/suppliers/logo.ts.

/** A supplier's logo as the screens show it: the address of the picture (null shows initials) and the tile colour. */
export type SupplierMark = { src: string | null; background: string | null };

/**
 * Where a candidate came from. The order here is the order they are tried in: a logo in the header first, then
 * the shop theme's own logo setting, the schema.org logo, a share picture that is plainly a logo, the icons named
 * in the web app manifest, the Apple touch icon, the pinned tab icon and the favicons. Guesses at common logo
 * addresses come last and are only made for pages drawn entirely by script.
 */
export type LogoKind = "header" | "theme" | "jsonld" | "og-image" | "manifest" | "apple-touch-icon" | "mask-icon" | "favicon" | "guess";

export type LogoCandidate =
  // manifest: the address is a web app manifest, read for its icons, not a picture.
  | { kind: LogoKind; url: string; svg?: undefined; width?: number; height?: number; manifest?: boolean }
  // An SVG drawn inline in the page's header. Nothing has to be downloaded for it.
  | { kind: "header"; url?: undefined; svg: string; width?: number; height?: number; manifest?: undefined };

const KIND_RANK: Record<LogoKind, number> = { header: 0, theme: 1, jsonld: 2, "og-image": 3, manifest: 4, "apple-touch-icon": 5, "mask-icon": 6, favicon: 7, guess: 8 };

/** Kinds that are icons made for a browser tab or a phone's home screen rather than the logo itself. */
export const ICON_KINDS: LogoKind[] = ["manifest", "apple-touch-icon", "mask-icon", "favicon"];

/** Pictures smaller than this on their longest side are only used when nothing bigger is found. */
export const MIN_LOGO_PX = 64;

const decode = (value: string) =>
  value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

/** One attribute's value from an opening tag, or null. */
export function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"));
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : null;
}

// "logo" covers custom-logo (WordPress), site-logo, header__heading-logo (Shopify) and the like.
const LOGO = /logo|brand/i;
const isLogoish = (tag: string) => ["class", "id", "alt", "aria-label", "title", "itemprop", "data-testid", "data-hook"].some((name) => LOGO.test(attr(tag, name) ?? "")) || /\ssrc\s*=\s*["'][^"']*logo/i.test(tag);

function resolve(raw: string | null | undefined, pageUrl: string): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^data:image\//i.test(value)) return value;
  try {
    const url = new URL(value, pageUrl);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The largest picture in a srcset, or null. */
export function largestFromSrcset(srcset: string | null): string | null {
  if (!srcset) return null;
  let best: { url: string; size: number } | null = null;
  for (const part of srcset.split(/,\s+/)) {
    const [url, descriptor = "1x"] = part.trim().split(/\s+/);
    if (!url) continue;
    const size = parseFloat(descriptor) * (/w$/i.test(descriptor) ? 1 : 1000);
    if (!best || size > best.size) best = { url, size };
  }
  return best?.url ?? null;
}

const numberAttr = (tag: string, name: string) => {
  const value = Number.parseFloat(attr(tag, name) ?? "");
  return Number.isFinite(value) && value > 0 ? value : undefined;
};

const bodyOf = (html: string) => html.match(/<body\b[\s\S]*/i)?.[0] ?? html;

/** The page's header: every header element, else the top of the body, where a logo almost always sits. */
export function headerRegion(html: string): string {
  const headers = [...html.matchAll(/<header\b[\s\S]*?<\/header>/gi)].map((m) => m[0]);
  if (headers.length) return headers.join("\n");
  return bodyOf(html).slice(0, 30_000);
}

/** The whole element that starts at an opening svg tag, or null when it is not closed. */
function svgElementAt(html: string, start: number): string | null {
  let depth = 1;
  const rest = html.slice(start + 4);
  for (const m of rest.matchAll(/<(\/?)svg\b/gi)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      const end = rest.indexOf(">", m.index);
      return end < 0 ? null : html.slice(start, start + 4 + end + 1);
    }
  }
  return null;
}

/** The picture named in an inline style's background-image, or null. */
export function backgroundImageUrl(style: string | null): string | null {
  const match = style?.match(/background(?:-image)?\s*:[^;]*url\(\s*(['"]?)([^'")]+)\1\s*\)/i);
  return match ? match[2].trim() : null;
}

/** The biggest picture a picture element offers, from its sources and its img. */
function largestInPicture(picture: string): string | null {
  const sets = [...picture.matchAll(/<(?:source|img)\b[^>]*>/gi)].flatMap((m) => {
    const tag = m[0];
    return [attr(tag, "srcset"), attr(tag, "data-srcset")].filter((s): s is string => Boolean(s)).concat(attr(tag, "src") ? [`${attr(tag, "src")} 1w`] : []);
  });
  return largestFromSrcset(sets.join(", "));
}

/** Logos marked as such in one part of the page: an img, svg or picture with "logo" on it or on the element around it. */
function markedLogos(region: string, pageUrl: string): LogoCandidate[] {
  const found: LogoCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: LogoCandidate) => {
    const key = candidate.url ?? candidate.svg;
    if (!key || seen.has(key)) return;
    seen.add(key);
    found.push(candidate);
  };
  const fromImg = (tag: string) => {
    const url = resolve(largestFromSrcset(attr(tag, "srcset") ?? attr(tag, "data-srcset")) ?? attr(tag, "src") ?? attr(tag, "data-src"), pageUrl);
    if (url) add({ kind: "header", url, width: numberAttr(tag, "width"), height: numberAttr(tag, "height") });
  };
  const fromPicture = (picture: string) => {
    const url = resolve(largestInPicture(picture), pageUrl);
    if (url) add({ kind: "header", url });
  };
  const fromSvg = (index: number) => {
    const svg = svgElementAt(region, index);
    // An svg that only points at a shared sprite has nothing in it to draw on its own.
    if (svg && /<(path|rect|circle|polygon|ellipse|text|g|image)\b/i.test(svg) && !/^<svg[^>]*>\s*<use\b[^>]*>\s*(<\/use>\s*)?<\/svg>$/i.test(svg)) add({ kind: "header", svg });
  };

  for (const match of region.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/gi)) {
    const tag = match[0];
    const name = match[1].toLowerCase();
    if (!isLogoish(tag) || name === "link" || name === "meta" || name === "script" || name === "style") continue;
    // A logo drawn as the background of the marked element.
    const background = resolve(backgroundImageUrl(attr(tag, "style")), pageUrl);
    if (background) add({ kind: "header", url: background });
    if (name === "img") fromImg(tag);
    else if (name === "svg") fromSvg(match.index);
    else if (name === "source") {
      const url = resolve(largestFromSrcset(attr(tag, "srcset")), pageUrl);
      if (url) add({ kind: "header", url });
    } else if (name === "picture") {
      const end = region.toLowerCase().indexOf("</picture>", match.index);
      if (end > 0) fromPicture(region.slice(match.index, end + 10));
    } else {
      // A link or box marked as the logo: the first picture inside it, within a short distance.
      const inside = region.slice(match.index + tag.length, match.index + tag.length + 6000);
      const picture = inside.match(/<picture\b[\s\S]*?<\/picture>|<img\b[^>]*>|<svg\b/i);
      if (!picture || picture.index == null) continue;
      // Stop at the end of the marked element when that comes first.
      const closeAt = inside.search(new RegExp(`</${name}\\s*>`, "i"));
      if (closeAt >= 0 && closeAt < picture.index) continue;
      const opening = picture[0].slice(0, 8).toLowerCase();
      if (opening.startsWith("<picture")) fromPicture(picture[0]);
      else if (opening.startsWith("<img")) fromImg(picture[0]);
      else fromSvg(match.index + tag.length + picture.index);
    }
  }
  return found;
}

/** Logos in the header, or near the top of the page when the header holds none. */
function headerLogos(html: string, pageUrl: string): LogoCandidate[] {
  const inHeader = markedLogos(headerRegion(html), pageUrl);
  return inHeader.length ? inHeader : markedLogos(bodyOf(html).slice(0, 40_000), pageUrl);
}

/** Shopify picture addresses can hold a {width} placeholder, filled with a size big enough to draw from. */
const fillWidth = (url: string) => url.replace(/_\{width\}x/g, "_400x").replace(/\{width\}/g, "400");
const unescapeJson = (value: string) => value.replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/\\u002F/gi, "/");

/** The logo set in a shop theme's settings, which Shopify and similar themes write into the page as JSON. */
function themeLogos(html: string, pageUrl: string): LogoCandidate[] {
  const found: LogoCandidate[] = [];
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    // Schema.org blocks are read on their own (see jsonLdLogos).
    .filter((m) => !/ld\+json/i.test(m[1]))
    .map((m) => m[2])
    .filter((s) => /"logo[a-z_]*"\s*:/i.test(s));
  for (const script of scripts) {
    const patterns = [
      /"logo(?:_image|_url|Url|Image)?"\s*:\s*"((?:\\.|[^"\\])+?\.(?:svg|png|jpe?g|webp|gif)(?:\?(?:\\.|[^"\\])*)?)"/gi,
      /"logo(?:_image|Image)?"\s*:\s*\{[^{}]*?"(?:src|url)"\s*:\s*"((?:\\.|[^"\\])+)"/gi,
    ];
    for (const pattern of patterns) {
      for (const m of script.matchAll(pattern)) {
        const url = resolve(fillWidth(unescapeJson(m[1])), pageUrl);
        if (url && !url.startsWith("data:")) found.push({ kind: "theme", url });
      }
    }
  }
  return found;
}

type Node = Record<string, unknown>;
const asArray = <T>(value: T | T[] | undefined | null): T[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
const ORG_TYPES = ["Organization", "Corporation", "LocalBusiness", "Store", "FurnitureStore", "HomeGoodsStore", "OnlineStore", "Brand", "WebSite"];

/** Logos named in the page's schema.org blocks, for the organisation or brand. */
function jsonLdLogos(html: string, pageUrl: string): LogoCandidate[] {
  const found: LogoCandidate[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const n = node as Node;
    const types = asArray(n["@type"] as string | string[]);
    if (types.some((t) => ORG_TYPES.includes(t))) {
      for (const logo of asArray(n.logo as unknown)) {
        const raw = typeof logo === "string" ? logo : logo && typeof logo === "object" ? ((logo as Node).url ?? (logo as Node).contentUrl) : null;
        const url = resolve(typeof raw === "string" ? raw : null, pageUrl);
        if (url) found.push({ kind: "jsonld", url });
      }
    }
    if (n["@graph"]) visit(n["@graph"]);
    if (n.publisher) visit(n.publisher);
    if (n.brand) visit(n.brand);
    if (n.manufacturer) visit(n.manufacturer);
  };
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(match[1].trim()));
    } catch {
      // A broken block is skipped.
    }
  }
  return found;
}

const linkTags = (html: string) => [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
const relOf = (tag: string) => (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
const declaredSize = (sizes: string | null | undefined) => {
  const value = (sizes ?? "").toLowerCase();
  if (value === "any") return 1024;
  return Math.max(0, ...value.split(/\s+/).map((s) => Number.parseInt(s.split("x")[0], 10) || 0));
};

function iconLinks(html: string, pageUrl: string, kind: "apple-touch-icon" | "favicon" | "mask-icon"): LogoCandidate[] {
  const wanted =
    kind === "apple-touch-icon"
      ? (rel: string[]) => rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed")
      : kind === "mask-icon"
        ? (rel: string[]) => rel.includes("mask-icon")
        : (rel: string[]) => rel.includes("icon") && !rel.includes("mask-icon");
  return linkTags(html)
    .filter((tag) => wanted(relOf(tag)))
    .map((tag) => ({ url: resolve(attr(tag, "href"), pageUrl), size: declaredSize(attr(tag, "sizes")), svg: kind === "mask-icon" || /svg/i.test(attr(tag, "type") ?? "") || /\.svg(\?|$)/i.test(attr(tag, "href") ?? "") }))
    .filter((l): l is typeof l & { url: string } => Boolean(l.url))
    // Vector icons first, then the biggest declared size.
    .sort((a, b) => Number(b.svg) - Number(a.svg) || b.size - a.size)
    .map((l) => ({ kind, url: l.url, width: l.size || undefined, height: l.size || undefined }));
}

/** The web app manifest the page names. Its icons are read once it is fetched (see iconsFromManifest). */
function manifestLinks(html: string, pageUrl: string): LogoCandidate[] {
  const tag = linkTags(html).find((t) => relOf(t).includes("manifest"));
  const url = tag ? resolve(attr(tag, "href"), pageUrl) : null;
  return url && !url.startsWith("data:") ? [{ kind: "manifest", url, manifest: true }] : [];
}

/** The icons in a web app manifest, largest first, ready to try in place of the manifest itself. */
export function iconsFromManifest(json: string, manifestUrl: string): LogoCandidate[] {
  let parsed: { icons?: { src?: unknown; sizes?: unknown; purpose?: unknown }[] };
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return asArray(parsed?.icons)
    .filter((icon) => typeof icon?.src === "string" && !/maskable|monochrome/i.test(String(icon.purpose ?? "")) )
    .map((icon) => ({ url: resolve(icon.src as string, manifestUrl), size: declaredSize(typeof icon.sizes === "string" ? icon.sizes : null) }))
    .filter((i): i is { url: string; size: number } => Boolean(i.url) && !i.url!.startsWith("data:"))
    .sort((a, b) => b.size - a.size)
    .map((i) => ({ kind: "manifest" as const, url: i.url, width: i.size || undefined, height: i.size || undefined }));
}

/** Whether a picture of this size could be a logo rather than a banner or a product photo. */
export function logoSized(width: number | undefined, height: number | undefined): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  return width <= 640 && height <= 640 && ratio >= 0.5 && ratio <= 2;
}

/** Whether a picture of this size has the long, low shape of a written name, rather than a photo. */
export function wordmarkSized(width: number | undefined, height: number | undefined): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  return ratio >= 2.5 && ratio <= 12 && height <= 400;
}

/** A share picture counts as a logo when it is named as one, or is shaped like one. */
export function ogLooksLikeLogo(url: string, width: number | undefined, height: number | undefined): boolean {
  let file = url;
  try {
    file = new URL(url).pathname.split("/").pop() ?? url;
  } catch {
    // Not an address. The text itself is checked.
  }
  return /logo|brand/i.test(file) || logoSized(width, height) || wordmarkSized(width, height);
}

/** The share picture, only when it is plainly a logo: named as one, or small and square-ish, or wordmark shaped. */
function ogLogo(html: string, pageUrl: string): LogoCandidate[] {
  const meta = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(match[0], "property") ?? attr(match[0], "name") ?? "").toLowerCase();
    const content = attr(match[0], "content");
    if (key && content != null && !meta.has(key)) meta.set(key, content);
  }
  const url = resolve(meta.get("og:image:secure_url") ?? meta.get("og:image"), pageUrl);
  if (!url || url.startsWith("data:")) return [];
  const width = Number(meta.get("og:image:width")) || undefined;
  const height = Number(meta.get("og:image:height")) || undefined;
  return ogLooksLikeLogo(url, width, height) ? [{ kind: "og-image", url, width, height }] : [];
}

/**
 * Whether the page is an empty shell that script fills in later, so its header holds nothing to read: it has
 * scripts, no pictures, and almost no text or markup once scripts and styles are taken out.
 */
export function looksLikeShell(html: string): boolean {
  const body = bodyOf(html).replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<style\b[\s\S]*?<\/style>/gi, "").replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");
  const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const tags = (body.match(/<[a-z][^>]*>/gi) ?? []).length;
  const pictures = /<(img|svg|picture)\b/i.test(body);
  const mount = /<[a-z-]+\b[^>]*\sid\s*=\s*["'](root|app|__next|__nuxt|svelte|main-app|application)["']|<app-root\b/i.test(body);
  const scripted = /<script\b/i.test(html);
  return scripted && !pictures && text.length < 200 && tags < 25 && (mount || text.length < 40);
}

/** Common logo addresses, tried only for a page drawn entirely by script. */
export const GUESSED_LOGO_PATHS = ["/logo.svg", "/images/logo.svg", "/assets/logo.svg"];

/**
 * Other language or country versions of the home page named in a sitemap, best first: Australian English, then
 * English, then the default. Used when the home page itself is an empty shell.
 */
export function homeAlternatesFromSitemap(xml: string, homeUrl: string): string[] {
  const same = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
  for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = block[1].match(/<loc>\s*([^<]+?)\s*<\/loc>/i)?.[1]?.replace(/&amp;/g, "&");
    if (!loc || !same(loc, homeUrl)) continue;
    const alternates = [...block[1].matchAll(/<xhtml:link\b[^>]*>/gi)]
      .map((m) => ({ lang: (attr(m[0], "hreflang") ?? "").toLowerCase(), href: attr(m[0], "href") }))
      .filter((a): a is { lang: string; href: string } => Boolean(a.href) && !same(a.href!, homeUrl));
    const rank = (lang: string) => (lang === "en-au" ? 0 : lang === "en" || lang.startsWith("en-") ? 1 : lang === "x-default" ? 2 : 3);
    return [...new Set(alternates.sort((a, b) => rank(a.lang) - rank(b.lang)).map((a) => a.href))];
  }
  return [];
}

/** A candidate that says it is smaller than a usable logo, such as a 32px favicon. */
const declaredSmall = (c: LogoCandidate) => Boolean(c.width && c.height && Math.max(c.width, c.height) < MIN_LOGO_PX);

/**
 * Every logo the home page offers, in the order to try them (see LogoKind). Within that order, anything that says
 * it is under 64px goes to the back. The site's /favicon.ico is always last, since most sites have one even when
 * the page does not name it. For a page drawn entirely by script, a few common logo addresses are guessed too.
 */
export function findLogoCandidates(html: string, pageUrl: string): LogoCandidate[] {
  const all = [
    ...headerLogos(html, pageUrl),
    ...themeLogos(html, pageUrl),
    ...jsonLdLogos(html, pageUrl),
    ...ogLogo(html, pageUrl),
    ...manifestLinks(html, pageUrl),
    ...iconLinks(html, pageUrl, "apple-touch-icon"),
    ...iconLinks(html, pageUrl, "mask-icon"),
    ...iconLinks(html, pageUrl, "favicon"),
  ];
  if (looksLikeShell(html)) for (const path of GUESSED_LOGO_PATHS) all.push({ kind: "guess", url: new URL(path, pageUrl).toString() });
  const seen = new Set<string>();
  const ordered = all
    .filter((c) => {
      const key = c.url ?? c.svg ?? "";
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Number(declaredSmall(a)) - Number(declaredSmall(b)) || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  const fallback = resolve("/favicon.ico", pageUrl);
  if (fallback && !seen.has(fallback)) ordered.push({ kind: "favicon", url: fallback });
  return ordered;
}

/** Whether a kept logo's address looks like a browser or phone icon rather than the logo itself. */
export function looksLikeIconSource(sourceUrl: string | null): boolean {
  if (!sourceUrl) return false;
  let path = sourceUrl;
  try {
    path = new URL(sourceUrl).pathname;
  } catch {
    // Not an address. The text itself is checked.
  }
  return /favicon|apple-touch|android-chrome|mstile|safari-pinned|\.ico$|(^|[/_-])icon[-_.]?\d*(x\d+)?\.(png|svg|ico)$/i.test(path);
}

const UNSAFE_ELEMENTS = ["script", "foreignObject", "iframe", "embed", "object", "audio", "video", "animate", "set", "animateTransform", "animateMotion", "handler", "listener"];

/**
 * An SVG made safe to keep and draw: no scripts, no event handlers, no links out, no embedded HTML, and no
 * references to anything outside the file. Returns null when what is left is not an SVG.
 */
export function sanitiseSvg(input: string): string | null {
  let svg = input.replace(/^﻿/, "").replace(/<\?xml[\s\S]*?\?>/gi, "").replace(/<!DOCTYPE[\s\S]*?>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const start = svg.search(/<svg\b/i);
  const end = svg.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  svg = svg.slice(start, end + 6);
  // Whole elements that can run code, load other documents or carry HTML.
  for (const tag of UNSAFE_ELEMENTS) {
    svg = svg.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "").replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, "gi"), "");
  }
  // Event handler attributes, in any quoting.
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Links and references: only ones inside the file (#id) or embedded pictures are kept.
  svg = svg.replace(/\s+(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (whole, dq?: string, sq?: string, bare?: string) => {
    const value = (dq ?? sq ?? bare ?? "").trim();
    return value.startsWith("#") || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(value) ? whole : "";
  });
  // Styles that reach outside the file, and the old ways of running script from a style.
  svg = svg.replace(/url\(\s*(['"]?)(?!#)[^)]*\1\s*\)/gi, "none").replace(/@import[^;]*;?/gi, "").replace(/expression\s*\(/gi, "(").replace(/javascript:/gi, "");
  return /^<svg\b[\s\S]*<\/svg>$/i.test(svg) ? svg : null;
}

/** The PNG pictures inside an .ico file, largest first. Older bitmap entries are skipped. */
export function pngsFromIco(bytes: Uint8Array): Uint8Array[] {
  if (bytes.length < 6 || bytes[0] !== 0 || bytes[1] !== 0 || bytes[2] !== 1 || bytes[3] !== 0) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4, true);
  const entries: { size: number; data: Uint8Array }[] = [];
  for (let i = 0; i < count && 6 + i * 16 + 16 <= bytes.length; i++) {
    const at = 6 + i * 16;
    const width = bytes[at] || 256;
    const length = view.getUint32(at + 8, true);
    const offset = view.getUint32(at + 12, true);
    if (offset + length > bytes.length || length < 8) continue;
    const data = bytes.subarray(offset, offset + length);
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) entries.push({ size: width, data });
  }
  return entries.sort((a, b) => b.size - a.size).map((e) => e.data);
}

const SKIP_WORDS = new Set(["the", "and", "&", "of", "pty", "ltd", "limited", "co", "inc", "group", "au", "australia"]);

/** One or two letters for a supplier with no logo, such as "FS" for The Furniture Store, or "M" for Mobilia. */
export function supplierInitials(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[\s\-_/.,+]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}&]/gu, ""))
    .filter(Boolean);
  const kept = words.filter((w) => !SKIP_WORDS.has(w.toLowerCase()));
  const use = kept.length ? kept : words.filter((w) => w !== "&");
  if (!use.length) return "?";
  const letters = use.length === 1 ? use[0].slice(0, 1) : use[0].slice(0, 1) + use[1].slice(0, 1);
  return letters.toUpperCase();
}

/** A colour typed or chosen for behind a logo, as #rrggbb, or null when it is not one. */
export function cleanBackground(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return null;
}

export const WHITE_TILE = "#ffffff";
export const DARK_TILE = "#1f1f1f";

/**
 * Picks the tile colour for a logo from its pixels: a dark tile for a light logo on a clear background, which
 * would vanish on white, and white for everything else. Takes RGBA bytes.
 */
export function backgroundFor(rgba: Uint8Array): string {
  let seen = 0;
  let light = 0;
  let clear = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 32) {
      clear++;
      continue;
    }
    seen++;
    const luminance = (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255;
    if (luminance > 0.85) light++;
  }
  if (!seen) return WHITE_TILE;
  // Mostly clear, and what is drawn is nearly all white or very pale.
  return clear / (rgba.length / 4) > 0.2 && light / seen > 0.8 ? DARK_TILE : WHITE_TILE;
}
