import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { classifyListingPhoto } from "@/lib/ai/listing-photo";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { inspirationItems, projectPhotos, propertyListings, type ListingImportSummary, type StagedListingItem } from "@/lib/db/schema";
import { NotAnImageError, removeStoredFile, storeImage } from "@/lib/inspiration/store";
import { jobs } from "@/lib/jobs/start";
import { startPlanFromFile } from "@/lib/plans/start";
import { listRooms } from "@/lib/projects/queries";
import { readPrivateFile } from "@/lib/storage";
import { roomKindNames, roomKindOf, type ProjectRoom } from "./rooms";
import { applySuggestion, planImport, type ListingChoice } from "./tags";
import { safeError } from "@/lib/log/safe-error";

// Imports a staged listing: photos become site photos, floor plans go to Floor Plans and are read, and photos
// marked Use as Inspiration are also copied to Inspiration. Files not chosen are deleted. Used by Import on Site
// Photos (the designer's choice) and by the one click import (every file, sorted by room where possible).

type Who = { studioId: string; userId: string };
type Listing = typeof propertyListings.$inferSelect;

export const projectRooms = async (studioId: string, projectId: string): Promise<ProjectRoom[]> => (await listRooms(studioId, projectId)).map((r) => ({ id: r.id, name: r.name, type: r.type }));

/** Returns the summary, or null when the listing was already imported (a second click, or two at once). */
export async function importStagedListing(who: Who, listing: Listing, choices: ListingChoice[]): Promise<ListingImportSummary | null> {
  const { studioId, userId } = who;
  const projectId = listing.projectId;
  // Claimed first, so a second click cannot import the same files twice.
  const [claimed] = await db
    .update(propertyListings)
    .set({ status: "imported", importedAt: new Date() })
    .where(and(eq(propertyListings.id, listing.id), eq(propertyListings.studioId, studioId), eq(propertyListings.status, "staged")))
    .returning({ id: propertyListings.id });
  if (!claimed) return null;

  const rooms = await projectRooms(studioId, projectId);
  const plan = planImport(listing.items, choices, new Set(rooms.map((r) => r.id)));
  const summary: ListingImportSummary = { photos: 0, floorPlans: 0, inspiration: 0, planIds: [] };
  const photoIds: string[] = [];
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? null;

  const [{ start }] = await db.select({ start: sql<number>`coalesce(max(${projectPhotos.sortOrder}), 0)::int` }).from(projectPhotos).where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, projectId)));
  for (const [i, photo] of plan.photos.entries()) {
    const [row] = await db
      .insert(projectPhotos)
      .values({ studioId, projectId, listingId: listing.id, source: listing.source === "upload" && !listing.url ? "upload" : "listing", tag: photo.tag, roomId: photo.roomId, caption: photo.item.caption, blobPathname: photo.item.pathname, contentType: photo.item.contentType, sizeBytes: photo.item.sizeBytes, sortOrder: start + i + 1, createdBy: userId })
      .returning({ id: projectPhotos.id });
    summary.photos++;
    photoIds.push(row.id);
    if (photo.inspiration && (await copyToInspiration(who, projectId, row.id, photo.item.pathname, photo.roomId, roomName(photo.roomId), listing.url))) summary.inspiration++;
  }
  for (const floor of plan.floorPlans) {
    summary.planIds.push(await startPlanFromFile({ studioId, userId, projectId, name: floor.name, pathname: floor.item.pathname, contentType: floor.item.contentType, sizeBytes: floor.item.sizeBytes, via: "listing" }));
    summary.floorPlans++;
  }
  for (const item of plan.discard) await removeStoredFile(item.pathname);
  if (summary.inspiration) await jobs.analyseImages(studioId, projectId);
  // Each photo is understood in the background, so it can be searched and shopped. Floor plans follow their reading.
  await jobs.understandPictures(studioId, photoIds.map((id) => ({ source: "site_photo" as const, id })));

  await db.update(propertyListings).set({ items: [], summary }).where(eq(propertyListings.id, listing.id));
  await audit({ studioId, userId, action: "listing.imported", targetType: "property_listing", targetId: listing.id, meta: { projectId, photos: summary.photos, floorPlans: summary.floorPlans, inspiration: summary.inspiration } });
  return summary;
}

/** Every file in the listing, as it was tagged when it arrived. Used by the one click import. */
export const keepEverything = (items: StagedListingItem[]): ListingChoice[] => items.map((i) => ({ key: i.key, tag: i.tag, roomId: i.roomId, inspiration: false }));

/**
 * Looks at each photo that has no room yet and suggests its tag and room, as Check Each Photo does, so the one
 * click import sorts photos by room where it can. Gives up on what is left after `budgetMs`, so the import never
 * waits too long. Floor plans and PDFs are left as they are.
 */
export async function suggestRooms(items: StagedListingItem[], rooms: ProjectRoom[], budgetMs = 25_000): Promise<StagedListingItem[]> {
  const out = [...items];
  const stopAt = Date.now() + budgetMs;
  const queue = out.map((item, i) => ({ item, i })).filter(({ item }) => !item.suggested && item.tag !== "floor_plan" && item.contentType.startsWith("image/"));
  const worker = async () => {
    for (let next = queue.shift(); next && Date.now() < stopAt; next = queue.shift()) {
      try {
        const seen = await classifyListingPhoto(await readPrivateFile(next.item.pathname), next.item.contentType, rooms.map((r) => r.name));
        const kind = seen.roomLabel ? roomKindOf(seen.roomLabel) : null;
        out[next.i] = applySuggestion(next.item, { tag: seen.tag, roomLabel: seen.roomLabel && rooms.some((r) => r.name === seen.roomLabel) ? seen.roomLabel : kind ? roomKindNames[kind] : seen.roomLabel }, rooms);
      } catch (error) {
        console.error("Could not look at listing photo", safeError(error));
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

/** Sorts every file by room where possible, then imports them all. Null when the listing was already imported. */
export async function importEverything(who: Who, listing: Listing): Promise<ListingImportSummary | null> {
  const rooms = await projectRooms(who.studioId, listing.projectId);
  const items = await suggestRooms(listing.items, rooms);
  return importStagedListing(who, { ...listing, items }, keepEverything(items));
}

// A copy, so removing it from Inspiration never removes the site photo.
export async function copyToInspiration(who: Who, projectId: string, photoId: string, pathname: string, roomId: string | null, roomName: string | null, url: string | null) {
  try {
    const stored = await storeImage(who.studioId, projectId, await readPrivateFile(pathname));
    const [row] = await db
      .insert(inspirationItems)
      .values({ studioId: who.studioId, projectId, roomId, source: url ? "link" : "upload", sourceUrl: url, title: roomName ? `${roomName}, Listing Photo` : "Listing Photo", createdBy: who.userId, ...stored })
      .returning({ id: inspirationItems.id });
    await db.update(projectPhotos).set({ inspirationItemId: row.id }).where(and(eq(projectPhotos.studioId, who.studioId), eq(projectPhotos.id, photoId)));
    return true;
  } catch (error) {
    if (!(error instanceof NotAnImageError)) console.error("Could not copy site photo to Inspiration", safeError(error));
    return false;
  }
}
