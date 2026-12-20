"use server";

import { and, eq, max } from "drizzle-orm";
import { retryPlanExtraction } from "./plan-actions";
import { placeFurnitureAutomatically } from "@/lib/plans/auto-place";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { floorPlans, photoTourRooms, photoTours, presentations, presentationSections, type TourBuild } from "@/lib/db/schema";
import { removeStoredFile } from "@/lib/inspiration/store";
import { jobs } from "@/lib/jobs/start";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { getProject } from "@/lib/projects/queries";
import { insidePolygon, distanceToEdge, roomPolygon, WALL_CLEARANCE_MM } from "@/lib/tour/geometry";
import { loadTourPage } from "@/lib/tour/page-data";
import { getTour, listTourRooms, PHOTO_ROOM_PREFIX, projectRoomOf } from "@/lib/tour/queries";
import { buildRunning, buildSteps, chooseMode } from "@/lib/tour/readiness";
import { photoTourReady } from "@/lib/tour/ready";
import { STALE_AFTER_MS } from "@/lib/tour/status";

const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const notOn = fail("Photo Tour is not switched on yet.");
const missing = fail("That project or floor plan no longer exists.");
const log = (ctx: StudioContext, action: string, targetId: string, meta: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "photo_tour", targetId, meta });

async function scope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!(await photoTourReady())) return null;
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function planFor(studioId: string, projectId: string, planId: string) {
  if (!uuid.safeParse(planId).success) return null;
  const [plan] = await db.select().from(floorPlans).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, planId))).limit(1);
  return plan && plan.projectId === projectId ? { ...plan, geometry: plan.geometry as PlanGeometry } : null;
}

// The project's tour, made on first use with the given plan, or with no plan for a tour from site photos. Choosing
// another plan starts the tour again, since its rooms and pictures belong to the old plan. A tour from site photos
// that gains a plan keeps each room that is linked to a space on the plan.
async function ensureTour(ctx: StudioContext, projectId: string, planId: string | null) {
  const existing = await getTour(ctx.studio.id, projectId);
  if (existing && existing.planId === planId) return existing;
  if (existing && planId === null) return existing;
  if (existing) {
    const old = await listTourRooms(ctx.studio.id, existing.id);
    const plan = existing.planId === null && planId ? await planFor(ctx.studio.id, projectId, planId) : null;
    for (const row of old) {
      const roomId = projectRoomOf(row);
      const space = plan && roomId ? plan.geometry.rooms.find((r) => r.roomId === roomId) : undefined;
      if (space && !old.some((o) => o.planRoomId === space.id)) {
        await db.update(photoTourRooms).set({ planRoomId: space.id, roomId, updatedAt: new Date() }).where(and(eq(photoTourRooms.studioId, ctx.studio.id), eq(photoTourRooms.id, row.id)));
        continue;
      }
      await db.delete(photoTourRooms).where(and(eq(photoTourRooms.studioId, ctx.studio.id), eq(photoTourRooms.id, row.id)));
      for (const path of [row.basePathname, row.resultPathname]) if (path) await removeStoredFile(path);
    }
    const [updated] = await db.update(photoTours).set({ planId, startPlanRoomId: null, updatedAt: new Date() }).where(and(eq(photoTours.studioId, ctx.studio.id), eq(photoTours.id, existing.id))).returning();
    await log(ctx, "photo_tour.plan_changed", existing.id, { projectId, planId });
    return updated;
  }
  const [created] = await db
    .insert(photoTours)
    .values({ studioId: ctx.studio.id, projectId, planId, createdBy: ctx.user.id })
    .onConflictDoUpdate({ target: photoTours.projectId, set: { updatedAt: new Date() } })
    .returning();
  await log(ctx, "photo_tour.created", created.id, { projectId, planId });
  return created;
}

export async function choosePlan(projectId: string, planId: string) {
  const s = await scope(projectId);
  if (!s) return notOn;
  const plan = await planFor(s.ctx.studio.id, projectId, planId);
  if (!plan) return missing;
  await ensureTour(s.ctx, projectId, plan.id);
  return { ok: true as const };
}

const createSchema = z.object({ mode: z.enum(["plan", "photos"]).optional() });

