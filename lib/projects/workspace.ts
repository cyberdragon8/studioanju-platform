import "server-only";
import { and, count, eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { unreadCounts } from "@/lib/messages/server";
import { loadSchedule } from "@/lib/selection/queries";

/** A project's schedule, read once per request however many parts of the screen need it. */
export const projectSchedule = cache((studioId: string, projectId: string) => loadSchedule(studioId, projectId));

export type WorkspaceSummary = {
  rooms: number;
  // Selected so far, on the same GST basis as the project budget.
  selectedCents: number;
  marginCents: number;
  itemsToChoose: number;
  /** Every item in the selections schedule, chosen or not. */
  itemsTotal: number;
  unreadMessages: number;
  documents: number;
};

/** What the project header and its tabs show: spend so far, margin, and small counts. Read once per request. */
export const loadWorkspaceSummary = cache(async (studioId: string, projectId: string, gstInclusive: boolean): Promise<WorkspaceSummary> => {
  const [schedule, unread, [docs]] = await Promise.all([
    projectSchedule(studioId, projectId),
    unreadCounts(studioId, [projectId], "studio"),
    db.select({ n: count() }).from(documents).where(and(eq(documents.studioId, studioId), eq(documents.projectId, projectId))),
  ]);
  return {
    rooms: schedule.rooms.length,
    selectedCents: gstInclusive ? schedule.totals.sellCents : schedule.totals.sellExGstCents,
    marginCents: schedule.totals.marginExGstCents,
    itemsToChoose: schedule.rooms.reduce((n, r) => n + r.slots.filter((s) => !s.options.some((o) => o.selected)).length, 0),
    itemsTotal: schedule.rooms.reduce((n, r) => n + r.slots.length, 0),
    unreadMessages: unread.get(projectId) ?? 0,
    documents: Number(docs?.n ?? 0),
  };
});
