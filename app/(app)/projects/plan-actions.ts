"use server";

import { and, eq, max } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { floorPlans, planPlacements, planVersions, rooms } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { removeStoredFile } from "@/lib/inspiration/store";
import { placeFurnitureAutomatically } from "@/lib/plans/auto-place";
import { emptyPlan, planGeometrySchema, rescalePlan, tidyPlan, type PlanRoom } from "@/lib/plans/geometry";
import { referenceFactor } from "@/lib/plans/scale";
import { jobs } from "@/lib/jobs/start";
import { getPlan } from "@/lib/plans/queries";
import { startPlanFromFile } from "@/lib/plans/start";
import { getProject, listRooms } from "@/lib/projects/queries";
import { projectPrefix, readPrivateFile } from "@/lib/storage";

const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or plan no longer exists.");
const uuid = z.uuid();
const planName = z.string().trim().min(2, "Give the plan a name, like Ground Floor").max(80, "Keep the name under 80 characters");
const log = (ctx: StudioContext, action: string, projectId: string, planId: string) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "floor_plan", targetId: planId, meta: { projectId } });

async function scope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function planScope(projectId: string, planId: string) {
  const s = await scope(projectId);
  const plan = s && uuid.safeParse(planId).success ? await getPlan(s.ctx.studio.id, planId) : null;
  return s && plan && plan.projectId === projectId ? { ...s, plan } : null;
}

const registerSchema = z.object({ projectId: z.uuid(), name: planName, pathname: z.string().min(1).max(600) });

// Records an uploaded plan and starts reading it. The file's real contents decide whether it is accepted.
export async function registerPlanUpload(input: unknown) {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const d = parsed.data;
  const s = await scope(d.projectId);
  if (!s) return missing;
  if (!d.pathname.startsWith(projectPrefix(s.ctx.studio.id, d.projectId)) || d.pathname.includes("..")) return fail("That upload could not be saved. Try again.");

  const bytes = await readPrivateFile(d.pathname).catch(() => null);
  const image = bytes ? sniffImage(bytes) : null;
  const isPdf = bytes ? bytes.subarray(0, 5).toString("latin1") === "%PDF-" : false;
  if (!bytes || (!isPdf && (!image || image.contentType === "image/gif"))) {
    await removeStoredFile(d.pathname);
    return fail("That file is not a PDF, JPG, PNG or WebP.");
  }

  const planId = await startPlanFromFile({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, projectId: d.projectId, name: d.name, pathname: d.pathname, contentType: isPdf ? "application/pdf" : image!.contentType, sizeBytes: bytes.byteLength });
  return { ok: true as const, planId };
}

// Starts an empty plan with one rectangle per project room, laid out in a row, for drawing by hand.
export async function createBlankPlan(projectId: string, nameInput: unknown) {
  const name = planName.safeParse(nameInput);
  if (!name.success) return { ok: false as const, fieldErrors: { name: [name.error.issues[0].message] } };
  const s = await scope(projectId);
  if (!s) return missing;
  const rooms = await listRooms(s.ctx.studio.id, projectId);
  const geometry = emptyPlan();
  let x = 0;
  for (const [i, room] of rooms.slice(0, 40).entries()) {
    const width = Math.max(300, room.lengthMm ?? 4000);
    geometry.rooms.push({ id: `r${i + 1}`, name: room.name, roomId: room.id, x, y: 0, width, depth: Math.max(300, room.widthMm ?? 4000) });
    x += width + 1000;
  }
  if (rooms[0]?.heightMm && rooms[0].heightMm >= 1800 && rooms[0].heightMm <= 8000) geometry.ceilingHeight = rooms[0].heightMm;
  const [plan] = await db.insert(floorPlans).values({ studioId: s.ctx.studio.id, projectId, name: name.data, status: "draft", geometry, scaleConfirmed: "yes", createdBy: s.ctx.user.id }).returning({ id: floorPlans.id });
  await log(s.ctx, "plan.created", projectId, plan.id);
  return { ok: true as const, planId: plan.id };
}

export async function retryPlanExtraction(projectId: string, planId: string) {
  const s = await planScope(projectId, planId);
  if (!s || !s.plan.sourcePathname) return missing;
  await db.update(floorPlans).set({ status: "extracting", error: null }).where(and(eq(floorPlans.studioId, s.ctx.studio.id), eq(floorPlans.id, planId)));
  await jobs.readPlan(s.ctx.studio.id, planId);
  return { ok: true as const };
}

