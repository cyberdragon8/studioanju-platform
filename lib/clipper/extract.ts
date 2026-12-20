import { parseMoney } from "@/lib/pricing/money";
import { parseDimensions } from "@/lib/scraping/dimensions";
import { parseJsonLdProducts } from "@/lib/scraping/jsonld";
import { parseMetaProduct } from "@/lib/scraping/meta";
import { parseShopifyProducts } from "@/lib/scraping/shopify";
import { decodeEntities } from "@/lib/scraping/entities";
import { clip, stripHtml, type ScrapedProduct } from "@/lib/scraping/types";

// Reads one product from one web page. Pure, so it is covered by unit tests. The page's own product data is
// used first (the same readers the supplier imports use), then its link preview tags. What neither gives is
// left empty for the designer, or for the AI reader, to fill in.

export const MAX_CLIP_IMAGES = 6;
export const MAX_CLIP_DOCUMENTS = 10;

export type ClippedVariant = { sku: string | null; name: string; retailCents: number | null; available: boolean };
export type ClippedDocument = { name: string; url: string };

export type ClippedPage = {
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  // The price shown on the page, in cents of whatever currency the page uses.
  priceCents: number | null;
  // Three letter code when the page states one, for example AUD.
  currency: string | null;
  sku: string | null;
  available: boolean;
  images: string[];
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  materials: string | null;
  colour: string | null;
  documents: ClippedDocument[];
  variants: ClippedVariant[];
  // Which reader found the product, shown to the designer in plain words.
  method: "page_data" | "preview_tags" | "ai";
};

type Node = Record<string, unknown>;
const asArray = <T>(value: T | T[] | undefined | null): T[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : value && typeof value === "object" && "name" in value ? str((value as Node).name) : null);

const decode = (value: string) => decodeEntities(value);

export function absoluteUrl(value: string | null | undefined, pageUrl: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(decode(value.trim()), pageUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString().slice(0, 1000) : null;
  } catch {
    return null;
  }
}

// One attribute of a tag, whichever quotes it uses.
function attribute(tag: string, name: string): string | null {
  const found = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return found ? (found[1] ?? found[2] ?? "") : null;
}

function productNodes(html: string): Node[] {
  const found: Node[] = [];
  const collect = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== "object") return;
    const n = node as Node;
    const types = asArray(n["@type"] as string | string[]);
    if (types.includes("Product") || types.includes("ProductGroup")) found.push(n);
    if (n["@graph"]) collect(n["@graph"]);
  };
  for (const match of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collect(JSON.parse(match[1].trim()));
    } catch {
      // A broken block on the page is skipped.
    }
  }
  return found;
}

function nodeImages(node: Node, pageUrl: string): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    for (const entry of asArray(value as unknown[])) {
      const raw = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (str((entry as Node).url) ?? str((entry as Node).contentUrl)) : null;
      const url = absoluteUrl(raw, pageUrl);
      if (url) out.push(url);
    }
  };
  add(node.image);
  for (const variant of asArray(node.hasVariant as Node[])) add(variant?.image);
  return out;
}

function nodeCurrency(node: Node): string | null {
  const offers = [...asArray(node.offers as Node[]), ...asArray(node.hasVariant as Node[]).flatMap((v) => asArray(v?.offers as Node[]))];
  for (const offer of offers) {
    const code = str(offer?.priceCurrency) ?? str((offer?.priceSpecification as Node | undefined)?.priceCurrency) ?? asArray(offer?.offers as Node[]).map((o) => str(o?.priceCurrency)).find(Boolean);
    if (code && /^[A-Za-z]{3}$/.test(code)) return code.toUpperCase();
  }
  return null;
}

// Every value of a link preview tag, in page order. A page may repeat og:image once per picture.
function metaValues(html: string, wanted: string[]): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attribute(match[0], "property") ?? attribute(match[0], "name");
    const content = attribute(match[0], "content");
    if (key == null || content == null) continue;
    if (wanted.includes(key.toLowerCase())) out.push(decode(content));
  }
  return out;
}

const NOT_A_PRODUCT_PICTURE = /(logo|icon|sprite|placeholder|spinner|loader|avatar|badge|payment|flag|pixel|tracking|\.svg(\?|$)|\.gif(\?|$))/i;

// Pictures in the page body whose description names the product. Used to fill the gallery when the page's
// own product data lists only one picture.
function namedPictures(html: string, name: string, pageUrl: string): string[] {
  const words = name.toLowerCase().split(/\s+/).filter((w) => w.length > 2).slice(0, 3);
  if (!words.length) return [];
  const out: string[] = [];
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const alt = decode(attribute(match[0], "alt") ?? "").toLowerCase();
    if (!alt || !words.every((w) => alt.includes(w))) continue;
    const url = absoluteUrl(attribute(match[0], "data-zoom-image") ?? attribute(match[0], "data-src") ?? attribute(match[0], "src"), pageUrl);
    if (url) out.push(url);
  }
  return out;
}

