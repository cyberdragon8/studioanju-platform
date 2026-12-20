import "server-only";
import { pictureLink, pictureLinkKey } from "./picture-links";
import { fittedSize, PICTURE_SIZES, type PictureSize } from "./picture-variants";

// What a page needs to show a catalogue picture quickly: a signed link to the right small copy, its size (so the
// page does not jump as it loads) and a blurred preview with the main colour for the moment before it arrives.
// A picture whose small copies are not made yet is shown from its original through the old address, exactly as
// before, so nothing breaks while the backfill catches up.

export type ShownPicture = { src: string; width: number | null; height: number | null; blur: string | null; colour: string | null };

type Variants = {
  thumb: string | null | undefined;
  medium: string | null | undefined;
  width: number | null | undefined;
  height: number | null | undefined;
  blur: string | null | undefined;
  colour: string | null | undefined;
};

/** The picture to show from a stored copy's small versions, or from `original` when they are not there. */
export function shownPicture(v: Variants, size: PictureSize, original: string, key = pictureLinkKey(), nowMs = Date.now()): ShownPicture {
  const link = pictureLink(size === "thumb" ? v.thumb : v.medium, key, nowMs);
  const known = v.width && v.height ? { width: v.width, height: v.height } : null;
  if (!link) return { src: original, width: known?.width ?? null, height: known?.height ?? null, blur: v.blur ?? null, colour: v.colour ?? null };
  const fitted = known ? fittedSize(known.width, known.height, PICTURE_SIZES[size].width) : null;
  return { src: link, width: fitted?.width ?? null, height: fitted?.height ?? null, blur: v.blur ?? null, colour: v.colour ?? null };
}

export type ProductPictureRow = {
  id: string;
  imageUrl: string | null;
  imageBlobPathname: string | null;
  imageThumbPathname?: string | null;
  imageMediumPathname?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  imageBlur?: string | null;
  imageColour?: string | null;
};

/**
 * A product's main picture at one size: the small copy when made, otherwise our stored original through the
 * old address, otherwise the supplier's own address. Null when the product has no picture at all.
 */
export function productPicture(p: ProductPictureRow, size: PictureSize = "thumb", key = pictureLinkKey(), nowMs = Date.now()): ShownPicture | null {
  if (!p.imageBlobPathname) return p.imageUrl ? { src: p.imageUrl, width: null, height: null, blur: null, colour: null } : null;
  const v = { thumb: p.imageThumbPathname, medium: p.imageMediumPathname, width: p.imageWidth, height: p.imageHeight, blur: p.imageBlur, colour: p.imageColour };
  return shownPicture(v, size, `/api/products/${p.id}/image`, key, nowMs);
}

export type GalleryPictureRow = {
  id: string;
  thumbPathname?: string | null;
  mediumPathname?: string | null;
  width?: number | null;
  height?: number | null;
  blur?: string | null;
  colour?: string | null;
};

/** One of a product's extra pictures at one size, with the old address as the fallback. */
export function galleryPicture(productId: string, image: GalleryPictureRow, size: PictureSize = "thumb", key = pictureLinkKey(), nowMs = Date.now()): ShownPicture {
  const v = { thumb: image.thumbPathname, medium: image.mediumPathname, width: image.width, height: image.height, blur: image.blur, colour: image.colour };
  return shownPicture(v, size, `/api/products/${productId}/gallery/${image.id}`, key, nowMs);
}