// Create the Photo Tour: works out what is still missing and starts one background job that does it all in order:
// reads the plan, places the furniture, then makes every room still missing. Its timeline shows on the page.
export async function createPhotoTour(projectId: string, input: unknown) {
  const parsed = createSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Choose how to build the tour.");
  const s = await scope(projectId);
  if (!s) return notOn;
  const data = await loadTourPage(s.ctx.studio.id, projectId);
  if (buildRunning(data.build)) return fail("The tour is already being created. This page updates by itself.");
  const mode = chooseMode(data.readiness, parsed.data.mode);
  if (!mode) return fail(parsed.data.mode === "photos" ? "Add site photos to at least one room first." : "Upload a floor plan or import the listing photos first.");
  // From the plan: the plan Build Your Tour shows. From photos: the tour keeps any plan it already has.
  const planId = mode === "plan" ? (data.readiness.plan?.id ?? null) : (data.tour?.planId ?? data.plan?.id ?? null);
  const tour = await ensureTour(s.ctx, projectId, planId);
  const build: TourBuild = { startedAt: new Date().toISOString(), finishedAt: null, mode, steps: buildSteps(data.readiness, mode) };
  await db.update(photoTours).set({ build, updatedAt: new Date() }).where(and(eq(photoTours.studioId, s.ctx.studio.id), eq(photoTours.id, tour.id)));
  await log(s.ctx, "photo_tour.build_started", tour.id, { projectId, mode });
  await jobs.buildTour(s.ctx.studio.id, tour.id);
  return { ok: true as const, mode };
}

const remakeSchema = z.object({
  keys: z.array(z.string().min(1).max(60)).min(1, "Choose at least one room").max(80),
  notes: z.string().trim().max(1000, "Keep the notes under 1,000 characters").optional(),
});

// Makes the given rooms again (or for the first time), each the way it was made before: from the plan or from its
// site photos. Notes, when given, are kept on the room and used for this and later pictures.
export async function remakeRooms(projectId: string, input: unknown) {
  const parsed = remakeSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the rooms and try again.");
  const s = await scope(projectId);
  if (!s) return notOn;
  const data = await loadTourPage(s.ctx.studio.id, projectId);
  if (!data.rooms.length) return fail("Add a floor plan or site photos first.");
  const tour = data.tour ?? (await ensureTour(s.ctx, projectId, data.plan?.id ?? null));
  const existing = await listTourRooms(s.ctx.studio.id, tour.id);
  const started: string[] = [];
  for (const key of parsed.data.keys) {
    const card = data.rooms.find((r) => r.key === key);
    if (!card) continue;
    const row = existing.find((r) => r.planRoomId === key);
    if (row?.status === "generating" && row.startedAt && Date.now() - row.startedAt.getTime() < STALE_AFTER_MS) continue;
    const source = row?.source ?? (tour.planId && !key.startsWith(PHOTO_ROOM_PREFIX) ? "plan" : "photos");
    if (source === "photos" && card.sitePhotos === 0) continue;
    const values = {
      roomId: card.projectRoomId,
      source,
      status: "generating" as const,
      stage: "queued" as const,
      startedAt: new Date(),
      error: null,
      updatedAt: new Date(),
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes || null } : {}),
    };
    const [saved] = await db
      .insert(photoTourRooms)
      .values({ studioId: s.ctx.studio.id, tourId: tour.id, planRoomId: key, createdBy: s.ctx.user.id, ...values })
      .onConflictDoUpdate({ target: [photoTourRooms.tourId, photoTourRooms.planRoomId], set: values })
      .returning({ id: photoTourRooms.id });
    started.push(saved.id);
  }
  if (!started.length) return fail("Those rooms are already being made. Try again in a moment.");
  await log(s.ctx, "photo_tour.started", tour.id, { projectId, rooms: started.length });
  await jobs.photoTour(s.ctx.studio.id, tour.id, started);
  return { ok: true as const, started: started.length };
}

// Places the chosen furniture on the tour's plan, from Furniture Placed on Build Your Tour. Floor Plans does the
// placing and checks permission; the designer reviews it in the 3D view.
export async function placeFurnitureNow(projectId: string) {
  const s = await scope(projectId);
  if (!s) return notOn;
  const data = await loadTourPage(s.ctx.studio.id, projectId);
  if (!data.plan) return fail("Upload or draw a floor plan first.");
  const result = await placeFurnitureAutomatically(projectId, null, { planId: data.plan.id });
  if (!result.ok) return fail(result.formError);
  return { ok: true as const, placed: result.placed };
}

