import "server-only";
import { pictureLink, pictureLinkKey } from "./picture-links";
import { fittedSize, PICTURE_SIZES, type PictureSize } from "./picture-variants";

export { isOwnImageSrc, presentationProductImageSrc, previewImageSrc, productImageSrc } from "./picture-address";

// What a page needs to show a catalogue picture quickly and sharply: signed links to the right resized copies, a
// srcset so the browser picks the copy that suits the screen's pixel density, its size (so the page does not jump
// as it loads) and a blurred preview with the main colour for the moment before it arrives. A picture whose copies
// are not made yet is shown from its original through the old address, so nothing breaks while the backfill catches
// up. A product picture with no stored copy is never shown from the supplier's site (see picture-address.ts).

export type ShownPicture = { src: string; srcSet: string | null; width: number | null; height: number | null; blur: string | null; colour: string | null };

/**
 * Where a picture is shown. A tile (grid, search, quick view, gallery strip; 250 to 400 CSS pixels) uses the
 * 800 pixel thumbnail. A detail view (the product page) offers the 1600 and 2400 pixel copies, and the browser picks
 * by screen size and pixel density.
 */
export type PictureUse = "tile" | "detail";

type Variants = {
  thumb: string | null | undefined;
  medium: string | null | undefined;
  large: string | null | undefined;
  width: number | null | undefined;
  height: number | null | undefined;
  blur: string | null | undefined;
  colour: string | null | undefined;
};

/** The picture to show from a stored picture's resized copies, or from `original` when they are not there. */
export function shownPicture(v: Variants, use: PictureUse, original: string, key = pictureLinkKey(), nowMs = Date.now()): ShownPicture {
  const known = v.width && v.height ? { width: v.width, height: v.height } : null;
  const preview = { blur: v.blur ?? null, colour: v.colour ?? null };
  const main: PictureSize = use === "tile" ? "thumb" : "medium";
  const link = pictureLink(v[main], key, nowMs);
  if (!link) return { src: original, srcSet: null, width: known?.width ?? null, height: known?.height ?? null, ...preview };
  const fitted = known ? fittedSize(known.width, known.height, PICTURE_SIZES[main].width) : null;
  let srcSet: string | null = null;
  if (use === "detail" && known) {
    // Each copy with its real width. A picture narrower than a size is not enlarged, so copies of the same width are offered once.
    const offers = new Map<number, string>();
    for (const size of ["medium", "large"] as const) {
      const url = pictureLink(v[size], key, nowMs);
      const w = fittedSize(known.width, known.height, PICTURE_SIZES[size].width).width;
      if (url && !offers.has(w)) offers.set(w, url);
    }
    srcSet = offers.size > 1 ? [...offers].map(([w, url]) => `${url} ${w}w`).join(", ") : null;
  }
  return { src: link, srcSet, width: fitted?.width ?? null, height: fitted?.height ?? null, ...preview };
}

export type ProductPictureRow = {
  id: string;
  imageUrl?: string | null;
  imageBlobPathname: string | null;
  imageThumbPathname?: string | null;
  imageMediumPathname?: string | null;
  imageLargePathname?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  imageBlur?: string | null;
  imageColour?: string | null;
};

/**
 * A product's main picture for a tile or a detail view: the resized copies when made, otherwise our stored original through the
 * old address. Never the supplier's own address: null until a copy is stored (the screen shows a placeholder), and
 * null when the product has no picture at all.
 */
export function productPicture(p: ProductPictureRow, use: PictureUse = "tile", key = pictureLinkKey(), nowMs = Date.now()): ShownPicture | null {
  if (!p.imageBlobPathname) return null;
  const v = { thumb: p.imageThumbPathname, medium: p.imageMediumPathname, large: p.imageLargePathname, width: p.imageWidth, height: p.imageHeight, blur: p.imageBlur, colour: p.imageColour };
  return shownPicture(v, use, `/api/products/${p.id}/image`, key, nowMs);
}

export type GalleryPictureRow = {
  id: string;
  thumbPathname?: string | null;
  mediumPathname?: string | null;
  largePathname?: string | null;
  width?: number | null;
  height?: number | null;
  blur?: string | null;
  colour?: string | null;
};

/** One of a product's extra pictures for a tile or a detail view, with the old address as the fallback. */
export function galleryPicture(productId: string, image: GalleryPictureRow, use: PictureUse = "tile", key = pictureLinkKey(), nowMs = Date.now()): ShownPicture {
  const v = { thumb: image.thumbPathname, medium: image.mediumPathname, large: image.largePathname, width: image.width, height: image.height, blur: image.blur, colour: image.colour };
  return shownPicture(v, use, `/api/products/${productId}/gallery/${image.id}`, key, nowMs);
}
