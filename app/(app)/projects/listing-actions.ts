"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { classifyListingPhoto } from "@/lib/ai/listing-photo";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { inspirationItems, projectPhotos, propertyListings, renders, type ListingImportSummary, type StagedListingItem } from "@/lib/db/schema";
import { NotAnImageError, removeStoredFile, storeImage } from "@/lib/inspiration/store";
import { jobs } from "@/lib/jobs/start";
import { listingsReady } from "@/lib/listings/ready";
import { roomKindNames, roomKindOf } from "@/lib/listings/rooms";
import { parseAuAddress } from "@/lib/listings/address";
import { DomainApiError, downloadListingFile, domainApiEnabled, fetchDomainListing, searchDomainByAddress } from "@/lib/listings/domain-api";
import { domainSearchable } from "@/lib/listings/domain-search";
import { createListing, getListing, getSitePhoto, listingFileType, listingPrefix, NotAListingFileError, stagedItem, storeListingFile } from "@/lib/listings/store";
import { applySuggestion, domainListingId, listingFacts, MAX_LISTING_FILE_BYTES, MAX_LISTING_FILES, planImport } from "@/lib/listings/tags";
import { startPlanFromFile } from "@/lib/plans/start";
import { getProject, listRooms } from "@/lib/projects/queries";
import { readPrivateFile } from "@/lib/storage";

