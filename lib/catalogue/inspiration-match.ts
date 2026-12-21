import "server-only";
import { and, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { embedPictures } from "@/lib/ai/embed-image";
import { models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { inspirationImageVectors, inspirationItems } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { readPrivateFile } from "@/lib/storage";
import { knowledgeReady } from "./knowledge";
import { matchProducts, type MatchInput } from "./match";
import { averageVector, traitsFromAnalysis } from "./match-rank";
import { colourFamily } from "./profile";
import { safeError } from "@/lib/log/safe-error";

// Inspiration to products, picture to picture: each inspiration image gets a picture vector in the same space as
// product pictures (inspiration_image_vectors), made when the image is analysed or on first use, and the matcher
// compares it with every product's own pictures as well as by description.

/** At most this many images are given picture vectors on first use in one call, so a big board never holds a page up. */
const EMBED_ON_DEMAND = 12;

/** Gives picture vectors to the given inspiration items that have none. Returns the vectors by item id. Never throws. */
export async function ensureInspirationVectors(studioId: string, itemIds: string[]): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!itemIds.length || !(await knowledgeReady())) return out;
  try {
    const have = await db
      .select({ id: inspirationImageVectors.inspirationItemId, embedding: inspirationImageVectors.embedding })
      .from(inspirationImageVectors)
      .where(and(eq(inspirationImageVectors.studioId, studioId), inArray(inspirationImageVectors.inspirationItemId, itemIds)));
    for (const h of have) out.set(h.id, h.embedding);
    const missing = itemIds.filter((id) => !out.has(id)).slice(0, EMBED_ON_DEMAND);
    if (!missing.length) return out;
    const items = await db
      .select({ id: inspirationItems.id, projectId: inspirationItems.projectId, blobPathname: inspirationItems.blobPathname })
      .from(inspirationItems)
      .where(and(eq(inspirationItems.studioId, studioId), inArray(inspirationItems.id, missing)));
    const read = (
      await Promise.all(
        items.map(async (item) => {
          try {
            const data = await readPrivateFile(item.blobPathname);
            const type = sniffImage(data);
            return type ? { item, picture: { data, contentType: type.contentType } } : null;
          } catch {
            return null;
          }
        }),
      )
    ).filter((r) => r !== null);
    if (!read.length) return out;
    const { vectors } = await embedPictures(read.map((r) => r.picture));
    await db
      .insert(inspirationImageVectors)
      .values(read.map((r, i) => ({ inspirationItemId: r.item.id, studioId, projectId: r.item.projectId, embedding: vectors[i], model: models.imageEmbedding })))
      .onConflictDoNothing();
    read.forEach((r, i) => out.set(r.item.id, vectors[i]));
  } catch (error) {
    console.error("Inspiration picture vectors failed", safeError(error));
  }
  return out;
}

/**
 * The average picture vector of a room's inspiration (or the whole project's when the room has none), for room
 * schemes. Photos of the room as it is today are left out: they show what is there, not what is wanted.
 */
export async function roomInspirationVector(studioId: string, projectId: string, roomId: string | null): Promise<number[] | null> {
  if (!(await knowledgeReady())) return null;
  const items = await db
    .select({ id: inspirationItems.id })
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), ne(inspirationItems.source, "photo"), roomId ? or(eq(inspirationItems.roomId, roomId), isNull(inspirationItems.roomId)) : undefined))
    .orderBy(desc(inspirationItems.createdAt))
    .limit(24);
  if (!items.length) return null;
  const vectors = await ensureInspirationVectors(studioId, items.map((i) => i.id));
  return averageVector([...vectors.values()]);
}

/** Products that match one inspiration image: by its picture, by its description, and with the same filters as any match. */
export async function matchInspiration(studioId: string, itemId: string, opts: Omit<MatchInput, "imageEmbedding" | "textEmbedding" | "source"> = {}) {
  const [item] = await db
    .select({ id: inspirationItems.id, analysis: inspirationItems.analysis, embedding: inspirationItems.embedding })
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.id, itemId)))
    .limit(1);
  if (!item) return null;
  const picture = (await ensureInspirationVectors(studioId, [item.id])).get(item.id) ?? null;
  const source = item.analysis ? traitsFromAnalysis(item.analysis, [...new Set(item.analysis.palette.map((c) => colourFamily(c.hex, c.name)))]) : null;
  return matchProducts(studioId, { ...opts, imageEmbedding: picture, textEmbedding: item.embedding ?? null, source, keyword: opts.keyword ?? false });
}
