import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { floorPlans, photoTourRooms, photoTours, projectPhotos, rooms, type TourBuild, type TourBuildStepKey, type TourRoomSource } from "@/lib/db/schema";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { runPlanExtraction } from "@/lib/plans/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { AUTO_PLACE_AVAILABLE, placeAutomatically } from "./auto-place";
import { getTourById, listTourRooms, PHOTO_ROOM_PREFIX, roomInputs } from "./queries";
import { markBuildStep, type BuildMode } from "./readiness";
import { panoramaState, STALE_AFTER_MS } from "./status";

// The work behind each step of Create the Photo Tour (workflows/jobs.ts, buildTourWorkflow). Each answers with a
// short note for the timeline, or a plain reason when the step cannot go on.

export type StepOutcome = { state: "done" | "waiting" | "failed"; note: string | null };

const tourWhere = (studioId: string, tourId: string) => and(eq(photoTours.studioId, studioId), eq(photoTours.id, tourId));

export async function loadBuild(studioId: string, tourId: string): Promise<TourBuild | null> {
  const tour = await getTourById(studioId, tourId);
  return tour?.build ?? null;
}

export async function markBuild(studioId: string, tourId: string, key: TourBuildStepKey, state: TourBuild["steps"][number]["state"], note?: string | null) {
  const tour = await getTourById(studioId, tourId);
  if (!tour?.build) return;
  await db.update(photoTours).set({ build: markBuildStep(tour.build, key, state, note), updatedAt: new Date() }).where(tourWhere(studioId, tourId));
}

// Reads the tour's plan when it has not been read. A plan already being read by its own job is waited for.
export async function readPlanForBuild(studioId: string, tourId: string): Promise<StepOutcome> {
  const tour = await getTourById(studioId, tourId);
  if (!tour?.planId) return { state: "done", note: "No plan to read" };
  const where = and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, tour.planId));
  const [plan] = await db.select().from(floorPlans).where(where).limit(1);
  if (!plan) return { state: "failed", note: "The floor plan was removed." };
  const geometry = plan.geometry as PlanGeometry;
  const read = geometry.walls.length > 0 && geometry.rooms.length > 0 && plan.status !== "failed" && plan.status !== "extracting";
  if (read) return { state: "done", note: `${geometry.rooms.length} rooms found` };
  if (plan.status === "extracting" && Date.now() - plan.updatedAt.getTime() < 5 * 60 * 1000) return { state: "waiting", note: null };
  if (!plan.sourcePathname) return { state: "failed", note: "Draw the walls and rooms on the plan first." };
  await db.update(floorPlans).set({ status: "extracting", error: null, updatedAt: new Date() }).where(where);
  await runPlanExtraction(studioId, plan.id);
  const [after] = await db.select({ status: floorPlans.status, error: floorPlans.error, geometry: floorPlans.geometry }).from(floorPlans).where(where).limit(1);
  if (!after || after.status === "failed") return { state: "failed", note: after?.error ?? "The plan could not be read. Try again, or draw the plan yourself." };
  return { state: "done", note: `${after.geometry.rooms.length} rooms found` };
}

export async function placeFurnitureForBuild(studioId: string, tourId: string): Promise<StepOutcome> {
  const tour = await getTourById(studioId, tourId);
  if (!tour || !AUTO_PLACE_AVAILABLE) return { state: "done", note: "Set out the way a designer would" };
  const { placed } = await placeAutomatically(studioId, tour.projectId);
  return { state: "done", note: placed === 1 ? "1 piece placed" : `${placed} pieces placed` };
}

// Marks every room still missing (not made, out of date or failed) as waiting to be made, and returns their ids.
// From the plan, that is each space on the plan. From site photos, each room with photos of its inside.
export async function queueRoomsForBuild(studioId: string, tourId: string, mode: BuildMode): Promise<string[]> {
  const tour = await getTourById(studioId, tourId);
  if (!tour) return [];
  const [existing, schedule, projectRooms] = await Promise.all([listTourRooms(studioId, tour.id), loadSchedule(studioId, tour.projectId), db.select({ id: rooms.id }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, tour.projectId)))]);
  const roomIds = new Set(projectRooms.map((r) => r.id));
  const [plan] = tour.planId ? await db.select({ geometry: floorPlans.geometry }).from(floorPlans).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, tour.planId))).limit(1) : [];
  const geometry = plan ? (plan.geometry as PlanGeometry) : null;

  // The rooms to make: a key, the project room, and where the picture comes from.
  let targets: { key: string; roomId: string | null; source: TourRoomSource }[] = [];
  if (mode === "plan") {
    targets = (geometry?.rooms ?? []).map((space) => ({ key: space.id, roomId: space.roomId && roomIds.has(space.roomId) ? space.roomId : null, source: "plan" as const }));
  } else {
    const photographed = await db
      .selectDistinct({ roomId: projectPhotos.roomId })
      .from(projectPhotos)
      .where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, tour.projectId), eq(projectPhotos.tag, "interior"), isNotNull(projectPhotos.roomId)));
    for (const { roomId } of photographed) {
      if (!roomId || !roomIds.has(roomId)) continue;
      // On a tour with a plan, a room joins through the space it is linked to; rooms not on the plan are left out.
      const key = geometry ? geometry.rooms.find((r) => r.roomId === roomId)?.id : `${PHOTO_ROOM_PREFIX}${roomId}`;
      if (key) targets.push({ key, roomId, source: "photos" });
    }
  }

  const queued: string[] = [];
  for (const target of targets) {
    const row = existing.find((r) => r.planRoomId === target.key) ?? null;
    if (row?.status === "generating" && row.startedAt && Date.now() - row.startedAt.getTime() < STALE_AFTER_MS) continue;
    // A room made the other way is left alone: Create the Photo Tour only fills gaps.
    if (row?.resultPathname && row.source !== target.source && row.status === "ready") continue;
    const inputs = await roomInputs(studioId, tour.projectId, target.roomId, schedule);
    if (panoramaState(row, inputs.key) === "ready") continue;
    const values = { roomId: target.roomId, source: target.source, status: "generating" as const, stage: "queued" as const, startedAt: new Date(), error: null, updatedAt: new Date() };
    const [saved] = await db
      .insert(photoTourRooms)
      .values({ studioId, tourId: tour.id, planRoomId: target.key, createdBy: tour.createdBy, ...values })
      .onConflictDoUpdate({ target: [photoTourRooms.tourId, photoTourRooms.planRoomId], set: values })
      .returning({ id: photoTourRooms.id });
    queued.push(saved.id);
  }
  return queued;
}

// How the rooms of a run came out, for the timeline.
export async function roomsOutcome(studioId: string, ids: string[]): Promise<StepOutcome> {
  if (!ids.length) return { state: "done", note: "Every room was already up to date" };
  const rows = await db.select({ status: photoTourRooms.status }).from(photoTourRooms).where(and(eq(photoTourRooms.studioId, studioId), inArray(photoTourRooms.id, ids)));
  const made = rows.filter((r) => r.status === "ready").length;
  const failed = rows.filter((r) => r.status === "failed").length;
  if (!made && failed) return { state: "failed", note: failed === 1 ? "The room could not be made. Try again in a moment." : "The rooms could not be made. Try again in a moment." };
  return { state: "done", note: `${made} ${made === 1 ? "room" : "rooms"} made${failed ? `, ${failed} could not be made` : ""}` };
}
