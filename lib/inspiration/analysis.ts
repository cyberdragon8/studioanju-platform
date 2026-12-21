import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { analyseImage, analysisText } from "@/lib/ai/analyse-image";
import { embedText } from "@/lib/ai/embed";
import { ensureInspirationVectors } from "@/lib/catalogue/inspiration-match";
import { db } from "@/lib/db";
import { inspirationItems } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { safeError } from "@/lib/log/safe-error";

export async function analyseItem(studioId: string, itemId: string) {
  const where = and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.id, itemId));
  try {
    const [item] = await db.select().from(inspirationItems).where(where).limit(1);
    if (!item) return;
    const image = await readPrivateFile(item.blobPathname);
    const analysis = await analyseImage(image, item.contentType, item.source === "photo" ? "photo" : "inspiration");
    const embedding = await embedText(analysisText(analysis));
    await db.update(inspirationItems).set({ analysis, embedding, status: "analysed" }).where(where);
    // Its picture vector, so it can be matched to products picture to picture. Never fails the analysis.
    await ensureInspirationVectors(studioId, [itemId]);
  } catch (error) {
    console.error("Image analysis failed", itemId, safeError(error));
    await db.update(inspirationItems).set({ status: "failed" }).where(where);
  }
}

export async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await worker(next);
    }),
  );
}

export async function listPendingItems(studioId: string, projectId: string, max: number): Promise<string[]> {
  const rows = await db
    .select({ id: inspirationItems.id })
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), eq(inspirationItems.status, "pending")))
    .orderBy(asc(inspirationItems.createdAt))
    .limit(max);
  return rows.map((r) => r.id);
}

// Works through images that have not been looked at yet, a few at a time.
export async function analysePending(studioId: string, projectId: string, max = 30) {
  const pending = await db
    .select({ id: inspirationItems.id })
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), eq(inspirationItems.status, "pending")))
    .orderBy(asc(inspirationItems.createdAt))
    .limit(max);
  await mapLimit(pending, 4, (item) => analyseItem(studioId, item.id));
}
