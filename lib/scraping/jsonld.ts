import { cleanText } from "./entities";
import { parseMoney } from "@/lib/pricing/money";
import { parseDimensions } from "./dimensions";
import { galleryUrls } from "./gallery";
import { clip, stripHtml, type ScrapedProduct, type ScrapedVariant } from "./types";

// Many shops describe each product in a schema.org "Product" block inside the page. This reads those blocks.

type Node = Record<string, unknown>;
const asArray = <T>(value: T | T[] | undefined | null): T[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
const text = (value: unknown): string | null => (typeof value === "string" ? cleanText(value) : typeof value === "number" ? String(value) : value && typeof value === "object" && "name" in value ? text((value as Node).name) : null);
const isType = (node: Node, type: string) => asArray(node["@type"] as string | string[]).includes(type);

function collect(node: unknown, found: Node[]) {
  if (Array.isArray(node)) return node.forEach((n) => collect(n, found));
  if (!node || typeof node !== "object") return;
  const n = node as Node;
  if (isType(n, "Product") || isType(n, "ProductGroup")) found.push(n);
  if (n["@graph"]) collect(n["@graph"], found);
}

// A picture can be given as an address, as an object holding one, or as a list of either. Addresses that
// start with // or / are completed from the page's own address. Every picture, in the order given.
function picturesOf(value: unknown, pageUrl: string): string[] {
  const out: string[] = [];
  for (const entry of asArray(value as unknown[])) {
    const raw = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (text((entry as Node).url) ?? text((entry as Node).contentUrl)) : null;
    if (!raw?.trim()) continue;
    try {
      const resolved = new URL(raw.trim(), pageUrl);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") out.push(resolved.toString());
    } catch {
      // Not an address. Try the next one.
    }
  }
  return out;
}
const pictureOf = (value: unknown, pageUrl: string): string | null => picturesOf(value, pageUrl)[0] ?? null;

function offerVariant(offer: Node, fallbackId: string, index: number): ScrapedVariant {
  const price = offer.price ?? (offer.priceSpecification as Node | undefined)?.price ?? offer.lowPrice;
  const availability = String(offer.availability ?? "");
  const sku = text(offer.sku);
  return {
    externalId: sku ?? `${fallbackId}#${index}`,
    sku: clip(sku, 80),
    name: clip(text(offer.name), 160) ?? "Standard",
    retailCents: price == null ? null : parseMoney(String(price)),
    tradeCents: null,
    available: !/OutOfStock|Discontinued|SoldOut/i.test(availability),
  };
}

export function parseJsonLdProducts(html: string, pageUrl: string): ScrapedProduct[] {
  const nodes: Node[] = [];
  for (const match of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collect(JSON.parse(match[1].trim()), nodes);
    } catch {
      // A broken block on the page is skipped.
    }
  }

  const out: ScrapedProduct[] = [];
  for (const node of nodes) {
    const name = text(node.name);
    if (!name) continue;
    const url = text(node.url) ?? pageUrl;
    const sku = text(node.sku) ?? text(node.productID);
    const externalId = sku ?? new URL(url, pageUrl).pathname;
    // A product group lists its options as variants, each with its own offer.
    const offerNodes = isType(node, "ProductGroup") ? asArray(node.hasVariant as Node[]).flatMap((v) => asArray(v.offers as Node[]).map((o) => ({ ...o, name: o.name ?? v.name, sku: o.sku ?? v.sku }))) : asArray(node.offers as Node[]).flatMap((o) => (isType(o, "AggregateOffer") && o.offers ? asArray(o.offers as Node[]) : [o]));
    const variants = offerNodes.map((o, i) => offerVariant(o, externalId, i));
    if (!variants.length) variants.push({ externalId, sku: clip(sku, 80), name: "Standard", retailCents: null, tradeCents: null, available: true });
    // A product sold in several options often carries its pictures on the options, not on the product itself.
    const picture = pictureOf(node.image, pageUrl) ?? asArray(node.hasVariant as Node[]).map((v) => pictureOf(v.image, pageUrl)).find(Boolean) ?? null;
    // Every picture: the product's own, then each option's, main picture first.
    const pictures = galleryUrls([picture, ...picturesOf(node.image, pageUrl), ...asArray(node.hasVariant as Node[]).flatMap((v) => picturesOf(v.image, pageUrl))].map((u) => (u && u.length <= 1000 ? u : null)));
    let absoluteUrl: string;
    try {
      absoluteUrl = new URL(url, pageUrl).toString();
    } catch {
      absoluteUrl = pageUrl;
    }
    // Sizes may be listed as named properties of the product, or written into its description.
    const properties = asArray(node.additionalProperty as Node[]).map((p) => `${text(p.name) ?? ""} ${text(p.value) ?? ""}`).join(". ");
    const description = stripHtml(text(node.description));
    out.push({
      sizes: parseDimensions(properties) ?? parseDimensions(description),
      externalId: externalId.slice(0, 300),
      name: name.slice(0, 200),
      brand: clip(text(node.brand), 120),
      category: clip(text(node.category), 120),
      description: clip(stripHtml(text(node.description)), 4000),
      url: absoluteUrl,
      imageUrl: clip(picture, 1000),
      imageUrls: pictures,
      variants,
    });
  }
  return out;
}