const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or listing no longer exists.");
const notReady = fail("Site Photos is not switched on yet.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, projectId: string, targetId: string, meta: Record<string, unknown> = {}) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "property_listing", targetId, meta: { projectId, ...meta } });

async function scope(projectId: string) {
  if (!(await listingsReady())) return null;
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function listingScope(projectId: string, listingId: string) {
  const s = await scope(projectId);
  const listing = s && uuid.safeParse(listingId).success ? await getListing(s.ctx.studio.id, listingId) : null;
  return s && listing && listing.projectId === projectId ? { ...s, listing } : null;
}

const roomsOf = async (ctx: StudioContext, projectId: string) => (await listRooms(ctx.studio.id, projectId)).map((r) => ({ id: r.id, name: r.name, type: r.type }));

const uploadSchema = z.object({
  files: z.array(z.object({ pathname: z.string().min(1).max(600), name: z.string().max(300).default("") })).min(1, "Choose the photos or floor plan to upload").max(MAX_LISTING_FILES, `Upload up to ${MAX_LISTING_FILES} files at a time`),
  address: z.string().trim().max(300).default(""),
});

// Stages files the designer uploaded (photos and floor plans the agent or client sent) for the listing picker.
// Each file's real contents decide whether it is kept. A file that is not a picture or a PDF is deleted.
export async function stageListingUpload(projectId: string, input: unknown) {
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose the photos or floor plan to upload");
  const s = await scope(projectId);
  if (!s) return (await listingsReady()) ? missing : notReady;
  const prefix = listingPrefix(s.ctx.studio.id, projectId);
  const rooms = await roomsOf(s.ctx, projectId);
  const items: StagedListingItem[] = [];
  let skipped = 0;
  for (const file of parsed.data.files) {
    if (!file.pathname.startsWith(prefix) || file.pathname.includes("..")) {
      skipped++;
      continue;
    }
    const bytes = await readPrivateFile(file.pathname).catch(() => null);
    const type = bytes ? listingFileType(bytes) : null;
    if (!bytes || !type || bytes.byteLength > MAX_LISTING_FILE_BYTES) {
      await removeStoredFile(file.pathname);
      skipped++;
      continue;
    }
    items.push(stagedItem({ pathname: file.pathname, contentType: type.contentType, sizeBytes: bytes.byteLength }, { name: file.name }, rooms));
  }
  if (!items.length) return fail("None of those files could be used. Upload JPG, PNG or WebP photos, or a PDF floor plan.");
  const listingId = await createListing({ studioId: s.ctx.studio.id, projectId, userId: s.ctx.user.id, source: "upload", facts: { address: parsed.data.address }, items });
  await log(s.ctx, "listing.staged", projectId, listingId, { source: "upload", files: items.length });
  return { ok: true as const, listing: { id: listingId, address: parsed.data.address || null, facts: "", items }, skipped };
}

const linkSchema = z.object({ url: z.string().trim().min(1, "Paste the listing link").max(1000) });

// Fetches a domain.com.au listing through Domain's official listings API and stages its photos and floor plans.
// Only when the studio has set DOMAIN_API_KEY. realestate.com.au has no such API, so its links are never fetched.
export async function stageDomainListing(projectId: string, input: unknown) {
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: { url: [parsed.error.issues[0]?.message ?? "Paste the listing link"] } };
  const s = await scope(projectId);
  if (!s) return (await listingsReady()) ? missing : notReady;
  if (!domainApiEnabled()) return fail("Domain links are not set up for this studio. Use the Web Clipper while you view the listing, or upload the photos.");
  const id = domainListingId(parsed.data.url);
  if (!id) return { ok: false as const, fieldErrors: { url: ["Paste the link of one listing on domain.com.au"] } };

  return stageDomainById(s, id, parsed.data.url);
}

type Scope = NonNullable<Awaited<ReturnType<typeof scope>>>;

// Fetches one Domain listing by its id and stages its photos and floor plans for the listing picker.
async function stageDomainById(s: Scope, id: string, url: string) {
  const projectId = s.project.id;
  let found;
  try {
    found = await fetchDomainListing(id);
  } catch (error) {
    return fail(error instanceof DomainApiError ? error.message : "Domain could not send that listing just now. Try again shortly, or upload the photos.");
  }
  if (!found.files.length) return fail("That listing has no photos or floor plans to bring in.");

  const rooms = await roomsOf(s.ctx, projectId);
  const items: (StagedListingItem | null)[] = new Array(found.files.length).fill(null);
  const queue = found.files.map((file, i) => ({ file, i }));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        const stored = await storeListingFile(s.ctx.studio.id, projectId, await downloadListingFile(next.file.url));
        items[next.i] = stagedItem(stored, { caption: next.file.caption, floorPlan: next.file.floorPlan }, rooms);
      } catch (error) {
        if (!(error instanceof NotAListingFileError)) console.error("Could not download a Domain listing file", error);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const kept = items.filter((i): i is StagedListingItem => i !== null);
  if (!kept.length) return fail("None of that listing's photos could be downloaded. Try again shortly, or upload the photos.");
  const listingId = await createListing({ studioId: s.ctx.studio.id, projectId, userId: s.ctx.user.id, source: "domain_api", facts: { ...found, url }, items: kept });
  await log(s.ctx, "listing.staged", projectId, listingId, { source: "domain_api", files: kept.length });
  return { ok: true as const, listing: { id: listingId, address: found.address, facts: listingFacts(found), items: kept }, skipped: found.files.length - kept.length };
}

// Looks for this project's home on Domain by its site address, through Domain's official search API. Shows the
// designer the best match to confirm. Only when the studio has set DOMAIN_API_KEY.
export async function findDomainListing(projectId: string) {
  const s = await scope(projectId);
  if (!s) return (await listingsReady()) ? missing : notReady;
  if (!domainApiEnabled()) return fail("Domain search is not set up for this studio.");
  const address = parseAuAddress(s.project.siteAddress);
  if (!domainSearchable(address)) return fail("Add the full site address first, with the street number, suburb and state.");
  try {
    return { ok: true as const, match: await searchDomainByAddress(address) };
  } catch (error) {
    return fail(error instanceof DomainApiError ? error.message : "Domain could not search just now. Try again shortly, or upload the photos.");
  }
}

const matchSchema = z.object({ id: z.string().regex(/^\d{5,12}$/, "That Domain listing could not be found.") });

// Imports the match the designer confirmed, through the same path as a pasted Domain link.
export async function stageDomainMatch(projectId: string, input: unknown) {
  const parsed = matchSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "That Domain listing could not be found.");
  const s = await scope(projectId);
  if (!s) return (await listingsReady()) ? missing : notReady;
  if (!domainApiEnabled()) return fail("Domain search is not set up for this studio.");
  return stageDomainById(s, parsed.data.id, `https://www.domain.com.au/${parsed.data.id}`);
}

