"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, eq, inArray, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { siteVisitDraftSchema } from "@/lib/ai/site-visit";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { inspirationItems, projects, rooms, siteVisitItems, siteVisits } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { NotAnImageError, removeStoredFile, storeImage } from "@/lib/inspiration/store";
import { jobs } from "@/lib/jobs/start";
import { setPictureRoom } from "@/lib/pictures/retrieve";
import { getProject, getRoom, listRooms } from "@/lib/projects/queries";
import { sniffAudio } from "@/lib/site-visits/audio";
import { mergeBriefFields, planRoomChanges } from "@/lib/site-visits/draft";
import { parseMetres } from "@/lib/site-visits/measure";
import { getVisitById, getVisitItem } from "@/lib/site-visits/queries";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { MAX_AUDIO_BYTES, registerVisitFileSchema, retagSchema, visitDraftFormSchema, visitMeasurementSchema, visitNoteSchema, type RoomTag } from "@/lib/validation/site-visits";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, projectId: string, meta?: Record<string, unknown>) =>
  audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "project", targetId: projectId, meta });

const gone = fail("That site visit no longer exists.");
const closed = fail("This visit has finished. Start a new visit to capture more.");

// Confirms the visit belongs to the signed-in studio, and optionally that it is still being captured.
async function scopeVisit(visitId: string, needCapturing = false) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(visitId).success) return null;
  const visit = await getVisitById(ctx.studio.id, visitId);
  if (!visit) return null;
  if (needCapturing && visit.status !== "capturing") return { ctx, visit, closed: true as const };
  return { ctx, visit, closed: false as const };
}

// A tag names an existing room by id, or a room typed on site. A typed name that matches an existing room links to it.
async function resolveTag(ctx: StudioContext, projectId: string, tag: RoomTag) {
  if (tag.roomId) {
    const room = await getRoom(ctx.studio.id, projectId, tag.roomId);
    return room ? { roomId: room.id, roomName: room.name } : null;
  }
  if (!tag.roomName) return { roomId: null, roomName: null };
  const match = (await listRooms(ctx.studio.id, projectId)).find((r) => r.name.toLowerCase() === tag.roomName.toLowerCase());
  return match ? { roomId: match.id, roomName: match.name } : { roomId: null, roomName: tag.roomName };
}

const visitTitle = (at: Date) =>
  `Site Visit ${new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "long", year: "numeric" }).format(at)}`;

export async function startVisit(projectId: string) {
  reindexSoon({ type: "site_visit", projectId });
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(projectId).success || !(await getProject(ctx.studio.id, projectId))) return fail("That project no longer exists.");
  const now = new Date();
  const [row] = await db.insert(siteVisits).values({ studioId: ctx.studio.id, projectId, startedBy: ctx.user.id, startedAt: now, title: visitTitle(now) }).returning({ id: siteVisits.id });
  await log(ctx, "site_visit.started", projectId, { visitId: row.id });
  return { ok: true as const, visitId: row.id };
}

export async function addVisitNote(visitId: string, input: unknown) {
  reindexSoon({ type: "site_visit", id: visitId });
  const parsed = visitNoteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scopeVisit(visitId, true);
  if (!s) return gone;
  if (s.closed) return closed;
  const tag = await resolveTag(s.ctx, s.visit.projectId, parsed.data);
  if (!tag) return fail("That room no longer exists. Choose another.");
  const [row] = await db.insert(siteVisitItems).values({ visitId, studioId: s.ctx.studio.id, kind: "note", text: parsed.data.text, ...tag }).returning({ id: siteVisitItems.id });
  return { ok: true as const, id: row.id };
}

export async function addVisitMeasurement(visitId: string, input: unknown) {
  reindexSoon({ type: "site_visit", id: visitId });
  const parsed = visitMeasurementSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scopeVisit(visitId, true);
  if (!s) return gone;
  if (s.closed) return closed;
  const tag = await resolveTag(s.ctx, s.visit.projectId, parsed.data);
  if (!tag) return fail("That room no longer exists. Choose another.");
  const measurement = { label: parsed.data.label, valueMm: parseMetres(parsed.data.metres)! };
  const [row] = await db.insert(siteVisitItems).values({ visitId, studioId: s.ctx.studio.id, kind: "measurement", measurement, ...tag }).returning({ id: siteVisitItems.id });
  return { ok: true as const, id: row.id };
}

