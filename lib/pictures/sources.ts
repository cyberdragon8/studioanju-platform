import "server-only";
import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { floorPlans, inspirationItems, photoTourRooms, photoTours, projectPhotos, projectPictures, renders, siteVisitItems, siteVisits } from "@/lib/db/schema";
import { PICTURE_SOURCES, type PictureRef, type PictureSource } from "./refs";

// Where each kind of project picture lives, read the same way for all of them: the studio, project, room, the stored
// file and a short label. Every query names the studio.

type Row = Omit<PictureRef, "source">;

// Only pictures not yet understood from their current file, when `missing` is set.
const notUnderstood = (source: PictureSource, id: SQL | unknown, path: SQL | unknown) =>
  sql`not exists (select 1 from ${projectPictures} pp where pp.source = ${source} and pp.source_id = ${id} and pp.pathname = ${path})`;

function query(source: PictureSource, where: { studioId: string | null; projectId?: string | null; id?: string; missing?: boolean }, limit: number): Promise<Row[]> {
  const studio = (col: AnyPgColumn) => (where.studioId ? eq(col, where.studioId) : undefined);
  switch (source) {
    case "site_photo":
      return db
        .select({ sourceId: projectPhotos.id, studioId: projectPhotos.studioId, projectId: projectPhotos.projectId, roomId: projectPhotos.roomId, pathname: projectPhotos.blobPathname, contentType: projectPhotos.contentType, label: sql<string>`coalesce(${projectPhotos.caption}, case when ${projectPhotos.source} = 'listing' then 'Listing photo' else 'Site photo' end)` })
        .from(projectPhotos)
        .where(and(studio(projectPhotos.studioId), where.projectId ? eq(projectPhotos.projectId, where.projectId) : undefined, where.id ? eq(projectPhotos.id, where.id) : undefined, where.missing ? notUnderstood(source, projectPhotos.id, projectPhotos.blobPathname) : undefined))
        .limit(limit);
    case "visit_photo":
      return db
        .select({ sourceId: siteVisitItems.id, studioId: siteVisitItems.studioId, projectId: siteVisits.projectId, roomId: siteVisitItems.roomId, pathname: sql<string>`${siteVisitItems.blobPathname}`, contentType: sql<string>`coalesce(${siteVisitItems.contentType}, 'image/jpeg')`, label: sql<string>`'Site visit photo: ' || ${siteVisits.title}` })
        .from(siteVisitItems)
        .innerJoin(siteVisits, eq(siteVisitItems.visitId, siteVisits.id))
        .where(and(studio(siteVisitItems.studioId), eq(siteVisitItems.kind, "photo"), isNotNull(siteVisitItems.blobPathname), where.projectId ? eq(siteVisits.projectId, where.projectId) : undefined, where.id ? eq(siteVisitItems.id, where.id) : undefined, where.missing ? notUnderstood(source, siteVisitItems.id, siteVisitItems.blobPathname) : undefined))
        .limit(limit);
    case "floor_plan":
      return db
        .select({ sourceId: floorPlans.id, studioId: floorPlans.studioId, projectId: floorPlans.projectId, roomId: sql<string | null>`null::uuid`, pathname: sql<string>`${floorPlans.sourcePathname}`, contentType: sql<string>`coalesce(${floorPlans.sourceContentType}, 'image/jpeg')`, label: sql<string>`'Floor plan: ' || ${floorPlans.name}` })
        .from(floorPlans)
        .where(and(studio(floorPlans.studioId), isNotNull(floorPlans.sourcePathname), where.projectId ? eq(floorPlans.projectId, where.projectId) : undefined, where.id ? eq(floorPlans.id, where.id) : undefined, where.missing ? notUnderstood(source, floorPlans.id, floorPlans.sourcePathname) : undefined))
        .limit(limit);
    case "render":
      return db
        .select({ sourceId: renders.id, studioId: renders.studioId, projectId: renders.projectId, roomId: renders.roomId, pathname: sql<string>`${renders.resultPathname}`, contentType: sql<string>`coalesce(${renders.resultContentType}, 'image/png')`, label: sql<string>`'Render'` })
        .from(renders)
        .where(and(studio(renders.studioId), eq(renders.status, "ready"), isNotNull(renders.resultPathname), where.projectId ? eq(renders.projectId, where.projectId) : undefined, where.id ? eq(renders.id, where.id) : undefined, where.missing ? notUnderstood(source, renders.id, renders.resultPathname) : undefined))
        .limit(limit);
    case "tour_room":
      return db
        .select({ sourceId: photoTourRooms.id, studioId: photoTourRooms.studioId, projectId: photoTours.projectId, roomId: photoTourRooms.roomId, pathname: sql<string>`${photoTourRooms.resultPathname}`, contentType: sql<string>`coalesce(${photoTourRooms.resultContentType}, 'image/jpeg')`, label: sql<string>`'Photo tour picture'` })
        .from(photoTourRooms)
        .innerJoin(photoTours, eq(photoTourRooms.tourId, photoTours.id))
        .where(and(studio(photoTourRooms.studioId), eq(photoTourRooms.status, "ready"), isNotNull(photoTourRooms.resultPathname), where.projectId ? eq(photoTours.projectId, where.projectId) : undefined, where.id ? eq(photoTourRooms.id, where.id) : undefined, where.missing ? notUnderstood(source, photoTourRooms.id, photoTourRooms.resultPathname) : undefined))
        .limit(limit);
    case "inspiration":
      return db
        .select({ sourceId: inspirationItems.id, studioId: inspirationItems.studioId, projectId: inspirationItems.projectId, roomId: inspirationItems.roomId, pathname: inspirationItems.blobPathname, contentType: inspirationItems.contentType, label: sql<string>`coalesce(${inspirationItems.title}, case when ${inspirationItems.source} = 'photo' then 'Room photo' else 'Inspiration' end)` })
        .from(inspirationItems)
        .where(and(studio(inspirationItems.studioId), where.projectId ? eq(inspirationItems.projectId, where.projectId) : undefined, where.id ? eq(inspirationItems.id, where.id) : undefined, where.missing ? notUnderstood(source, inspirationItems.id, inspirationItems.blobPathname) : undefined))
        .limit(limit);
  }
}