// Looks at one staged photo and suggests its tag and room. Each photo is looked at once. The designer confirms.
export async function suggestListingItem(projectId: string, listingId: string, key: string) {
  const s = await listingScope(projectId, listingId);
  if (!s || s.listing.status !== "staged") return missing;
  const index = s.listing.items.findIndex((i) => i.key === key);
  const item = s.listing.items[index];
  if (!item) return missing;
  if (item.suggested || item.contentType === "application/pdf") return { ok: true as const, item };
  const rooms = await roomsOf(s.ctx, projectId);
  let next: StagedListingItem;
  try {
    const seen = await classifyListingPhoto(await readPrivateFile(item.pathname), item.contentType, rooms.map((r) => r.name));
    // A plain room type is shown with a capital, such as "Main Bedroom".
    const kind = seen.roomLabel ? roomKindOf(seen.roomLabel) : null;
    next = applySuggestion(item, { tag: seen.tag, roomLabel: seen.roomLabel && rooms.some((r) => r.name === seen.roomLabel) ? seen.roomLabel : kind ? roomKindNames[kind] : seen.roomLabel }, rooms);
  } catch (error) {
    console.error("Could not look at listing photo", error);
    // The designer can still tag it by hand. It is not looked at again.
    next = { ...item, suggested: true };
  }
  // One element at a time, so photos looked at side by side never overwrite each other.
  await db
    .update(propertyListings)
    .set({ items: sql`jsonb_set(${propertyListings.items}, ${`{${index}}`}::text[], ${JSON.stringify(next)}::jsonb)` })
    .where(and(eq(propertyListings.studioId, s.ctx.studio.id), eq(propertyListings.id, listingId), eq(propertyListings.status, "staged"), sql`${propertyListings.items} -> ${index}::int ->> 'key' = ${key}`));
  return { ok: true as const, item: next };
}

const importSchema = z.object({
  choices: z
    .array(z.object({ key: z.string().min(1).max(60), tag: z.enum(["exterior", "interior", "floor_plan"]), roomId: z.uuid().nullable().catch(null), inspiration: z.boolean().default(false) }))
    .min(1, "Choose at least one photo or floor plan to import")
    .max(MAX_LISTING_FILES),
});

// Imports the designer's choice: photos become site photos, floor plans go to Floor Plans and are read, and photos
// marked Use as Inspiration are also copied to Inspiration. Files not chosen are deleted.
export async function importListing(projectId: string, listingId: string, input: unknown) {
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose at least one photo or floor plan to import");
  const s = await listingScope(projectId, listingId);
  if (!s) return missing;
  if (s.listing.status !== "staged") return fail("This listing has already been imported.");
  // Claimed first, so a second click cannot import the same files twice.
  const [claimed] = await db
    .update(propertyListings)
    .set({ status: "imported", importedAt: new Date() })
    .where(and(eq(propertyListings.id, listingId), eq(propertyListings.studioId, s.ctx.studio.id), eq(propertyListings.status, "staged")))
    .returning({ id: propertyListings.id });
  if (!claimed) return fail("This listing has already been imported.");

  const rooms = await roomsOf(s.ctx, projectId);
  const plan = planImport(s.listing.items, parsed.data.choices, new Set(rooms.map((r) => r.id)));
  const summary: ListingImportSummary = { photos: 0, floorPlans: 0, inspiration: 0, planIds: [] };
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? null;

  const [{ start }] = await db.select({ start: sql<number>`coalesce(max(${projectPhotos.sortOrder}), 0)::int` }).from(projectPhotos).where(and(eq(projectPhotos.studioId, s.ctx.studio.id), eq(projectPhotos.projectId, projectId)));
  for (const [i, photo] of plan.photos.entries()) {
    const [row] = await db
      .insert(projectPhotos)
      .values({ studioId: s.ctx.studio.id, projectId, listingId, source: s.listing.source === "upload" && !s.listing.url ? "upload" : "listing", tag: photo.tag, roomId: photo.roomId, caption: photo.item.caption, blobPathname: photo.item.pathname, contentType: photo.item.contentType, sizeBytes: photo.item.sizeBytes, sortOrder: start + i + 1, createdBy: s.ctx.user.id })
      .returning({ id: projectPhotos.id });
    summary.photos++;
    if (photo.inspiration && (await copyToInspiration(s.ctx, projectId, row.id, photo.item.pathname, photo.roomId, roomName(photo.roomId), s.listing.url))) summary.inspiration++;
  }
  for (const floor of plan.floorPlans) {
    summary.planIds.push(await startPlanFromFile({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, projectId, name: floor.name, pathname: floor.item.pathname, contentType: floor.item.contentType, sizeBytes: floor.item.sizeBytes, via: "listing" }));
    summary.floorPlans++;
  }
  for (const item of plan.discard) await removeStoredFile(item.pathname);
  if (summary.inspiration) await jobs.analyseImages(s.ctx.studio.id, projectId);

  await db.update(propertyListings).set({ items: [], summary }).where(eq(propertyListings.id, listingId));
  await log(s.ctx, "listing.imported", projectId, listingId, { photos: summary.photos, floorPlans: summary.floorPlans, inspiration: summary.inspiration });
  return { ok: true as const, summary };
}