// Records a photo or voice note the browser has just uploaded to the private store.
export async function registerVisitFile(input: unknown) {
  const parsed = registerVisitFileSchema.safeParse(input);
  if (!parsed.success) return fail("That upload could not be saved. Try again.");
  const d = parsed.data;
  const s = await scopeVisit(d.visitId, true);
  if (!s) return gone;
  if (s.closed) return closed;
  if (!d.pathname.startsWith(`${projectPrefix(s.ctx.studio.id, s.visit.projectId)}visits/${d.visitId}/`) || d.pathname.includes("..")) return fail("That upload could not be saved. Try again.");

  // Trust the file's real contents, not what the browser said it was.
  const bytes = await readPrivateFile(d.pathname).catch(() => null);
  const contentType = bytes ? (d.kind === "photo" ? sniffImage(bytes)?.contentType : sniffAudio(bytes)) : null;
  if (!bytes || !contentType || (d.kind === "voice" && bytes.byteLength > MAX_AUDIO_BYTES)) {
    await removeStoredFile(d.pathname);
    return fail(d.kind === "photo" ? "That file is not a JPG, PNG, WebP or GIF image." : "That recording could not be read. Try recording again.");
  }
  const tag = await resolveTag(s.ctx, s.visit.projectId, d);
  if (!tag) return fail("That room no longer exists. Choose another.");
  const [row] = await db
    .insert(siteVisitItems)
    .values({ visitId: d.visitId, studioId: s.ctx.studio.id, kind: d.kind, blobPathname: d.pathname, contentType, sizeBytes: bytes.byteLength, ...tag })
    .returning({ id: siteVisitItems.id });
  if (d.kind === "photo") await jobs.understandPictures(s.ctx.studio.id, [{ source: "visit_photo", id: row.id }]);
  return { ok: true as const, id: row.id };
}

export async function retagVisitItem(input: unknown) {
  const parsed = retagSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a room from the list.");
  const ctx = await requirePermission("projects.manage");
  const found = await getVisitItem(ctx.studio.id, parsed.data.itemId);
  if (!found) return fail("That item no longer exists.");
  const tag = await resolveTag(ctx, found.projectId, parsed.data);
  if (!tag) return fail("That room no longer exists. Choose another.");
  await db.update(siteVisitItems).set(tag).where(and(eq(siteVisitItems.studioId, ctx.studio.id), eq(siteVisitItems.id, parsed.data.itemId)));
  if (found.item.kind === "photo") await setPictureRoom(ctx.studio.id, "visit_photo", parsed.data.itemId, tag.roomId ?? null);
  return { ok: true as const };
}

export async function deleteVisitItem(itemId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(itemId).success) return fail("That item no longer exists.");
  const found = await getVisitItem(ctx.studio.id, itemId);
  if (!found) return fail("That item no longer exists.");
  if (found.status !== "capturing") return closed;
  await db.delete(siteVisitItems).where(and(eq(siteVisitItems.studioId, ctx.studio.id), eq(siteVisitItems.id, itemId)));
  if (found.item.blobPathname) await removeStoredFile(found.item.blobPathname);
  return { ok: true as const };
}

export async function finishVisit(visitId: string) {
  reindexSoon({ type: "site_visit", id: visitId });
  const s = await scopeVisit(visitId);
  if (!s) return gone;
  if (s.visit.status !== "capturing" && s.visit.status !== "failed") return fail("This visit is already being read or has been reviewed.");
  const has = await db.select({ id: siteVisitItems.id }).from(siteVisitItems).where(and(eq(siteVisitItems.studioId, s.ctx.studio.id), eq(siteVisitItems.visitId, visitId))).limit(1);
  if (!has[0]) return fail("Capture at least one photo, voice note, note or measurement first.");
  await db
    .update(siteVisits)
    .set({ status: "processing", endedAt: s.visit.endedAt ?? new Date(), error: null })
    .where(and(eq(siteVisits.studioId, s.ctx.studio.id), eq(siteVisits.id, visitId)));
  if (s.visit.status === "capturing") await log(s.ctx, "site_visit.finished", s.visit.projectId, { visitId });
  await jobs.processSiteVisit(s.ctx.studio.id, visitId);
  return { ok: true as const };
}

// Goes back to capturing, for example to add a forgotten measurement. Any draft is discarded and made again on finish.
export async function reopenVisit(visitId: string) {
  const s = await scopeVisit(visitId);
  if (!s) return gone;
  if (s.visit.status !== "ready" && s.visit.status !== "failed") return fail("This visit cannot be reopened.");
  await db
    .update(siteVisits)
    .set({ status: "capturing", draft: null, error: null })
    .where(and(eq(siteVisits.studioId, s.ctx.studio.id), eq(siteVisits.id, visitId)));
  return { ok: true as const };
}

