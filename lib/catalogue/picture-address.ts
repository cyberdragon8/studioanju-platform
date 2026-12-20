// Where a product's picture is shown from. Only ever our own stored copy, served by the platform, so a supplier's
// site never sees a request from someone looking at the catalogue, a schedule or a presentation. A product whose
// picture has not been copied yet has no address: the screen shows a plain placeholder, and the ingest pipeline
// copies the picture (see queuePictureCopies in picture-queue.ts). Safe to use in the browser.

/** The team's address for a product's stored picture, or null when there is no stored copy yet. */
export const productImageSrc = (p: { id: string; imageBlobPathname: string | null }): string | null => (p.imageBlobPathname ? `/api/products/${p.id}/image` : null);

/** The same, for a client looking at a presentation. Served through the presentation's own link. */
export const presentationProductImageSrc = (presentationId: string, p: { id: string; imageBlobPathname: string | null }): string | null =>
  p.imageBlobPathname ? `/api/present/${presentationId}/image?product=${p.id}` : null;

/** True when an address is our own (a path on the platform, a data or blob address), never another site's. */
export const isOwnImageSrc = (src: string | null | undefined): boolean => !src || (src.startsWith("/") && !src.startsWith("//")) || src.startsWith("data:") || src.startsWith("blob:");

/**
 * A picture on another site, shown for review before anything is saved (Add From a Link, Refresh From the
 * Supplier Page, inspiration from a page, a finish's picture link). The platform fetches it, so the person's
 * browser never asks that site for it. Our own addresses pass straight through.
 */
export const previewImageSrc = (url: string | null | undefined): string | null => {
  if (!url) return null;
  if (isOwnImageSrc(url)) return url;
  return /^https?:\/\//i.test(url) ? `/api/image-preview?url=${encodeURIComponent(url)}` : null;
};
