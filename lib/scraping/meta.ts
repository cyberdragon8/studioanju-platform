import { decodeEntities } from "./entities";
import { parseMoney } from "@/lib/pricing/money";
import { parseDimensions } from "./dimensions";
import { galleryUrls } from "./gallery";
import { clip, stripHtml, type ScrapedProduct } from "./types";

// Some product pages carry no structured product block. Most still describe themselves in the tags used
// for link previews: a title, a picture, a description and sometimes a price. This reads those.

function metaTags(html: string): { tags: Map<string, string>; images: string[] } {
  const tags = new Map<string, string>();
  // A page may give several preview pictures, one tag each. All are kept, in order.
  const images: string[] = [];
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) => match[0].match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
    const key = attr("property") ?? attr("name");
    const content = attr("content");
    if (!key || !content) continue;
    const name = (key[1] ?? key[2]).toLowerCase();
    const value = content[1] ?? content[2] ?? "";
    if ((name === "og:image" || name === "og:image:secure_url" || name === "og:image:url") && value) images.push(value);
    if (!tags.has(name)) tags.set(name, value);
  }
  return { tags, images };
}

export function parseMetaProduct(html: string, pageUrl: string): ScrapedProduct[] {
  const { tags, images } = metaTags(html);
  const title = stripHtml(tags.get("og:title") ?? "");
  if (!title) return [];
  const siteName = stripHtml(tags.get("og:site_name") ?? "");
  // Titles are often written as "Product | Shop". The shop's name is dropped.
  const name = title.split(/\s+[|\u2013\u2014]\s+|\s+-\s+/).filter((part) => part && part.toLowerCase() !== siteName.toLowerCase())[0] ?? title;
  const price = tags.get("product:price:amount") ?? tags.get("og:price:amount");
  const image = tags.get("og:image:secure_url") ?? tags.get("og:image");
  const externalId = new URL(pageUrl).pathname;
  let imageUrl: string | null = null;
  try {
    imageUrl = image ? new URL(decodeEntities(image), pageUrl).toString() : null;
  } catch {
    imageUrl = null;
  }
  const sku = clip(tags.get("product:retailer_item_id"), 80);
  return [
    {
      sizes: parseDimensions(stripHtml(html)),
      externalId: externalId.slice(0, 300),
      name: name.slice(0, 200),
      brand: clip(stripHtml(tags.get("product:brand") ?? ""), 120),
      category: clip(stripHtml(tags.get("product:category") ?? ""), 120),
      description: clip(stripHtml(tags.get("og:description") ?? tags.get("description") ?? ""), 4000),
      url: pageUrl,
      imageUrl: clip(imageUrl, 1000),
      imageUrls: galleryUrls([imageUrl, ...images.map((i) => decodeEntities(i))], pageUrl),
      variants: [{ externalId: sku ?? externalId.slice(0, 300), sku, name: "Standard", retailCents: price ? parseMoney(price) : null, tradeCents: null, available: !/out\s*of\s*stock|oos|discontinued/i.test(tags.get("product:availability") ?? "") }],
    },
  ];
}
