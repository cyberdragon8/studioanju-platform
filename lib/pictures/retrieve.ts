import "server-only";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { aiMocked } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { projectPictures, projects, rooms } from "@/lib/db/schema";
import { picturePageHref, pictureImageSrc, type PictureSource } from "./refs";
import { inScope, pictureFilter, type PictureScope } from "./scope";
import type { PictureUnderstanding } from "./understanding";

// Finding project pictures: by words and meaning (the Ask panel, scheme planning) and by likeness to another picture.
// Every query starts from pictureFilter, which always names the studio, and every result passes inScope again.

export type PictureHit = {
  id: string;
  studioId: string;
  projectId: string;
  projectName: string | null;
  roomId: string | null;
  roomName: string | null;
  source: PictureSource;
  sourceId: string;
  text: string | null;
  understanding: PictureUnderstanding | null;
  tags: string[];
  /** 0 to 1, higher is closer. */
  score: number;
  imageSrc: string;
  href: string;
};

const columns = {
  id: projectPictures.id,
  studioId: projectPictures.studioId,
  projectId: projectPictures.projectId,
  projectName: projects.name,
  roomId: projectPictures.roomId,
  roomName: rooms.name,
  source: projectPictures.source,
  sourceId: projectPictures.sourceId,
  text: projectPictures.text,
  understanding: projectPictures.understanding,
  tags: projectPictures.tags,
};

type Row = Omit<PictureHit, "score" | "imageSrc" | "href">;
const finish = (row: Row, score: number): PictureHit => ({ ...row, score: Math.max(0, Math.min(1, score)), imageSrc: pictureImageSrc(row.source, row.sourceId), href: picturePageHref(row.source, row.projectId, row.sourceId) });

async function byVector(scope: PictureScope, vector: number[], limit: number, excludeId: string | null = null): Promise<PictureHit[]> {
  const distance = sql<number>`${projectPictures.embedding} <=> ${JSON.stringify(vector)}::vector`;
  const rows = await db
    .select({ ...columns, distance: distance.mapWith(Number) })
    .from(projectPictures)
    .leftJoin(projects, eq(projectPictures.projectId, projects.id))
    .leftJoin(rooms, eq(projectPictures.roomId, rooms.id))
    .where(and(pictureFilter(scope), isNotNull(projectPictures.embedding), excludeId ? ne(projectPictures.id, excludeId) : undefined))
    .orderBy(distance)
    .limit(limit);
  return inScope(rows, scope).map(({ distance: d, ...row }) => finish(row, 1 - d));
}

async function byWords(scope: PictureScope, query: string, limit: number): Promise<PictureHit[]> {
  const similarity = sql<number>`word_similarity(${query}, ${projectPictures.text})`;
  const rows = await db
    .select({ ...columns, similarity: similarity.mapWith(Number) })
    .from(projectPictures)
    .leftJoin(projects, eq(projectPictures.projectId, projects.id))
    .leftJoin(rooms, eq(projectPictures.roomId, rooms.id))
    .where(and(pictureFilter(scope), sql`${query} <% ${projectPictures.text}`))
    .orderBy(sql`${similarity} desc`)
    .limit(limit);
  return inScope(rows, scope).map(({ similarity: s, ...row }) => finish(row, s));
}

/** Joins the two lists by reciprocal rank, so a picture near the top of both wins. */
export function fuseHits(lists: PictureHit[][], limit: number): PictureHit[] {
  const scores = new Map<string, { hit: PictureHit; score: number }>();
  for (const list of lists) list.forEach((hit, rank) => {
    const entry = scores.get(hit.id) ?? { hit, score: 0 };
    entry.score += 1 / (60 + rank + 1);
    scores.set(hit.id, entry);
  });
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((e) => e.hit);
}

