import "server-only";
import { and, count, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { invoices, mailReads, mailThreads, projectTasks } from "@/lib/db/schema";
import { calendarData, rollUpLines } from "@/lib/deliveries/queries";
import { rollUpText } from "@/lib/deliveries/receiving";
import { listInspiration } from "@/lib/inspiration/queries";
import { listRooms } from "@/lib/projects/queries";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { loadProjectFlow } from "./flow";
import { daysBetween, type OverviewFacts, type WaitingCounts } from "./overview";
import { safeError } from "@/lib/log/safe-error";

// What a project's front page and its navigation need to say what is waiting on the studio. Each read is an extra:
// a problem with one never stops the project showing, it just leaves that count out.

const safe = <T,>(work: Promise<T>, fallback: T, what: string) =>
  work.catch((error) => {
    console.error(`Project overview: ${what} failed`, safeError(error));
    return fallback;
  });

/** Open tasks on the project that are past their due date. */
export const countOverdueTasks = cache(async (studioId: string, projectId: string, today = todayInBrisbane()) => {
  const [row] = await db
    .select({ n: count() })
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.done, false), isNotNull(projectTasks.dueDate), lt(projectTasks.dueDate, today)));
  return Number(row?.n ?? 0);
});

/** Email conversations with suppliers and trades on the project with mail this person has not read yet. */
async function countSupplierReplies(studioId: string, userId: string, projectId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mailThreads)
    .leftJoin(mailReads, and(eq(mailReads.threadId, mailThreads.id), eq(mailReads.userId, userId)))
    .where(
      and(
        eq(mailThreads.studioId, studioId),
        eq(mailThreads.projectId, projectId),
        inArray(mailThreads.kind, ["supplier", "trade"]),
        isNotNull(mailThreads.lastInboundAt),
        or(isNull(mailReads.readAt), gt(mailThreads.lastInboundAt, mailReads.readAt)),
      ),
    );
  return row?.n ?? 0;
}

async function hasFinalInvoice(studioId: string, projectId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(invoices)
    .where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId), eq(invoices.kind, "final"), notInArray(invoices.status, ["draft", "voided"])));
  return Number(row?.n ?? 0) > 0;
}

type Project = { id: string; stage: string; budgetCents: number | null };

/** Everything the overview needs to pick the next step and list what is waiting. */
export async function loadOverview(studioId: string, userId: string, project: Project, opts: { canSeeCosts: boolean; unreadMessages: number }) {
  const today = todayInBrisbane();
  const [flow, roomRows, inspiration, calendar, finalSent, overdueTasks, supplierReplies] = await Promise.all([
    loadProjectFlow(studioId, project.id),
    listRooms(studioId, project.id),
    safe(listInspiration(studioId, project.id), [], "inspiration"),
    safe(calendarData(studioId, today, project.id), null, "deliveries"),
    safe(hasFinalInvoice(studioId, project.id), false, "final invoice"),
    safe(countOverdueTasks(studioId, project.id, today), 0, "overdue tasks"),
    safe(countSupplierReplies(studioId, userId, project.id), 0, "supplier replies"),
  ]);

  const lines = calendar?.lines ?? [];
  const outstanding = lines.filter((l) => l.progress.outstandingQty > 0 && l.progress.state !== "credited");
  const roll = rollUpLines(lines);
  const sizes = new Map(roomRows.map((r) => [r.id, Boolean(r.lengthMm && r.widthMm)]));
  const deliveriesThisWeek = (calendar?.entries ?? []).filter((e) => (e.type === "delivery" || e.type === "eta") && e.status !== "cancelled" && e.status !== "done" && daysBetween(today, e.date) >= 0 && daysBetween(today, e.date) < 7).length;

  const facts: OverviewFacts = {
    projectId: project.id,
    stage: project.stage,
    canSeeCosts: opts.canSeeCosts,
    hasBudget: project.budgetCents != null && project.budgetCents > 0,
    rooms: flow.rooms.map((r) => ({ ...r, hasSize: sizes.get(r.id) ?? false })),
    inspirationCount: inspiration.length,
    itemsWithoutSelection: flow.itemsWithoutSelection,
    readyRenders: flow.readyRenders,
    publishedPresentations: flow.publishedPresentations,
    approvals: flow.approvals,
    ordersSent: flow.ordersSent,
    deliveries: { outstanding: outstanding.length, undated: outstanding.filter((l) => !l.expectedDeliveryDate && !l.bookedDate).length, complete: roll.complete },
    installBooked: (calendar?.events ?? []).some((e) => e.kind === "install" && e.status !== "cancelled"),
    finalInvoiceSent: finalSent,
  };
  const waiting: WaitingCounts = { approvalsWaiting: flow.approvals.waiting, supplierReplies, overdueTasks, deliveriesThisWeek, unreadMessages: opts.unreadMessages };
  // How much has arrived, once anything is on order, such as "3 of 8 items received".
  const deliveries = roll.total ? rollUpText(roll) : null;
  // The first installation booked on the calendar, for the Key Dates.
  const installDate =
    (calendar?.events ?? [])
      .filter((e) => e.kind === "install" && e.status !== "cancelled")
      .map((e) => e.eventDate)
      .sort()[0] ?? null;
  // Each room's own budget, for the room cards on the Overview.
  const roomBudgets: Record<string, number | null> = Object.fromEntries(roomRows.map((r) => [r.id, r.budgetCents]));
  return { facts, waiting, flow, today, deliveries, installDate, roomBudgets };
}

/**
 * loadOverview once per request, by plain values, so the Overview page and the menu's second row (the @menurow slot)
 * share one read.
 */
export const loadOverviewOnce = cache((studioId: string, userId: string, projectId: string, stage: string, budgetCents: number | null, canSeeCosts: boolean, unreadMessages: number) =>
  loadOverview(studioId, userId, { id: projectId, stage, budgetCents }, { canSeeCosts, unreadMessages }),
);
