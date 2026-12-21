import { decodeEntities } from "./entities";

// Every picture a supplier gives for one product, in its order, main picture first. The same picture is often listed
// more than once at different sizes (Shopify's chair_800x.jpg and chair.jpg?v=2, WordPress's chair-300x300.jpg), so
// each address is reduced to a key that leaves the size out, and only the first of each key is kept. Pure, so the
// tests can check the rules.

/** The most pictures kept for one product, main picture included. */
export const GALLERY_MAX = 12;

const PICTURE_FILE = /\.(jpe?g|png|webp|gif|avif)$/i;
// Shopify's size words and sizes on a file name: _800x, _x600, _800x600, _grande, _800x600_crop_center, @2x.
const SHOPIFY_SIZE = /_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\d+x)?(?=\.(?:jpe?g|png|webp|gif|avif)$)/i;
// WordPress and most shop systems: chair-300x300.jpg next to chair.jpg.
const DIMENSION_SUFFIX = /-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp|gif|avif)$)/i;
// Query values that only pick a size, a format or a version. Anything else in the query may be what finds the picture.
const SIZE_PARAMS = new Set(["width", "height", "w", "h", "crop", "fit", "format", "fm", "q", "quality", "auto", "dpr", "v", "_", "version", "size"]);
// Pictures that are never of the product: tracking pixels, spacers, logos and icons.
const NOT_A_PRODUCT = /(?:^|\/|[-_.])(?:spacer|pixel|blank|placeholder|loading|sprite|logo|icons?|favicon|badge|payment|flag)(?:[-_.][^/]*)?$/i;

const isShopifyCdn = (host: string) => host === "cdn.shopify.com" || host.endsWith(".shopifycdn.com") || host.endsWith(".shopifycdn.net");

