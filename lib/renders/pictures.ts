import "server-only";
import sharp from "sharp";
import { sniffImage } from "@/lib/inspiration/image-type";
import { safeFetch } from "@/lib/net/safe-fetch";
import { readPrivateFile } from "@/lib/storage";

/**
 * A product's photo for an AI call: our stored copy when there is one, otherwise fetched from the supplier's site.
 * Null when there is none, it cannot be read, or it is a GIF (which the image models do not take).
 */
export async function productPicture(source: { imageBlobPathname: string | null; imageUrl: string | null }): Promise<{ data: Buffer; contentType: string } | null> {
  try {
    const bytes = source.imageBlobPathname
      ? await readPrivateFile(source.imageBlobPathname)
      : source.imageUrl
        ? (await safeFetch(source.imageUrl, { maxBytes: 6 * 1024 * 1024, accept: "image/*", timeoutMs: 12000 })).body
        : null;
    const type = bytes ? sniffImage(bytes) : null;
    return bytes && type && type.contentType !== "image/gif" ? { data: bytes, contentType: type.contentType } : null;
  } catch {
    return null;
  }
}

/**
 * A product's reference picture for a room render, from the studio's own store only: the large resized copy, then the
 * medium one, then the stored original. Supplier links are never fetched, so a render only ever uses the picture the
 * studio holds. Null when there is no stored picture or it cannot be read.
 */
export async function referencePicture(source: { imageLargePathname?: string | null; imageMediumPathname?: string | null; imageBlobPathname: string | null }): Promise<{ data: Buffer; contentType: string } | null> {
  for (const pathname of [source.imageLargePathname, source.imageMediumPathname, source.imageBlobPathname]) {
    if (!pathname) continue;
    try {
      const bytes = await readPrivateFile(pathname);
      const type = sniffImage(bytes);
      if (type && type.contentType !== "image/gif") return { data: bytes, contentType: type.contentType };
    } catch {
      // Try the next copy.
    }
  }
  return null;
}

// The longest side and size of a picture sent to a model as an input. A 4K render or a phone photo can be 20 MB,
// more than a model takes in one message, and the extra detail does not help it.
const INPUT_LONG_SIDE = 2560;
const INPUT_MAX_BYTES = 4 * 1024 * 1024;

/** A copy small enough to send to a model: unchanged when already small, otherwise a high quality JPEG. */
export async function inputCopy(image: { data: Buffer; contentType: string }): Promise<{ data: Buffer; contentType: string }> {
  try {
    const meta = await sharp(image.data, { failOn: "none" }).metadata();
    const longSide = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (image.data.byteLength <= INPUT_MAX_BYTES && longSide <= INPUT_LONG_SIDE) return image;
    const data = await sharp(image.data, { failOn: "none", autoOrient: true })
      .resize(INPUT_LONG_SIDE, INPUT_LONG_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
      .toBuffer();
    return { data, contentType: "image/jpeg" };
  } catch {
    return image;
  }
}
