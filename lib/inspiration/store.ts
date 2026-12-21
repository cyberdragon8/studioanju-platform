import "server-only";
import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { projectPrefix } from "@/lib/storage";
import { MAX_IMAGE_BYTES, sniffImage } from "./image-type";
import { safeError } from "@/lib/log/safe-error";

export class NotAnImageError extends Error {}

// Checks the bytes really are an image, then saves them to the private store under the project's folder.
export async function storeImage(studioId: string, projectId: string, bytes: Buffer) {
  const type = sniffImage(bytes);
  if (!type) throw new NotAnImageError("That file is not a JPG, PNG, WebP or GIF image.");
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new NotAnImageError("That image is larger than 15 MB.");
  const pathname = `${projectPrefix(studioId, projectId)}inspiration/${randomUUID()}.${type.extension}`;
  await put(pathname, bytes, { access: "private", contentType: type.contentType, addRandomSuffix: false });
  return { blobPathname: pathname, contentType: type.contentType, sizeBytes: bytes.byteLength };
}

export async function removeStoredFile(pathname: string) {
  await del(pathname).catch((error) => console.error("Could not delete stored file", pathname, safeError(error)));
}