/** A picture address made absolute from the page it was found on, or null when it is not a web picture. */
export function absolutePicture(raw: string | null | undefined, base?: string): string | null {
  const text = decodeEntities((raw ?? "").trim());
  if (!text || text.startsWith("data:")) return null;
  try {
    const url = base ? new URL(text, base) : new URL(text.startsWith("//") ? `https:${text}` : text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * The address a gallery picture is stored from. On Shopify's own image network the size is taken off, so the full
 * size picture is stored and never a small one. Elsewhere the address is kept as the supplier gave it.
 */
export function fullSizePicture(url: string): string {
  try {
    const parsed = new URL(url);
    if (!isShopifyCdn(parsed.hostname.toLowerCase())) return url;
    parsed.pathname = parsed.pathname.replace(SHOPIFY_SIZE, "");
    for (const key of [...parsed.searchParams.keys()]) if (key !== "v") parsed.searchParams.delete(key);
    return parsed.toString();
  } catch {
    return url;
  }
}

/** What makes two addresses the same picture: host and path with any size taken off, and the query left out where it only picks a size. */
export function pictureKey(url: string): string {
  try {
    const parsed = new URL(url);
    let path = parsed.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // A broken escape is compared as it is.
    }
    path = path.replace(SHOPIFY_SIZE, "").replace(DIMENSION_SUFFIX, "").toLowerCase();
    const kept = [...parsed.searchParams].filter(([k]) => !SIZE_PARAMS.has(k.toLowerCase())).sort(([a], [b]) => a.localeCompare(b));
    const query = kept.length ? `?${kept.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
    return `${parsed.hostname.toLowerCase().replace(/^www\./, "")}${path}${query}`;
  } catch {
    return url;
  }
}

/** True when an address looks like a product photo: a picture file, or an address on an image network, and not a logo or icon. */
export function looksLikeProductPicture(url: string): boolean {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    if (/\.svg$/i.test(path) || NOT_A_PRODUCT.test(path)) return false;
    return PICTURE_FILE.test(path) || /\/(images?|media|uploads|files|products?|assets)\//i.test(path) || isShopifyCdn(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Every picture of a product, in order, each once, at most GALLERY_MAX. The first address is the main picture and is
 * kept exactly as given when it is already a full web address, so a product's main picture never changes because of
 * this. The rest are made absolute, taken at full size where the image network allows it, and dropped when they
 * repeat a picture already listed.
 */
export function galleryUrls(urls: (string | null | undefined)[], base?: string, max = GALLERY_MAX): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const absolute = absolutePicture(raw, base);
    if (!absolute) continue;
    const key = pictureKey(absolute);
    if (seen.has(key)) continue;
    // The main picture is trusted as it is. The others have to look like a product photo.
    if (out.length && !looksLikeProductPicture(absolute)) continue;
    seen.add(key);
    const trimmed = (raw ?? "").trim();
    out.push(out.length ? fullSizePicture(absolute) : /^https?:\/\//i.test(trimmed) ? trimmed : absolute);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * The extra pictures of a product, beyond its main one: the list with the main picture and any repeat of it left out.
 * This is what is kept in the product's gallery.
 */
export function extraPictures(hero: string | null | undefined, imageUrls: string[] | null | undefined, max = GALLERY_MAX - 1): string[] {
  const seen = new Set<string>(hero ? [pictureKey(hero)] : []);
  const out: string[] = [];
  for (const url of imageUrls ?? []) {
    const key = pictureKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
    if (out.length >= max) break;
  }
  return out;
}

const RELATED = /(related|recommend|you[-_\s]may[-_\s]also|also[-_\s]like|upsell|cross[-_\s]?sell|recently[-_\s]viewed|complete[-_\s]the[-_\s]look)/i;
const GALLERY_BLOCK = /<(?:div|ul|section|figure|ol|aside|media-gallery|product-gallery|slider-component)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:product[-_]?(?:gallery|media|images|photos|slider|carousel|thumbnails)|woocommerce-product-gallery|gallery[-_]?(?:main|thumbs|slider)|product__media|pdp[-_]?(?:gallery|images|media))[^"']*["'][^>]*>/i;
// Attributes that hold the large version of a picture in common shop themes and zoom plugins.
const LARGE_ATTRS = ["data-zoom-image", "data-large_image", "data-large-image", "data-zoom", "data-full", "data-full-src", "data-large", "data-original", "data-image-large", "data-master"];
const SRC_ATTRS = ["data-src", "data-lazy-src", "src"];

const attribute = (tag: string, name: string): string | null => {
  const match = tag.match(new RegExp(`\\s${name.replace(/-/g, "\\-")}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return match ? (match[1] ?? match[2] ?? null) : null;
};

/** The widest picture a srcset offers. */
function widestInSrcset(srcset: string | null): string | null {
  if (!srcset) return null;
  let best: { url: string; width: number } | null = null;
  for (const part of srcset.split(",")) {
    const [url, size] = part.trim().split(/\s+/);
    if (!url) continue;
    const width = size?.endsWith("w") ? Number(size.slice(0, -1)) : size?.endsWith("x") ? Number(size.slice(0, -1)) * 1000 : 0;
    if (!best || width > best.width) best = { url, width };
  }
  return best?.url ?? null;
}

/**
 * The pictures in a product page's own gallery, for pages whose product block lists only the main picture. Only the
 * part of the page marked as the product's gallery is read (the usual class names of shop themes), and reading
 * stops where related products begin, so other products' pictures are never taken. Large picture links (zoom
 * pictures and full size links) are preferred over the small pictures shown.
 */
export function htmlGalleryImages(html: string, pageUrl: string): string[] {
  const start = html.match(GALLERY_BLOCK);
  if (!start || start.index == null) return [];
  let block = html.slice(start.index, start.index + 60_000);
  const related = block.slice(start[0].length).match(RELATED);
  if (related?.index != null) block = block.slice(0, start[0].length + related.index);
  const found: string[] = [];
  for (const match of block.matchAll(/<(?:img|a|div|li|figure|source)\b[^>]*>/gi)) {
    const tag = match[0];
    const large = LARGE_ATTRS.map((a) => attribute(tag, a)).find(Boolean);
    const href = /^<a\b/i.test(tag) ? attribute(tag, "href") : null;
    const linked = href && PICTURE_FILE.test(href.split("?")[0]) ? href : null;
    const shown = /^<img\b/i.test(tag) ? (widestInSrcset(attribute(tag, "data-srcset") ?? attribute(tag, "srcset")) ?? SRC_ATTRS.map((a) => attribute(tag, a)).find(Boolean)) : null;
    const url = absolutePicture(large ?? linked ?? shown, pageUrl);
    if (url && looksLikeProductPicture(url)) found.push(url);
  }
  return galleryUrls(found, pageUrl);
}
