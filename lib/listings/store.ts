import "server-only";
import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { projectPhotos, propertyListings, type StagedListingItem } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { projectPrefix } from "@/lib/storage";
import { initialTag, MAX_LISTING_FILE_BYTES, roomFromCaption } from "./tags";
import type { ProjectRoom } from "./rooms";

// Listing files live in the project's private folder under listing/. Kept photos stay where they are and become
// site photos. Kept floor plans stay too and are read by Floor Plans. Files not kept are deleted on import.

export const listingPrefix = (studioId: string, projectId: string) => `${projectPrefix(studioId, projectId)}listing/`;

export const isPdf = (bytes: Uint8Array) => bytes.length > 5 && Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";

/** What a listing file really is from its first bytes: a JPG, PNG or WebP picture, or a PDF. Null for anything else. */
export function listingFileType(bytes: Uint8Array): { contentType: string; extension: string } | null {
  if (isPdf(bytes)) return { contentType: "application/pdf", extension: "pdf" };
  const image = sniffImage(bytes);
  return image && image.contentType !== "image/gif" ? image : null;
}

export class NotAListingFileError extends Error {}

/** Checks the bytes, then saves them under the project's listing folder. */
export async function storeListingFile(studioId: string, projectId: string, bytes: Buffer) {
  const type = listingFileType(bytes);
  if (!type) throw new NotAListingFileError("That file is not a JPG, PNG, WebP or PDF.");
  if (bytes.byteLength > MAX_LISTING_FILE_BYTES) throw new NotAListingFileError("That file is larger than 25 MB.");
  const pathname = `${listingPrefix(studioId, projectId)}${randomUUID()}.${type.extension}`;
  await put(pathname, bytes, { access: "private", contentType: type.contentType, addRandomSuffix: false });
  return { pathname, contentType: type.contentType, sizeBytes: bytes.byteLength };
}

/** A staged item for a stored file, with its starting tag and, from a caption alone, its room. */
export function stagedItem(file: { pathname: string; contentType: string; sizeBytes: number }, extra: { name?: string | null; caption?: string | null; floorPlan?: boolean }, rooms: ProjectRoom[]): StagedListingItem {
  const caption = extra.caption?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const item: StagedListingItem = { key: randomUUID(), ...file, tag: initialTag({ contentType: file.contentType, name: extra.name, caption, floorPlan: extra.floorPlan }), suggested: file.contentType === "application/pdf", roomId: null, roomLabel: null, caption };
  return roomFromCaption(item, rooms);
}

export type ListingFacts = { url?: string | null; externalId?: string | null; address?: string | null; bedrooms?: number | null; bathrooms?: number | null; carSpaces?: number | null; landSizeM2?: number | null };

const whole = (n: number | null | undefined, max: number) => (typeof n === "number" && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : null);

export async function createListing(input: { studioId: string; projectId: string; userId: string; source: "upload" | "clipper" | "domain_api"; facts: ListingFacts; items: StagedListingItem[] }) {
  const f = input.facts;
  const [row] = await db
    .insert(propertyListings)
    .values({
      studioId: input.studioId,
      projectId: input.projectId,
      source: input.source,
      url: f.url?.slice(0, 1000) || null,
      externalId: f.externalId?.slice(0, 100) || null,
      address: f.address?.replace(/\s+/g, " ").trim().slice(0, 300) || null,
      bedrooms: whole(f.bedrooms, 50),
      bathrooms: whole(f.bathrooms, 50),
      carSpaces: whole(f.carSpaces, 50),
      landSizeM2: whole(f.landSizeM2, 10_000_000),
      items: input.items,
      createdBy: input.userId,
    })
    .returning({ id: propertyListings.id });
  return row.id;
}

export async function getListing(studioId: string, listingId: string) {
  const [row] = await db.select().from(propertyListings).where(and(eq(propertyListings.studioId, studioId), eq(propertyListings.id, listingId))).limit(1);
  return row ?? null;
}

export function listListings(studioId: string, projectId: string) {
  return db.select().from(propertyListings).where(and(eq(propertyListings.studioId, studioId), eq(propertyListings.projectId, projectId))).orderBy(desc(propertyListings.createdAt));
}

export function listSitePhotos(studioId: string, projectId: string) {
  return db.select().from(projectPhotos).where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, projectId))).orderBy(asc(projectPhotos.sortOrder), asc(projectPhotos.createdAt));
}

export async function getSitePhoto(studioId: string, photoId: string) {
  const [row] = await db.select().from(projectPhotos).where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.id, photoId))).limit(1);
  return row ?? null;
}
