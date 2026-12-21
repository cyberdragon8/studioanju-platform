import { galleryUrls, htmlGalleryImages } from "./gallery";
import { parseJsonLdProducts } from "./jsonld";
import { parseMetaProduct } from "./meta";
import type { ScrapedProduct } from "./types";

// Every picture of the product on one product page, main picture first: the product block's pictures, then the
// page's own gallery, then its preview pictures. Pure, so the tests can check it.

/** The product block that describes the page's own product, preferred over related products on the same page. */
export function ownProduct(structured: ScrapedProduct[], pageUrl: string): ScrapedProduct | undefined {
  const path = new URL(pageUrl).pathname;
  return structured.find((p) => {
    try {
      return p.url != null && new URL(p.url).pathname === path;
    } catch {
      return false;
    }
  }) ?? structured[0];
}

/** Every picture of the page's product. `own` is its product block when the caller has already read it. */
export function productPagePictures(html: string, pageUrl: string, own?: ScrapedProduct | null): string[] {
  const block = own === undefined ? ownProduct(parseJsonLdProducts(html, pageUrl), pageUrl) : (own ?? undefined);
  const preview = parseMetaProduct(html, pageUrl)[0];
  const hero = block?.imageUrl ?? preview?.imageUrl ?? null;
  return galleryUrls([hero, ...(block?.imageUrls ?? []), ...htmlGalleryImages(html, pageUrl), ...(preview?.imageUrls ?? [])], pageUrl);
}
