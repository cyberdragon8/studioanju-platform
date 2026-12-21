"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { sniffImage } from "@/lib/inspiration/image-type";
import { isImageVector, isVector, readPhoto, similarToVector } from "@/lib/sourcing/find-similar";
import { similarFilterSchema, toSimilarFilter, toSimilarView, type SimilarView } from "@/lib/sourcing/similar-view";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });

// The browser shrinks a photo before sending it, so this is generous.
const MAX_PHOTO_BYTES = 900 * 1024;

const sourceSchema = z.object({
  name: z.string().max(200),
  productType: z.string().max(60).nullable(),
  colour: z.string().max(400).nullable(),
  materials: z.string().max(400).nullable(),
  styleTags: z.array(z.string().max(60)).max(12).nullable(),
  lookDescription: z.string().max(1500).nullable(),
});
export type PhotoSource = z.infer<typeof sourceSchema>;

export type PhotoSearch = { ok: true; vector: number[]; imageVector: number[] | null; source: PhotoSource; summary: string; results: SimilarView[] };

/**
 * Finds products that look like an uploaded or pasted photo. The photo is looked at once and is not stored.
 * The vectors are handed back to the browser, so changing a filter searches again without looking at the photo again.
 */
export async function findSimilarToPhoto(formData: FormData): Promise<PhotoSearch | { ok: false; formError: string }> {
  const ctx = await requirePermission("suppliers.manage");
  const file = formData.get("photo");
  if (!(file instanceof Blob) || !file.size) return fail("Choose a photo first.");
  if (file.size > MAX_PHOTO_BYTES) return fail("That photo is too large to send. Try a smaller one.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type || type.contentType === "image/gif") return fail("That file is not a JPG, PNG or WebP image.");
  const filter = similarFilterSchema.safeParse(JSON.parse(String(formData.get("filter") ?? "{}")));
  try {
    const read = await readPhoto(bytes, type.contentType);
    const results = await similarToVector(ctx.studio.id, read.vector, read.source, filter.success ? toSimilarFilter(filter.data) : {}, 24, read.imageVector);
    return { ok: true, vector: read.vector, imageVector: read.imageVector, source: read.source, summary: read.summary, results: results.map(toSimilarView) };
  } catch (error) {
    console.error("Photo search failed", safeError(error));
    return fail("The photo could not be read just now. Try again in a moment.");
  }
}

/** Searches again for a photo that has already been read, with different filters. */
export async function refinePhotoSearch(input: { vector: unknown; imageVector?: unknown; source: unknown; filter: unknown }) {
  const ctx = await requirePermission("suppliers.manage");
  const source = sourceSchema.safeParse(input.source);
  const filter = similarFilterSchema.safeParse(input.filter);
  if (!isVector(input.vector) || !source.success || !filter.success) return fail("Choose the photo again.");
  const results = await similarToVector(ctx.studio.id, input.vector, source.data, toSimilarFilter(filter.data), 24, isImageVector(input.imageVector) ? input.imageVector : null);
  return { ok: true as const, results: results.map(toSimilarView) };
}
