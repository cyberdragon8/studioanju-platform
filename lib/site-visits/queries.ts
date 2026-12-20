import "server-only";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { siteVisitItems, siteVisits } from "@/lib/db/schema";

// Every query here takes the studio id first and filters on it.

export async function getVisit(studioId: string, projectId: string, visitId: string) {
  const rows = await db
    .select()
    .from(siteVisits)
    .where(and(eq(siteVisits.studioId, studioId), eq(siteVisits.projectId, projectId), eq(siteVisits.id, visitId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getVisitById(studioId: string, visitId: string) {
  const rows = await db
    .select()
    .from(siteVisits)
    .where(and(eq(siteVisits.studioId, studioId), eq(siteVisits.id, visitId)))
    .limit(1);
  return rows[0] ?? null;
}

export function listVisits(studioId: string, projectId: string) {
  return db
    .select({ visit: siteVisits, itemCount: count(siteVisitItems.id) })
    .from(siteVisits)
    .leftJoin(siteVisitItems, eq(siteVisitItems.visitId, siteVisits.id))
    .where(and(eq(siteVisits.studioId, studioId), eq(siteVisits.projectId, projectId)))
    .groupBy(siteVisits.id)
    .orderBy(desc(siteVisits.startedAt));
}

export function listVisitItems(studioId: string, visitId: string) {
  return db
    .select()
    .from(siteVisitItems)
    .where(and(eq(siteVisitItems.studioId, studioId), eq(siteVisitItems.visitId, visitId)))
    .orderBy(asc(siteVisitItems.createdAt));
}

export async function getVisitItem(studioId: string, itemId: string) {
  const rows = await db
    .select({ item: siteVisitItems, projectId: siteVisits.projectId, status: siteVisits.status })
    .from(siteVisitItems)
    .innerJoin(siteVisits, eq(siteVisits.id, siteVisitItems.visitId))
    .where(and(eq(siteVisitItems.studioId, studioId), eq(siteVisitItems.id, itemId)))
    .limit(1);
  return rows[0] ?? null;
}

// Every photo taken on this project's site visits, newest visit first, with the visit it came from.
export function listVisitPhotos(studioId: string, projectId: string) {
  return db
    .select({ id: siteVisitItems.id, roomId: siteVisitItems.roomId, roomName: siteVisitItems.roomName, text: siteVisitItems.text, visitId: siteVisits.id, visitTitle: siteVisits.title, visitStartedAt: siteVisits.startedAt })
    .from(siteVisitItems)
    .innerJoin(siteVisits, eq(siteVisits.id, siteVisitItems.visitId))
    .where(and(eq(siteVisitItems.studioId, studioId), eq(siteVisits.studioId, studioId), eq(siteVisits.projectId, projectId), eq(siteVisitItems.kind, "photo")))
    .orderBy(desc(siteVisits.startedAt), asc(siteVisitItems.createdAt))
    .limit(500);
}
