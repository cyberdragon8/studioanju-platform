import "server-only";
import { and, asc, eq, lt, sql } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { models } from "@/lib/ai/models";
import { understandPictureFile } from "@/lib/ai/understand-picture";
import { db } from "@/lib/db";
import { projectPictures, rooms } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { kindOf, type PictureRef, type PictureSource } from "./refs";
import { loadPictureRef, missingPictureRefs, removeOrphanPictures } from "./sources";
import { pictureTags, pictureText } from "./understanding";
import { safeError } from "@/lib/log/safe-error";

// Understands project pictures: looks at each one, records what is in it, and gives it a vector in the products'
// vector space. Runs straight after a picture arrives (upload, listing import, Web Clipper, render finished, photo
// tour made) and nightly as a safety net for anything missed. Never says AI to a client: nothing here is client facing.

/** A picture is tried this many times, on separate runs, before it is left as failed. */
export const MAX_ATTEMPTS = 3;
/** The nightly sweep looks at no more than this many pictures, and stops early once it has spent its limit. */
export const SWEEP_LIMIT = 300;
export const SWEEP_BUDGET_USD = Number(process.env.PICTURE_SWEEP_BUDGET_USD ?? "5");
/** What one picture is assumed to cost when the gateway does not say, so the limit still holds. */
export const ASSUMED_COST_USD = 0.02;
const PARALLEL = 4;

export type PictureKey = { source: PictureSource; id: string };

async function claim(ref: PictureRef) {
  // A new file (a render made again) starts over: pending, no tries yet.
  const [row] = await db
    .insert(projectPictures)
    .values({ studioId: ref.studioId, projectId: ref.projectId, roomId: ref.roomId, source: ref.source, sourceId: ref.sourceId, pathname: ref.pathname })
    .onConflictDoUpdate({
      target: [projectPictures.source, projectPictures.sourceId],
      set: {
        roomId: ref.roomId,
        projectId: ref.projectId,
        pathname: ref.pathname,
        status: sql`case when ${projectPictures.pathname} = ${ref.pathname} then ${projectPictures.status} else 'pending' end`,
        attempts: sql`case when ${projectPictures.pathname} = ${ref.pathname} then ${projectPictures.attempts} else 0 end`,
        updatedAt: new Date(),
      },
    })
    .returning({ id: projectPictures.id, status: projectPictures.status, attempts: projectPictures.attempts });
  return row;
}

/** Looks at one picture, unless it is already understood from this file. Returns what it cost, 0 when skipped. */
export async function understandRef(ref: PictureRef, opts: { force?: boolean } = {}): Promise<{ done: boolean; costUsd: number }> {
  const row = await claim(ref);
  if (!row || (!opts.force && (row.status === "ready" || row.attempts >= MAX_ATTEMPTS))) return { done: row?.status === "ready", costUsd: 0 };
  try {
    const roomName = ref.roomId ? (await db.select({ name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, ref.studioId), eq(rooms.id, ref.roomId))).limit(1))[0]?.name : null;
    const data = await readPrivateFile(ref.pathname);
    const { understanding, costUsd } = await understandPictureFile({ data, contentType: ref.contentType }, kindOf(ref.source, ref.contentType), [ref.label, roomName ? `Room: ${roomName}` : null].filter(Boolean).join(". ") || null);
    const text = pictureText(understanding, [ref.label, roomName].filter(Boolean).join(", "));
    const embedding = await embedText(text);
    await db
      .update(projectPictures)
      .set({ status: "ready", understanding, tags: pictureTags(understanding), text, embedding, model: models.pictureUnderstanding, costUsd: costUsd == null ? null : costUsd.toFixed(4), error: null, attempts: row.attempts + 1, understoodAt: new Date(), updatedAt: new Date() })
      .where(eq(projectPictures.id, row.id));
    return { done: true, costUsd: costUsd ?? ASSUMED_COST_USD };
  } catch (error) {
    const attempts = row.attempts + 1;
    console.error("Understanding a picture failed", ref.source, ref.sourceId, safeError(error));
    await db
      .update(projectPictures)
      .set({ status: attempts >= MAX_ATTEMPTS ? "failed" : "pending", attempts, error: (error instanceof Error ? error.message : "Failed").slice(0, 500), updatedAt: new Date() })
      .where(eq(projectPictures.id, row.id));
    // A failed call is still paid for in part, so it counts against the limit.
    return { done: false, costUsd: ASSUMED_COST_USD / 2 };
  }
}

async function eachLimited<T>(items: T[], worker: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) await worker(next);
  }));
}

/** Understands the named pictures of one studio, a few at a time. Pictures that are gone or not finished are skipped. */
export async function understandPictures(studioId: string, keys: PictureKey[]): Promise<{ done: number; costUsd: number }> {
  let done = 0;
  let costUsd = 0;
  await eachLimited(keys.slice(0, 120), async (key) => {
    const ref = await loadPictureRef(studioId, key.source, key.id);
    if (!ref) return;
    const result = await understandRef(ref);
    if (result.done) done++;
    costUsd += result.costUsd;
  });
  return { done, costUsd };
}

/** Every picture of a project not yet understood, capped, for after an import that brings many in at once. */
export async function understandProject(studioId: string, projectId: string, limit = 60) {
  const refs = await missingPictureRefs(studioId, limit, projectId);
  return understandPictures(studioId, refs.map((r) => ({ source: r.source, id: r.sourceId })));
}

/** The nightly plan: tidy away pictures that are gone, then list what is missing and what is waiting for another try. */
export async function planSweep(studioId: string | null, limit = SWEEP_LIMIT): Promise<{ removed: number; keys: (PictureKey & { studioId: string })[] }> {
  const removed = studioId ? 0 : await removeOrphanPictures();
  const missing = await missingPictureRefs(studioId, limit);
  const retry = await db
    .select({ source: projectPictures.source, id: projectPictures.sourceId, studioId: projectPictures.studioId })
    .from(projectPictures)
    .where(and(studioId ? eq(projectPictures.studioId, studioId) : undefined, eq(projectPictures.status, "pending"), lt(projectPictures.attempts, MAX_ATTEMPTS)))
    .orderBy(asc(projectPictures.updatedAt))
    .limit(limit);
  const seen = new Set<string>();
  const keys = [...missing.map((r) => ({ source: r.source, id: r.sourceId, studioId: r.studioId })), ...retry].filter((k) => !seen.has(`${k.source}:${k.id}`) && seen.add(`${k.source}:${k.id}`));
  return { removed, keys: keys.slice(0, limit) };
}

/** Splits the sweep's pictures into batches by studio, so each workflow step stays short. */
export function sweepBatches(keys: (PictureKey & { studioId: string })[], size = 8): { studioId: string; keys: PictureKey[] }[] {
  const byStudio = new Map<string, PictureKey[]>();
  for (const k of keys) byStudio.set(k.studioId, [...(byStudio.get(k.studioId) ?? []), { source: k.source, id: k.id }]);
  const batches: { studioId: string; keys: PictureKey[] }[] = [];
  for (const [studioId, list] of byStudio) for (let i = 0; i < list.length; i += size) batches.push({ studioId, keys: list.slice(i, i + size) });
  return batches;
}
