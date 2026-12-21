import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { presentationDecisions, presentationSections, projects, roomSlots, slotOptions } from "@/lib/db/schema";
import { stages, type Stage } from "@/lib/validation/projects";
import { tallyApprovals } from "./next-step";
import { safeError } from "@/lib/log/safe-error";

export type StageReason = "scheme_chosen" | "presentation_published" | "all_approved" | "order_sent" | "proposal_signed" | "selections_signed";

const order = (stage: string) => stages.findIndex((s) => s.value === stage);

// True when moving from one stage to the other goes forward. Unknown stages never move.
export function isForward(from: string, to: string) {
  const a = order(from);
  const b = order(to);
  return a >= 0 && b >= 0 && b > a;
}

// The stages a project can be in for a move to this stage to be forward.
export const stagesBefore = (to: Stage): Stage[] => stages.slice(0, Math.max(0, order(to))).map((s) => s.value);

// Moves a project on to a stage when something happens that means it has got there. It only ever moves
// forward, so a designer who has already set a later stage by hand is left alone. Never throws: the action
// that triggered it has already succeeded, and a missed stage change should not undo that.
export async function advanceStage(studioId: string, projectId: string, to: Stage, opts: { userId?: string | null; reason?: StageReason } = {}): Promise<boolean> {
  try {
    const earlier = stagesBefore(to);
    if (!earlier.length) return false;
    const [current] = await db.select({ stage: projects.stage }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1);
    if (!current || !isForward(current.stage, to)) return false;
    // The stage check is repeated in the update, so two things happening at once cannot move it backwards.
    const moved = await db
      .update(projects)
      .set({ stage: to, updatedAt: new Date() })
      .where(and(eq(projects.studioId, studioId), eq(projects.id, projectId), inArray(projects.stage, earlier)))
      .returning({ id: projects.id });
    if (!moved.length) return false;
    await audit({ studioId, userId: opts.userId ?? null, action: "project.stage_auto", targetType: "project", targetId: projectId, meta: { from: current.stage, to, reason: opts.reason ?? null } });
    return true;
  } catch (error) {
    console.error("Moving the project stage on failed", safeError(error));
    return false;
  }
}

// After a client approves something: when every item in the presentation is now approved, the project
// moves on to Approved. A presentation with no items to approve never moves it.
export async function advanceWhenApproved(studioId: string, projectId: string, presentationId: string, userId: string | null): Promise<boolean> {
  try {
    const sections = await db
      .select({ id: presentationSections.id, roomId: presentationSections.roomId })
      .from(presentationSections)
      .where(and(eq(presentationSections.studioId, studioId), eq(presentationSections.presentationId, presentationId), eq(presentationSections.kind, "items")));
    const roomIds = [...new Set(sections.flatMap((s) => (s.roomId ? [s.roomId] : [])))];
    if (!roomIds.length) return false;
    const [selected, decisions] = await Promise.all([
      db
        .select({ slotId: roomSlots.id, roomId: roomSlots.roomId })
        .from(roomSlots)
        .innerJoin(slotOptions, and(eq(slotOptions.slotId, roomSlots.id), eq(slotOptions.selected, true)))
        .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId), inArray(roomSlots.roomId, roomIds))),
      db
        .select({ sectionId: presentationDecisions.sectionId, slotId: presentationDecisions.slotId, decision: presentationDecisions.decision, createdAt: presentationDecisions.createdAt })
        .from(presentationDecisions)
        .where(and(eq(presentationDecisions.studioId, studioId), eq(presentationDecisions.presentationId, presentationId))),
    ]);
    const items = sections.flatMap((s) => selected.filter((slot) => slot.roomId === s.roomId).map((slot) => ({ presentationId, sectionId: s.id, slotId: slot.slotId })));
    const tally = tallyApprovals(items, decisions);
    if (!tally.items || tally.approved !== tally.items) return false;
    return advanceStage(studioId, projectId, "approved", { userId, reason: "all_approved" });
  } catch (error) {
    console.error("Checking approvals failed", safeError(error));
    return false;
  }
}