// Shops serve one picture at many sizes. Two addresses that differ only by a size are the same picture.
export const pictureKey = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname.replace(/_(\d+x\d*|\d*x\d+|small|medium|large|grande|compact|thumb)(?=\.[a-z]+$)/i, "")}`.toLowerCase();
  } catch {
    return url;
  }
};

export function uniquePictures(urls: string[], max = MAX_CLIP_IMAGES): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    if (NOT_A_PRODUCT_PICTURE.test(url)) continue;
    const key = pictureKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
    if (out.length >= max) break;
  }
  return out;
}

function decodeSafe(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Links to specification sheets and other PDF files on the page.
export function documentLinks(html: string, pageUrl: string): ClippedDocument[] {
  const seen = new Set<string>();
  const out: ClippedDocument[] = [];
  for (const match of html.matchAll(/<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = absoluteUrl(match[1] ?? match[2], pageUrl);
    if (!url || !/\.pdf$/i.test(new URL(url).pathname) || seen.has(url)) continue;
    seen.add(url);
    const label = stripHtml(match[3]);
    const file = decodeSafe(new URL(url).pathname.split("/").pop() ?? "").replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim();
    out.push({ name: (label.length >= 3 ? label : file || "Specification Sheet").slice(0, 160), url });
    if (out.length >= MAX_CLIP_DOCUMENTS) break;
  }
  return out;
}

// "Materials: solid oak, linen" written in the page's own words. Stops at the end of the phrase.
function labelled(text: string, label: string): string | null {
  const found = text.match(new RegExp(`(?:^|[\\s.;|>])(?:${label})\\s*[:\\-]\\s*([^.;|\\n]{2,120})`, "i"));
  if (!found) return null;
  // The next label on the same line ends this one.
  const value = found[1].split(/\s+(?:Colou?r|Materials?|Finish|Dimensions?|Size|Weight|Care|SKU|Code|Width|Depth|Height|Lead Time|Warranty)\s*:/i)[0].trim();
  return value.length >= 2 ? value : null;
}

const pathOf = (url: string | null) => {
  try {
    return url ? new URL(url).pathname.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
};

function toVariants(product: ScrapedProduct): ClippedVariant[] {
  return product.variants.slice(0, 60).map((v) => ({ sku: v.sku, name: v.name, retailCents: v.retailCents, available: v.available }));
}

// Reads the product a page is about. Returns null when the page carries no product data and no preview tags,
// which is when the AI reader is tried.
export function extractFromHtml(html: string, pageUrl: string): ClippedPage | null {
  const structured = parseJsonLdProducts(html, pageUrl);
  // A page can describe related products as well. The one whose address is this page is the page's own.
  const own = structured.find((p) => pathOf(p.url) === pathOf(pageUrl)) ?? structured[0] ?? null;
  const preview = parseMetaProduct(html, pageUrl)[0] ?? null;
  const base = own ?? preview;
  if (!base) return null;

  const nodes = productNodes(html);
  const node = nodes.find((n) => str(n.name)?.slice(0, 200) === base.name) ?? nodes[0] ?? null;
  const text = stripHtml(html);
  const priced = base.variants.find((v) => v.retailCents != null) ?? base.variants[0];
  const sizes = base.sizes ?? parseDimensions(text);
  const currency =
    (node ? nodeCurrency(node) : null) ??
    metaValues(html, ["product:price:currency", "og:price:currency"])
      .map((c) => c.trim().toUpperCase())
      .find((c) => /^[A-Z]{3}$/.test(c)) ??
    null;
  const fromData = [...(base.imageUrl ? [base.imageUrl] : []), ...(node ? nodeImages(node, pageUrl) : [])];
  const fromTags = metaValues(html, ["og:image:secure_url", "og:image"])
    .map((v) => absoluteUrl(v, pageUrl))
    .filter((v): v is string => Boolean(v));
  const images = uniquePictures([...fromData, ...fromTags, ...namedPictures(html, base.name, pageUrl)]);

  return {
    name: base.name,
    brand: base.brand ?? preview?.brand ?? null,
    category: base.category ?? preview?.category ?? null,
    description: base.description ?? preview?.description ?? null,
    priceCents: priced?.retailCents ?? preview?.variants[0]?.retailCents ?? null,
    currency,
    sku: priced?.sku ?? clip(node ? (str(node.sku) ?? str(node.mpn)) : null, 80) ?? preview?.variants[0]?.sku ?? null,
    available: base.variants.some((v) => v.available),
    images,
    widthMm: sizes?.widthMm ?? null,
    depthMm: sizes?.depthMm ?? null,
    heightMm: sizes?.heightMm ?? null,
    materials: clip(node ? str(node.material) : null, 300) ?? clip(labelled(text, "Materials?|Made From|Composition"), 300),
    colour: clip(node ? str(node.color) : null, 120) ?? clip(labelled(text, "Colou?r"), 120),
    documents: documentLinks(html, pageUrl),
    variants: toVariants(base),
    method: own ? "page_data" : "preview_tags",
  };
}

// A Shopify shop publishes each product as JSON beside its page, with every picture and option. When the
// page is one of those, this is the address of that JSON.
export function shopifyProductJsonUrl(pageUrl: string, html: string): string | null {
  try {
    const url = new URL(pageUrl);
    const handle = url.pathname.match(/\/products\/([^/?#]+)\/?$/)?.[1];
    if (!handle || !/cdn\.shopify\.com|Shopify\.(theme|shop)|myshopify\.com/i.test(html)) return null;
    return `${url.origin}/products/${handle}.json`;
  } catch {
    return null;
  }
}

// Keeps everything already found and takes only what is missing from a second reading.
export function fillGaps(page: ClippedPage, other: Partial<ClippedPage>): ClippedPage {
  const out = { ...page } as Record<string, unknown>;
  for (const [key, value] of Object.entries(other)) {
    if (key === "method" || key === "available" || key === "variants") continue;
    const current = out[key];
    const empty = current == null || current === "" || (Array.isArray(current) && current.length === 0);
    if (empty && value != null && value !== "" && !(Array.isArray(value) && value.length === 0)) out[key] = value;
  }
  return out as ClippedPage;
}

export function mergeShopify(page: ClippedPage | null, json: unknown, pageUrl: string): ClippedPage | null {
  const raw = (json as { product?: Record<string, unknown> } | null)?.product;
  if (!raw || typeof raw !== "object") return page;
  const product = parseShopifyProducts({ products: [raw] }, new URL(pageUrl).origin)[0];
  if (!product) return page;
  const pictures = asArray(raw.images as { src?: string }[])
    .map((i) => absoluteUrl(i?.src, pageUrl))
    .filter((v): v is string => Boolean(v));
  const priced = product.variants.find((v) => v.retailCents != null) ?? product.variants[0];
  const fromShop: ClippedPage = {
    name: product.name,
    brand: product.brand,
    category: product.category,
    description: product.description,
    priceCents: priced?.retailCents ?? null,
    currency: null,
    sku: priced?.sku ?? null,
    available: product.variants.some((v) => v.available),
    images: uniquePictures(pictures),
    widthMm: product.sizes?.widthMm ?? null,
    depthMm: product.sizes?.depthMm ?? null,
    heightMm: product.sizes?.heightMm ?? null,
    materials: null,
    colour: null,
    documents: [],
    variants: toVariants(product),
    method: "page_data",
  };
  if (!page) return fromShop;
  return fillGaps({ ...page, images: uniquePictures([...page.images, ...fromShop.images]), variants: fromShop.variants.length > page.variants.length ? fromShop.variants : page.variants }, fromShop);
}

// Signs that a page is a bot check or a refusal, not the product page that was asked for.
export function looksLikeBlockPage(html: string): boolean {
  const head = html.slice(0, 6000);
  return /<title>\s*(Just a moment|Attention Required|Access Denied|Are you a robot|Pardon Our Interruption|Request Blocked|Security Check)/i.test(head) || /cf-challenge|cf_chl_opt|g-recaptcha|h-captcha|px-captcha|datadome/i.test(head);
}

// The price as text for the form, when it can be taken as Australian dollars. A page that states another
// currency leaves the price for the designer to convert.
export function audPriceText(page: Pick<ClippedPage, "priceCents" | "currency">): string {
  if (page.priceCents == null || (page.currency && page.currency !== "AUD")) return "";
  return page.priceCents % 100 === 0 ? String(page.priceCents / 100) : (page.priceCents / 100).toFixed(2);
}

export const formatForeignPrice = (page: Pick<ClippedPage, "priceCents" | "currency">) => (page.priceCents == null || !page.currency ? null : `${page.currency} ${(page.priceCents / 100).toFixed(2)}`);

export const parsePriceText = (value: string) => parseMoney(value.replace(/^[A-Za-z]{0,3}\s*/, ""));
