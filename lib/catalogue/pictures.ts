import { createHash } from "node:crypto";

// Stored product pictures are named after the supplier's picture address, so one address is downloaded once per
// studio. A product whose picture address we already hold, on any product, reuses that copy instead of downloading
// it again. Pure, so the tests can check the rules.

/** Where the copy of a supplier picture is kept: the same address always maps to the same file. */
export function pictureBlobPath(studioId: string, imageUrl: string, extension: string): string {
  return `studios/${studioId}/products/src-${createHash("sha256").update(imageUrl).digest("hex").slice(0, 32)}.${extension}`;
}

export type HeldPicture = { imageUrl: string; imageBlobPathname: string; imageContentType: string };

export type PicturePlan = {
  /** Products that take a copy we already hold. */
  reuse: { id: string; imageBlobPathname: string; imageContentType: string }[];
  /** Picture addresses to download, once each, with every product waiting on it. */
  fetch: { imageUrl: string; ids: string[] }[];
};

export function planPictureCopies(rows: { id: string; imageUrl: string }[], held: HeldPicture[]): PicturePlan {
  const byUrl = new Map(held.map((h) => [h.imageUrl, h]));
  const reuse: PicturePlan["reuse"] = [];
  const fetch = new Map<string, string[]>();
  for (const row of rows) {
    const copy = byUrl.get(row.imageUrl);
    if (copy) reuse.push({ id: row.id, imageBlobPathname: copy.imageBlobPathname, imageContentType: copy.imageContentType });
    else fetch.set(row.imageUrl, [...(fetch.get(row.imageUrl) ?? []), row.id]);
  }
  return { reuse, fetch: [...fetch].map(([imageUrl, ids]) => ({ imageUrl, ids })) };
}
