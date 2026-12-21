import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, lt, ne, sql, sum } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  emailMessages,
  invoices,
  payments,
  presentationDecisions,
  presentationSections,
  presentations,
  projectMeetings,
  projectMessages,
  projectTasks,
  supplierRequestLines,
  supplierRequests,
  suppliers,
  weeklySummaries,
} from "@/lib/db/schema";
import { loadProjectActivity } from "@/lib/projects/activity";
import { waitingSlotIds, type ApprovalItem } from "@/lib/projects/next-step";
import { loadSchedule } from "@/lib/selection/queries";
import { chaseActions, detectStuck, tidyActivity, type WeeklyContent, type WeeklyFacts } from "./facts";
import { weekLabel, weekRange } from "./week";

// Reads the facts for one project's weekly summary. Every query filters on the studio and the project.
// Nothing here involves a model: these are the figures the summary is allowed to state.

const DAY = 24 * 60 * 60 * 1000;
const n = (value: unknown) => Number(value ?? 0);

export async function gatherWeeklyFacts(studioId: string, project: { id: string; name: string }, weekStart: string, now: Date): Promise<WeeklyFacts> {
  const range = weekRange(weekStart);
  const from = range.from;
  // A week still under way is read up to now.
  const to = now < range.to ? now : range.to;
  const weekEnd = new Date(Date.parse(`${weekStart}T00:00:00Z`) + 7 * DAY).toISOString().slice(0, 10);
  const projectId = project.id;
  const inWeek = (column: PgColumn) => and(gte(column, from), lt(column, to));

  const [activity, messageRows, decisionRows, [requests], [replies], [raised], [paid], [tasksDone], [meetings], schedule, published, lastReply, unpaid, orders, problems, openTasks] = await Promise.all([
    // Money is never put into activity sentences, and links are not used here.
    loadProjectActivity(studioId, projectId, { limit: 40, canSeeCosts: false, from, to }),
    db
      .select({ fromStudio: projectMessages.fromStudio, total: count() })
      .from(projectMessages)
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId), inWeek(projectMessages.createdAt)))
      .groupBy(projectMessages.fromStudio),
    db
      .select({ decision: presentationDecisions.decision, total: count() })
      .from(presentationDecisions)
      .innerJoin(presentations, eq(presentationDecisions.presentationId, presentations.id))
      .where(and(eq(presentationDecisions.studioId, studioId), eq(presentations.studioId, studioId), eq(presentations.projectId, projectId), inWeek(presentationDecisions.createdAt)))
      .groupBy(presentationDecisions.decision),
    db
      .select({ total: count() })
      .from(supplierRequests)
      .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), isNotNull(supplierRequests.sentAt), inWeek(supplierRequests.sentAt))),
    db
      .select({ total: count() })
      .from(emailMessages)
      .innerJoin(supplierRequests, eq(emailMessages.requestId, supplierRequests.id))
      .where(and(eq(emailMessages.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), eq(emailMessages.direction, "in"), inWeek(emailMessages.createdAt))),
    db
      .select({ total: count() })
      .from(invoices)
      .where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId), inWeek(invoices.createdAt))),
    db
      .select({ total: count(), cents: sum(payments.amountCents) })
      .from(payments)
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .where(and(eq(payments.studioId, studioId), eq(invoices.studioId, studioId), eq(invoices.projectId, projectId), gte(payments.paidOn, weekStart), lt(payments.paidOn, weekEnd))),
    db
      .select({ total: count() })
      .from(projectTasks)
      .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.done, true), isNotNull(projectTasks.doneAt), inWeek(projectTasks.doneAt))),
    db
      .select({ total: count() })
      .from(projectMeetings)
      .where(and(eq(projectMeetings.studioId, studioId), eq(projectMeetings.projectId, projectId), inWeek(projectMeetings.heldAt))),

    loadSchedule(studioId, projectId),
    db
      .select({ id: presentations.id, title: presentations.title, publishedAt: presentations.publishedAt })
      .from(presentations)
      .where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, projectId), eq(presentations.status, "published"), isNotNull(presentations.publishedAt))),
    db
      .select({ at: projectMessages.createdAt })
      .from(projectMessages)
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId), eq(projectMessages.fromStudio, true)))
      .orderBy(desc(projectMessages.createdAt))
      .limit(1),
    db
      .select({ id: invoices.id, title: invoices.title, dueDate: invoices.dueDate, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents })
      .from(invoices)
      .where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId), inArray(invoices.status, ["in_xero", "part_paid"]))),
    db
      .select({
        requestId: supplierRequests.id,
        supplierName: suppliers.name,
        poNumber: supplierRequests.poNumber,
        sentAt: supplierRequests.sentAt,
        leadTimeDays: suppliers.leadTimeDays,
        undelivered: sql<number>`(select count(*) from ${supplierRequestLines} l where l.request_id = ${supplierRequests.id} and l.status <> 'delivered')`,
      })
      .from(supplierRequests)
      .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
      .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), eq(supplierRequests.kind, "order"), inArray(supplierRequests.status, ["sent", "replied"]), isNotNull(supplierRequests.sentAt))),
    db
      .select({ requestId: supplierRequests.id, supplierName: suppliers.name, productName: supplierRequestLines.productName, status: supplierRequestLines.status })
      .from(supplierRequestLines)
      .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
      .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
      .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), inArray(supplierRequestLines.status, ["backordered", "unavailable"]), ne(supplierRequests.status, "closed")))
      .limit(20),
    db
      .select({ id: projectTasks.id, title: projectTasks.title, dueDate: projectTasks.dueDate })
      .from(projectTasks)
      .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.done, false)))
      .orderBy(asc(projectTasks.dueDate)),
  ]);

  // Client messages since the studio last wrote in the thread.
  const since = lastReply[0]?.at ?? null;
  const [waitingMessages] = await db
    .select({ total: count(), oldest: sql<Date | string | null>`min(${projectMessages.createdAt})` })
    .from(projectMessages)
    .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId), eq(projectMessages.fromStudio, false), since ? gt(projectMessages.createdAt, since) : undefined));

  // What the client has not answered, presentation by presentation. An items section shows the room's selected
  // products, so those are what the client is asked about.
  const publishedIds = published.map((p) => p.id);
  const [sections, decisions] = publishedIds.length
    ? await Promise.all([
        db
          .select({ id: presentationSections.id, presentationId: presentationSections.presentationId, roomId: presentationSections.roomId })
          .from(presentationSections)
          .where(and(eq(presentationSections.studioId, studioId), inArray(presentationSections.presentationId, publishedIds), eq(presentationSections.kind, "items"))),
        db
          .select({ presentationId: presentationDecisions.presentationId, sectionId: presentationDecisions.sectionId, slotId: presentationDecisions.slotId, decision: presentationDecisions.decision, createdAt: presentationDecisions.createdAt })
          .from(presentationDecisions)
          .where(and(eq(presentationDecisions.studioId, studioId), inArray(presentationDecisions.presentationId, publishedIds))),
      ])
    : [[], []];
  const waitingFor = (presentationId: string) => {
    const items: ApprovalItem[] = sections
      .filter((s) => s.presentationId === presentationId)
      .flatMap((s) => (schedule.rooms.find((r) => r.id === s.roomId)?.slots ?? []).filter((slot) => slot.options.some((o) => o.selected)).map((slot) => ({ presentationId, sectionId: s.id, slotId: slot.id })));
    return waitingSlotIds(items, decisions.filter((d) => d.presentationId === presentationId)).length;
  };

  const open = {
    itemsToChoose: schedule.rooms.reduce((total, r) => total + r.slots.filter((s) => !s.options.some((o) => o.selected)).length, 0),
    openTasks: openTasks.length,
  };
  const stuck = detectStuck({
    projectId,
    now,
    presentations: published.map((p) => ({ id: p.id, title: p.title, publishedAt: p.publishedAt!, waiting: waitingFor(p.id) })),
    unanswered: n(waitingMessages?.total) > 0 && waitingMessages?.oldest ? { count: n(waitingMessages.total), oldestAt: new Date(waitingMessages.oldest) } : null,
    invoices: unpaid.map((i) => ({ id: i.id, title: i.title, dueDate: i.dueDate, outstandingCents: i.totalCents - i.amountPaidCents })),
    orders: orders.map((o) => ({ requestId: o.requestId, supplierName: o.supplierName, poNumber: o.poNumber, sentAt: o.sentAt!, leadTimeDays: o.leadTimeDays, undelivered: n(o.undelivered) })),
    supplyProblems: problems.map((p) => ({ requestId: p.requestId, supplierName: p.supplierName, productName: p.productName, status: p.status as "backordered" | "unavailable" })),
    tasks: openTasks,
  });

  return {
    projectName: project.name,
    weekStart,
    weekLabel: weekLabel(weekStart),
    asOf: now.toISOString(),
    moved: {
      activity: tidyActivity(activity.items.map((item) => item.text)).slice(0, 10),
      activityCount: activity.items.length,
      clientMessages: n(messageRows.find((r) => !r.fromStudio)?.total),
      studioMessages: n(messageRows.find((r) => r.fromStudio)?.total),
      approvals: n(decisionRows.find((r) => r.decision === "approved")?.total),
      declines: n(decisionRows.find((r) => r.decision === "declined")?.total),
      ordersSent: n(requests?.total),
      supplierReplies: n(replies?.total),
      invoicesRaised: n(raised?.total),
      paymentsReceived: n(paid?.total),
      paymentsCents: n(paid?.cents),
      tasksDone: n(tasksDone?.total),
      meetings: n(meetings?.total),
    },
    stuck,
    chase: chaseActions(projectId, stuck, open),
    open,
  };
}