// Applies the reviewed draft. Nothing from the model reaches the project without this step.
export async function applyVisitDraft(visitId: string, input: unknown) {
  reindexSoon({ type: "site_visit", id: visitId });
  const parsed = visitDraftFormSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scopeVisit(visitId);
  if (!s) return gone;
  if (s.visit.status !== "ready" || !siteVisitDraftSchema.safeParse(s.visit.draft).success) return fail("This draft has already been used or is no longer available.");
  const { ctx, visit } = s;
  const found = await getProject(ctx.studio.id, visit.projectId);
  if (!found) return fail("That project no longer exists.");
  const d = parsed.data;

  const fields = mergeBriefFields(found.project, d);
  await db
    .update(projects)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, visit.projectId)));

  const existing = await listRooms(ctx.studio.id, visit.projectId);
  const plan = planRoomChanges(existing, d.rooms);
  for (const u of plan.update) await db.update(rooms).set(u.values).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.id, u.id)));
  if (plan.create.length) {
    const [{ last }] = await db.select({ last: max(rooms.sortOrder) }).from(rooms).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, visit.projectId)));
    const created = await db
      .insert(rooms)
      .values(plan.create.map((r, i) => ({ studioId: ctx.studio.id, projectId: visit.projectId, sortOrder: (last ?? -1) + 1 + i, ...r })))
      .returning({ id: rooms.id, name: rooms.name });
    // Items tagged on site to a room that did not exist yet now point at the new room.
    const untagged = await db
      .select({ id: siteVisitItems.id, roomName: siteVisitItems.roomName })
      .from(siteVisitItems)
      .where(and(eq(siteVisitItems.studioId, ctx.studio.id), eq(siteVisitItems.visitId, visitId), isNull(siteVisitItems.roomId)));
    for (const room of created) {
      const ids = untagged.filter((i) => i.roomName?.toLowerCase() === room.name.toLowerCase()).map((i) => i.id);
      if (ids.length) await db.update(siteVisitItems).set({ roomId: room.id, roomName: room.name }).where(and(eq(siteVisitItems.studioId, ctx.studio.id), inArray(siteVisitItems.id, ids)));
    }
  }

  await db
    .update(siteVisits)
    .set({ status: "applied", summary: d.summary || null })
    .where(and(eq(siteVisits.studioId, ctx.studio.id), eq(siteVisits.id, visitId)));
  await log(ctx, "site_visit.applied", visit.projectId, { visitId, roomsAdded: plan.create.length, roomsUpdated: plan.update.length });
  return { ok: true as const, roomsAdded: plan.create.length, roomsUpdated: plan.update.length };
}

// Copies a visit photo into the project's Inspiration as a photo of the room as it is today.
export async function sendPhotoToInspiration(itemId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(itemId).success) return fail("That photo no longer exists.");
  const found = await getVisitItem(ctx.studio.id, itemId);
  if (!found || found.item.kind !== "photo" || !found.item.blobPathname) return fail("That photo no longer exists.");
  if (found.item.inspirationItemId) return { ok: true as const, already: true };
  try {
    // A copy, so removing it from Inspiration never removes the visit's own photo.
    const stored = await storeImage(ctx.studio.id, found.projectId, await readPrivateFile(found.item.blobPathname));
    const [row] = await db
      .insert(inspirationItems)
      .values({ studioId: ctx.studio.id, projectId: found.projectId, roomId: found.item.roomId, source: "photo", title: found.item.roomName ? `${found.item.roomName}, Site Visit` : "Site Visit Photo", createdBy: ctx.user.id, ...stored })
      .returning({ id: inspirationItems.id });
    await db.update(siteVisitItems).set({ inspirationItemId: row.id }).where(and(eq(siteVisitItems.studioId, ctx.studio.id), eq(siteVisitItems.id, itemId)));
    await log(ctx, "inspiration.photo_uploaded", found.projectId, { via: "site_visit" });
    await jobs.analyseImages(ctx.studio.id, found.projectId);
    return { ok: true as const, already: false };
  } catch (error) {
    if (!(error instanceof NotAnImageError)) console.error("Could not copy visit photo to Inspiration", safeError(error));
    return fail("That photo could not be added to Inspiration. Try again.");
  }
}
