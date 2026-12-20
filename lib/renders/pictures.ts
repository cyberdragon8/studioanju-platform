import "server-only";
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