export type StoredSummary = { id: string; weekStart: string; facts: WeeklyFacts; content: WeeklyContent; trigger: string; updatedAt: Date };

/** A project's summaries, newest week first. */
export async function listWeeklySummaries(studioId: string, projectId: string, limit = 12): Promise<StoredSummary[]> {
  const rows = await db
    .select()
    .from(weeklySummaries)
    .where(and(eq(weeklySummaries.studioId, studioId), eq(weeklySummaries.projectId, projectId)))
    .orderBy(desc(weeklySummaries.weekStart))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, weekStart: r.weekStart, facts: r.facts as WeeklyFacts, content: r.content as WeeklyContent, trigger: r.trigger, updatedAt: r.updatedAt }));
}

export async function saveWeeklySummary(studioId: string, projectId: string, weekStart: string, facts: WeeklyFacts, content: WeeklyContent, by: { trigger: "cron" | "manual"; userId: string | null }) {
  await db
    .insert(weeklySummaries)
    .values({ studioId, projectId, weekStart, facts, content, trigger: by.trigger, generatedBy: by.userId })
    .onConflictDoUpdate({ target: [weeklySummaries.projectId, weeklySummaries.weekStart], set: { facts, content, trigger: by.trigger, generatedBy: by.userId, updatedAt: new Date() } });
}