/** One picture by where it lives, in this studio. Null when it is gone or not a finished picture. */
export async function loadPictureRef(studioId: string, source: PictureSource, id: string): Promise<PictureRef | null> {
  const [row] = await query(source, { studioId, id }, 1);
  return row ? { source, ...row } : null;
}

/** Pictures not yet understood from their current file, across every kind, for one studio or every studio. */
export async function missingPictureRefs(studioId: string | null, limit: number, projectId: string | null = null): Promise<PictureRef[]> {
  const found: PictureRef[] = [];
  for (const source of PICTURE_SOURCES) {
    if (found.length >= limit) break;
    try {
      const rows = await query(source, { studioId, projectId, missing: true }, limit - found.length);
      found.push(...rows.map((r) => ({ source, ...r })));
    } catch (error) {
      // A table that does not exist yet (a feature not switched on) is skipped, not fatal.
      console.error("Listing pictures failed", source, error instanceof Error ? error.message : error);
    }
  }
  return found;
}

const sourceTable: Record<PictureSource, string> = {
  site_photo: "project_photos",
  visit_photo: "site_visit_items",
  floor_plan: "floor_plans",
  render: "renders",
  tour_room: "photo_tour_rooms",
  inspiration: "inspiration_items",
};

/** Removes what is known about pictures whose own row has been deleted. Returns how many were removed. */
export async function removeOrphanPictures(): Promise<number> {
  let removed = 0;
  for (const source of PICTURE_SOURCES) {
    try {
      const gone = await db
        .delete(projectPictures)
        .where(and(eq(projectPictures.source, source), sql`not exists (select 1 from ${sql.identifier(sourceTable[source])} t where t.id = ${projectPictures.sourceId})`))
        .returning({ id: projectPictures.id });
      removed += gone.length;
    } catch (error) {
      console.error("Removing pictures that are gone failed", source, error instanceof Error ? error.message : error);
    }
  }
  return removed;
}