/** Pictures matching some words, by meaning and by the words themselves. */
export async function searchPictures(scope: PictureScope, query: string, limit = 8): Promise<PictureHit[]> {
  const q = query.trim().slice(0, 500);
  if (!q) return [];
  try {
    const vector = aiMocked() ? null : await embedText(q).catch(() => null);
    const [meaning, words] = await Promise.all([vector ? byVector(scope, vector, limit * 3) : Promise.resolve([]), byWords(scope, q, limit * 3).catch(() => [])]);
    return fuseHits([meaning, words], limit);
  } catch (error) {
    console.error("Searching project pictures failed", error instanceof Error ? error.message : error);
    return [];
  }
}

/** Pictures that look most like another picture of the same studio. Empty until that picture is understood. */
export async function similarPictures(scope: PictureScope, source: PictureSource, sourceId: string, limit = 8): Promise<PictureHit[]> {
  const [row] = await db
    .select({ id: projectPictures.id, embedding: projectPictures.embedding })
    .from(projectPictures)
    .where(and(eq(projectPictures.studioId, scope.studioId), eq(projectPictures.source, source), eq(projectPictures.sourceId, sourceId), eq(projectPictures.status, "ready")))
    .limit(1);
  if (!row?.embedding) return [];
  return byVector(scope, row.embedding, limit, row.id);
}

/** What is known about one picture, in this studio. */
export async function getPicture(studioId: string, source: PictureSource, sourceId: string) {
  const [row] = await db
    .select()
    .from(projectPictures)
    .where(and(eq(projectPictures.studioId, studioId), eq(projectPictures.source, source), eq(projectPictures.sourceId, sourceId)))
    .limit(1);
  return row ?? null;
}

/** Keeps a picture's room in step when the designer changes it on the picture itself. */
export async function setPictureRoom(studioId: string, source: PictureSource, sourceId: string, roomId: string | null) {
  await db
    .update(projectPictures)
    .set({ roomId, updatedAt: new Date() })
    .where(and(eq(projectPictures.studioId, studioId), eq(projectPictures.source, source), eq(projectPictures.sourceId, sourceId)))
    .catch((error) => console.error("Updating a picture's room failed", error instanceof Error ? error.message : error));
}

/**
 * Short notes on a room's own pictures for scheme planning: what the room is like now (site and visit photos), its
 * size and openings from the floor plan. Renders are left out, so a past proposal does not steer a new one.
 */
export async function roomPictureNotes(studioId: string, projectId: string, roomId: string, roomName: string): Promise<string[]> {
  try {
    const scope: PictureScope = { studioId, projectId, sources: ["site_photo", "visit_photo", "floor_plan"] };
    const own = await db
      .select(columns)
      .from(projectPictures)
      .leftJoin(projects, eq(projectPictures.projectId, projects.id))
      .leftJoin(rooms, eq(projectPictures.roomId, rooms.id))
      .where(and(pictureFilter({ ...scope, roomId }), ne(projectPictures.source, "floor_plan")))
      .limit(6);
    const plans = await db
      .select(columns)
      .from(projectPictures)
      .leftJoin(projects, eq(projectPictures.projectId, projects.id))
      .leftJoin(rooms, eq(projectPictures.roomId, rooms.id))
      .where(pictureFilter({ ...scope, sources: ["floor_plan"] }))
      .limit(2);
    const notes = inScope(own, scope).flatMap((p) => (p.understanding ? [`Photo of the room as it is now: ${p.understanding.summary} Finishes: ${p.understanding.finishes.join(", ")}. Light: ${p.understanding.lighting}`] : []));
    const name = roomName.toLowerCase();
    for (const p of inScope(plans, scope)) {
      const u = p.understanding;
      if (!u) continue;
      const room = u.planRooms.find((r) => r.name.toLowerCase().includes(name) || name.includes(r.name.toLowerCase()));
      if (room && room.lengthMm && room.widthMm) notes.push(`Floor plan: ${room.name} is about ${room.lengthMm} by ${room.widthMm} mm.`);
      const openings = u.openings.filter((o) => o.toLowerCase().includes(name));
      if (openings.length) notes.push(`Openings: ${openings.join("; ")}.`);
    }
    return notes;
  } catch (error) {
    console.error("Reading a room's pictures failed", error instanceof Error ? error.message : error);
    return [];
  }
}