// Throws away a staged listing and every file waiting in it.
export async function discardListing(projectId: string, listingId: string) {
  const s = await listingScope(projectId, listingId);
  if (!s) return missing;
  if (s.listing.status !== "staged") return fail("This listing has already been imported.");
  const [gone] = await db.delete(propertyListings).where(and(eq(propertyListings.id, listingId), eq(propertyListings.studioId, s.ctx.studio.id), eq(propertyListings.status, "staged"))).returning({ id: propertyListings.id });
  if (gone) for (const item of s.listing.items) await removeStoredFile(item.pathname);
  return { ok: true as const };
}

// A copy, so removing it from Inspiration never removes the site photo.
async function copyToInspiration(ctx: StudioContext, projectId: string, photoId: string, pathname: string, roomId: string | null, roomName: string | null, url: string | null) {
  try {
    const stored = await storeImage(ctx.studio.id, projectId, await readPrivateFile(pathname));
    const [row] = await db
      .insert(inspirationItems)
      .values({ studioId: ctx.studio.id, projectId, roomId, source: url ? "link" : "upload", sourceUrl: url, title: roomName ? `${roomName}, Listing Photo` : "Listing Photo", createdBy: ctx.user.id, ...stored })
      .returning({ id: inspirationItems.id });
    await db.update(projectPhotos).set({ inspirationItemId: row.id }).where(and(eq(projectPhotos.studioId, ctx.studio.id), eq(projectPhotos.id, photoId)));
    return true;
  } catch (error) {
    if (!(error instanceof NotAnImageError)) console.error("Could not copy site photo to Inspiration", error);
    return false;
  }
}

async function photoScope(projectId: string, photoId: string) {
  const s = await scope(projectId);
  const photo = s && uuid.safeParse(photoId).success ? await getSitePhoto(s.ctx.studio.id, photoId) : null;
  return s && photo && photo.projectId === projectId ? { ...s, photo } : null;
}

const photoSchema = z.object({ tag: z.enum(["exterior", "interior"]), roomId: z.uuid().nullable().catch(null) });

export async function updateSitePhoto(projectId: string, photoId: string, input: unknown) {
  const parsed = photoSchema.safeParse(input);
  if (!parsed.success) return fail("Choose Exterior or Interior.");
  const s = await photoScope(projectId, photoId);
  if (!s) return fail("That photo no longer exists.");
  const rooms = await roomsOf(s.ctx, projectId);
  const roomId = parsed.data.tag === "interior" && parsed.data.roomId && rooms.some((r) => r.id === parsed.data.roomId) ? parsed.data.roomId : null;
  await db.update(projectPhotos).set({ tag: parsed.data.tag, roomId }).where(and(eq(projectPhotos.studioId, s.ctx.studio.id), eq(projectPhotos.id, photoId)));
  return { ok: true as const };
}

export async function sitePhotoToInspiration(projectId: string, photoId: string) {
  const s = await photoScope(projectId, photoId);
  if (!s) return fail("That photo no longer exists.");
  if (s.photo.inspirationItemId) return { ok: true as const, already: true };
  const listing = s.photo.listingId ? await getListing(s.ctx.studio.id, s.photo.listingId) : null;
  const rooms = await roomsOf(s.ctx, projectId);
  const done = await copyToInspiration(s.ctx, projectId, photoId, s.photo.blobPathname, s.photo.roomId, rooms.find((r) => r.id === s.photo.roomId)?.name ?? null, listing?.url ?? null);
  if (!done) return fail("That photo could not be added to Inspiration. Try again.");
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "inspiration.photo_uploaded", meta: { projectId, via: "site_photo" } });
  await jobs.analyseImages(s.ctx.studio.id, projectId);
  return { ok: true as const, already: false };
}

export async function deleteSitePhoto(projectId: string, photoId: string) {
  const s = await photoScope(projectId, photoId);
  if (!s) return fail("That photo no longer exists.");
  await db.delete(projectPhotos).where(and(eq(projectPhotos.studioId, s.ctx.studio.id), eq(projectPhotos.id, photoId)));
  // A render that started from this photo keeps it, so before and after can still be compared.
  const usedByRender = (await db.select({ id: renders.id }).from(renders).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.basePathname, s.photo.blobPathname))).limit(1)).length > 0;
  if (!usedByRender) await removeStoredFile(s.photo.blobPathname);
  return { ok: true as const };
}
