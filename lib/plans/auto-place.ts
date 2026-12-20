import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { planPlacements } from "@/lib/db/schema";
import { getProject } from "@/lib/projects/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { autoPlacePlan, type AutoRoomSummary } from "./auto-place-rules";
import { toPlacementInput, type Piece, type PlacementInput } from "./layout";
import { layoutForPlan } from "./placements";
import { listPlans } from "./queries";

export { autoPlacePlan, autoPlaceRoom, furnitureKind, roomFunction, type AutoItem, type AutoPlanResult, type AutoRoomSummary, type AutoSpot, type FurnitureKind, type RoomFunction } from "./auto-place-rules";

export type AutoPlacedPlan = {
  planId: string;
  planName: string;
  // Every piece now on the plan, ready for the editor, and the layout as it was before, for Undo.
  pieces: Piece[];
  previous: PlacementInput[];
  placed: number;
  rooms: AutoRoomSummary[];
};
export type AutoPlaceResult = { ok: true; placed: number; plans: AutoPlacedPlan[] } | { ok: false; formError: string };

const uuid = z.uuid();

/**
 * Places each room's chosen products on the project's floor plans, using their real sizes, sensible clearances and
 * the rules for what the room is for: the sofa facing the focal wall with the rug under its front legs, the bed
 * centred on the longest solid wall with a bedside table each side, the dining table centred with its chairs around
 * it. Pieces stay fully editable on the plan afterwards.
 *
 * roomId is a project room: only that room's pieces are placed and anything else on the plan is left alone. Without
 * it every linked room on every plan is placed. planId limits it to one plan. The signed in person needs the
 * projects.manage permission, the same as moving furniture by hand.
 *
 * Stable signature: Photo Tour calls this before taking each room's picture.
 */
export async function placeFurnitureAutomatically(projectId: string, roomId?: string | null, options: { planId?: string } = {}): Promise<AutoPlaceResult> {
  const ctx = await requirePermission("projects.manage");
  return placeFurnitureForStudio(ctx.studio.id, projectId, roomId, { ...options, userId: ctx.user.id });
}

/**
 * The same placing for code that already knows the studio and has checked access, such as a background job building
 * the Photo Tour, where there is no signed in person. Everything is still limited to the given studio.
 */
export async function placeFurnitureForStudio(studioId: string, projectId: string, roomId?: string | null, options: { planId?: string; userId?: string | null } = {}): Promise<AutoPlaceResult> {
  if (!uuid.safeParse(studioId).success || !uuid.safeParse(projectId).success || (roomId && !uuid.safeParse(roomId).success) || (options.planId && !uuid.safeParse(options.planId).success)) return { ok: false, formError: "That project, room or plan no longer exists." };
  if (!(await getProject(studioId, projectId))) return { ok: false, formError: "That project no longer exists." };

  const plans = (await listPlans(studioId, projectId)).filter((p) => p.status !== "extracting" && p.status !== "failed" && p.geometry.rooms.length && (!options.planId || p.id === options.planId) && (!roomId || p.geometry.rooms.some((r) => r.roomId === roomId)));
  if (!plans.length) return { ok: false, formError: roomId ? "This room is not linked to a space on a floor plan yet. Link it on the plan first." : "There is no floor plan with linked rooms to place furniture on yet." };

  const schedule = await loadSchedule(studioId, projectId);
  const out: AutoPlacedPlan[] = [];
  for (const plan of plans) {
    const layout = await layoutForPlan(studioId, projectId, plan.id, plan.geometry, schedule);
    const result = autoPlacePlan({ plan: plan.geometry, tray: layout.tray, pieces: layout.pieces, roomId, makeId: () => crypto.randomUUID() });
    if (!result.rooms.length) continue;
    const now = new Date();
    const rows = result.pieces.map((p) => ({ ...toPlacementInput(p), studioId, planId: plan.id, updatedAt: now }));
    const clear = db.delete(planPlacements).where(and(eq(planPlacements.studioId, studioId), eq(planPlacements.planId, plan.id)));
    // One batch runs as a single transaction, so a failed save leaves the previous layout in place.
    if (rows.length) await db.batch([clear, db.insert(planPlacements).values(rows)]);
    else await clear;
    out.push({ planId: plan.id, planName: plan.name, pieces: result.pieces, previous: layout.pieces.map(toPlacementInput), placed: result.placed, rooms: result.rooms });
  }
  if (!out.length) return { ok: false, formError: "No linked room has chosen products to place yet. Choose them on the Selections page." };
  await audit({ studioId, userId: options.userId ?? null, action: "plan.furniture_auto_placed", targetType: "project", targetId: projectId, meta: { roomId: roomId ?? null, plans: out.map((p) => p.planId), placed: out.reduce((n, p) => n + p.placed, 0) } });
  return { ok: true, placed: out.reduce((n, p) => n + p.placed, 0), plans: out };
}