const saveSchema = z.object({ name: planName, geometry: planGeometrySchema, scaleConfirmed: z.boolean() });

// Saves the designer's checked plan. Saving is what marks a plan ready for 3D and renders.
export async function savePlan(projectId: string, planId: string, input: unknown) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail("Part of the plan is outside the allowed range. Check for walls or rooms that are far too large, then save again.");
  const s = await planScope(projectId, planId);
  if (!s) return missing;
  if (s.plan.status === "extracting") return fail("This plan is still being read. Wait for it to finish.");

  // Only rooms that belong to this project can be linked.
  const allowed = new Set((await listRooms(s.ctx.studio.id, projectId)).map((r) => r.id));
  const geometry = tidyPlan({ ...parsed.data.geometry, rooms: parsed.data.geometry.rooms.map((r) => ({ ...r, roomId: r.roomId && allowed.has(r.roomId) ? r.roomId : null })) });

  await db
    .update(floorPlans)
    .set({ name: parsed.data.name, geometry, status: "ready", scaleConfirmed: parsed.data.scaleConfirmed ? "yes" : s.plan.scaleConfirmed, error: null, updatedAt: new Date() })
    .where(and(eq(floorPlans.studioId, s.ctx.studio.id), eq(floorPlans.id, planId)));
  await db.insert(planVersions).values({ studioId: s.ctx.studio.id, planId, geometry, createdBy: s.ctx.user.id });
  await log(s.ctx, "plan.saved", projectId, planId);
  return { ok: true as const };
}

export async function deletePlan(projectId: string, planId: string) {
  const s = await planScope(projectId, planId);
  if (!s) return missing;
  await db.delete(floorPlans).where(and(eq(floorPlans.studioId, s.ctx.studio.id), eq(floorPlans.id, planId)));
  if (s.plan.sourcePathname) await removeStoredFile(s.plan.sourcePathname);
  await log(s.ctx, "plan.deleted", projectId, planId);
  return { ok: true as const };
}

// Makes an earlier saved version the current plan. The restore is itself saved as a new version, so nothing is lost.
export async function restorePlanVersion(projectId: string, planId: string, versionId: string) {
  const s = await planScope(projectId, planId);
  if (!s || !uuid.safeParse(versionId).success) return missing;
  const [version] = await db.select().from(planVersions).where(and(eq(planVersions.studioId, s.ctx.studio.id), eq(planVersions.planId, planId), eq(planVersions.id, versionId))).limit(1);
  if (!version) return fail("That version is no longer available.");
  await db.update(floorPlans).set({ geometry: version.geometry, status: "ready", updatedAt: new Date() }).where(and(eq(floorPlans.studioId, s.ctx.studio.id), eq(floorPlans.id, planId)));
  await db.insert(planVersions).values({ studioId: s.ctx.studio.id, planId, geometry: version.geometry, createdBy: s.ctx.user.id });
  await log(s.ctx, "plan.version_restored", projectId, planId);
  return { ok: true as const };
}

const checkSchema = z.object({
  rooms: z
    .array(
      z.object({
        planRoomId: z.string().min(1).max(40),
        name: z.string().trim().min(1, "Every room needs a name").max(80),
        widthMm: z.number().int().min(300).max(100_000),
        depthMm: z.number().int().min(300).max(100_000),
        // A project room, "new" to create one with this name, or null to leave it unlinked.
        link: z.union([z.uuid(), z.literal("new"), z.null()]),
      }),
    )
    .max(80),
  // Fills the project rooms' sizes from the plan, for the Rooms page.
  useSizes: z.boolean(),
  // A length on the plan the designer measured, to set the scale before anything else.
  reference: z.object({ drawnMm: z.number().positive().max(500_000), realMm: z.number().int().min(100).max(100_000) }).nullable(),
});

// Moves a room's rectangle to a new size from its top left corner, taking its outline along when it has one.
function resize(room: PlanRoom, width: number, depth: number): PlanRoom {
  if (width === room.width && depth === room.depth) return room;
  const sx = width / room.width;
  const sy = depth / room.depth;
  return { ...room, width, depth, ...(room.outline ? { outline: room.outline.map(([x, y]) => [Math.round(room.x + (x - room.x) * sx), Math.round(room.y + (y - room.y) * sy)] as [number, number]) } : {}) };
}