// Starts reading the plan again, from Build Your Tour.
export async function readPlanAgain(projectId: string, planId: string) {
  const s = await scope(projectId);
  if (!s) return notOn;
  return retryPlanExtraction(projectId, planId);
}

const addSchema = z.object({ presentationId: z.uuid(), key: z.string().min(1).max(60).nullable() });

// Adds the photo tour to a presentation. From a room's card, the section opens in that room.
export async function addTourToPresentation(projectId: string, input: unknown) {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a presentation.");
  const s = await scope(projectId);
  if (!s) return notOn;
  const [deck] = await db.select({ id: presentations.id }).from(presentations).where(and(eq(presentations.studioId, s.ctx.studio.id), eq(presentations.projectId, projectId), eq(presentations.id, parsed.data.presentationId))).limit(1);
  if (!deck) return fail("That presentation no longer exists.");
  const data = await loadTourPage(s.ctx.studio.id, projectId);
  if (!data.rooms.some((r) => r.imageSrc)) return fail("Make at least one room first.");
  const card = parsed.data.key ? data.rooms.find((r) => r.key === parsed.data.key) : null;
  if (parsed.data.key && (!card || !card.imageSrc)) return fail("Make this room first.");
  const [{ last }] = await db.select({ last: max(presentationSections.sortOrder) }).from(presentationSections).where(eq(presentationSections.presentationId, deck.id));
  await db.insert(presentationSections).values({
    studioId: s.ctx.studio.id,
    presentationId: deck.id,
    kind: "tour",
    title: card ? `${card.name}: Walk Through Your Home` : "Walk Through Your Home",
    roomId: card?.projectRoomId ?? null,
    sortOrder: (last ?? -1) + 1,
  });
  await db.update(presentations).set({ updatedAt: new Date() }).where(eq(presentations.id, deck.id));
  await log(s.ctx, "photo_tour.added_to_presentation", deck.id, { projectId, key: parsed.data.key });
  return { ok: true as const };
}

const pointSchema = z.object({ planId: z.uuid(), planRoomId: z.string().min(1).max(40), point: z.object({ x: z.number().int(), y: z.number().int() }).nullable() });

// Where the camera stands in a room. Empty puts it back in the middle. The next picture is taken from here.
export async function setStandingPoint(projectId: string, input: unknown) {
  const parsed = pointSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a point inside the room.");
  const s = await scope(projectId);
  if (!s) return notOn;
  const plan = await planFor(s.ctx.studio.id, projectId, parsed.data.planId);
  const space = plan?.geometry.rooms.find((r) => r.id === parsed.data.planRoomId);
  if (!plan || !space) return missing;
  const { point } = parsed.data;
  if (point) {
    const polygon = roomPolygon(space);
    if (!insidePolygon(point, polygon) || distanceToEdge(point, polygon) < WALL_CLEARANCE_MM) return fail("Stand at least 30 cm inside the room, away from the walls.");
  }
  const tour = await ensureTour(s.ctx, projectId, plan.id);
  const values = { standX: point?.x ?? null, standY: point?.y ?? null, updatedAt: new Date() };
  await db
    .insert(photoTourRooms)
    .values({ studioId: s.ctx.studio.id, tourId: tour.id, planRoomId: space.id, createdBy: s.ctx.user.id, ...values })
    .onConflictDoUpdate({ target: [photoTourRooms.tourId, photoTourRooms.planRoomId], set: values });
  return { ok: true as const };
}

// The room the tour opens in.
export async function setStartRoom(projectId: string, input: unknown) {
  const parsed = z.object({ planRoomId: z.string().min(1).max(40) }).safeParse(input);
  if (!parsed.success) return fail("Choose a room.");
  const s = await scope(projectId);
  if (!s) return notOn;
  const tour = await getTour(s.ctx.studio.id, projectId);
  const plan = tour?.planId ? await planFor(s.ctx.studio.id, projectId, tour.planId) : null;
  const known = plan ? plan.geometry.rooms.some((r) => r.id === parsed.data.planRoomId) : tour ? (await listTourRooms(s.ctx.studio.id, tour.id)).some((r) => r.planRoomId === parsed.data.planRoomId) : false;
  if (!tour || !known) return missing;
  await db.update(photoTours).set({ startPlanRoomId: parsed.data.planRoomId, updatedAt: new Date() }).where(and(eq(photoTours.studioId, s.ctx.studio.id), eq(photoTours.id, tour.id)));
  return { ok: true as const };
}