/**
 * Check the Rooms: saves each redrawn room's name, size and project room, creates rooms that are missing, and can
 * fill in the project rooms' sizes from the plan. Every room checked here is marked as checked.
 */
export async function applyRoomCheck(projectId: string, planId: string, input: unknown) {
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the rooms and try again.");
  const s = await planScope(projectId, planId);
  if (!s) return missing;
  if (s.plan.status === "extracting") return fail("This plan is still being read. Wait for it to finish.");
  const studioId = s.ctx.studio.id;
  const { reference, useSizes } = parsed.data;

  let geometry = s.plan.geometry;
  let factor = 1;
  if (reference) {
    const found = referenceFactor(reference.drawnMm, reference.realMm);
    if (!found) return fail("That length is too far from the drawing to be right. Check it and try again.");
    factor = found;
    geometry = { ...rescalePlan(geometry, factor), scale: { source: "reference", samples: 0, spread: 0, referenceMm: reference.realMm } };
  }

  const existing = await listRooms(studioId, projectId);
  const allowed = new Set(existing.map((r) => r.id));
  const wanted = new Map(parsed.data.rooms.map((r) => [r.planRoomId, r]));
  const toCreate = parsed.data.rooms.filter((r) => r.link === "new" && geometry.rooms.some((g) => g.id === r.planRoomId));
  const created = new Map<string, string>();
  if (toCreate.length) {
    const [{ last }] = await db.select({ last: max(rooms.sortOrder) }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId)));
    const made = await db
      .insert(rooms)
      .values(toCreate.map((r, i) => ({ studioId, projectId, name: r.name, sortOrder: (last ?? -1) + 1 + i })))
      .returning({ id: rooms.id });
    toCreate.forEach((r, i) => created.set(r.planRoomId, made[i].id));
  }

  const taken = new Set<string>();
  const nextRooms = geometry.rooms.map((room) => {
    const w = wanted.get(room.id);
    if (!w) return room;
    const linked = w.link === "new" ? (created.get(room.id) ?? null) : w.link && allowed.has(w.link) && !taken.has(w.link) ? w.link : null;
    if (linked) taken.add(linked);
    // Sizes typed for the room are its true size, so they win over the rescaled drawing.
    return { ...resize(room, w.widthMm, w.depthMm), name: w.name, roomId: linked, checked: true };
  });
  geometry = tidyPlan({ ...geometry, rooms: nextRooms });

  const batch: BatchItem<"pg">[] = [
    db.update(floorPlans).set({ geometry, ...(reference ? { scaleConfirmed: "yes" } : {}), updatedAt: new Date() }).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, planId))),
    db.insert(planVersions).values({ studioId, planId, geometry, createdBy: s.ctx.user.id }),
  ];
  let sized = 0;
  if (useSizes) {
    for (const room of nextRooms) {
      if (!room.roomId || !wanted.has(room.id)) continue;
      sized++;
      batch.push(db.update(rooms).set({ lengthMm: Math.max(room.width, room.depth), widthMm: Math.min(room.width, room.depth), ...(geometry.ceilingHeight ? { heightMm: geometry.ceilingHeight } : {}) }).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId), eq(rooms.id, room.roomId))));
    }
  }
  // Furniture already on the plan moves with a new scale, keeping its real size.
  if (factor !== 1) {
    const placed = await db.select({ id: planPlacements.id, x: planPlacements.x, y: planPlacements.y }).from(planPlacements).where(and(eq(planPlacements.studioId, studioId), eq(planPlacements.planId, planId)));
    for (const p of placed) batch.push(db.update(planPlacements).set({ x: Math.round(p.x * factor), y: Math.round(p.y * factor) }).where(and(eq(planPlacements.studioId, studioId), eq(planPlacements.id, p.id))));
  }
  await db.batch(batch as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  await log(s.ctx, "plan.rooms_checked", projectId, planId);
  return { ok: true as const, created: created.size, sized };
}

/** Place Furniture Automatically on one plan, from the plan editor. Returns the new layout and the old one, for Undo. */
export async function autoPlaceFurniture(projectId: string, planId: string, roomId?: string | null) {
  const result = await placeFurnitureAutomatically(projectId, roomId ?? undefined, { planId });
  if (!result.ok) return result;
  const plan = result.plans.find((p) => p.planId === planId);
  if (!plan) return fail("No linked room on this plan has chosen products to place yet.");
  return { ok: true as const, pieces: plan.pieces, placed: plan.placed, rooms: plan.rooms };
}
