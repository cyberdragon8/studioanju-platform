import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { presentationDecisions, presentationSections, presentations, projects, projectTasks, roomSlots, slotOptions, supplierRequests, suppliers, taskLinks, users } from "@/lib/db/schema";
import { planningAttention } from "@/lib/planning/server";
import { tallyApprovals } from "@/lib/projects/next-step";
import { brisbaneDate, daysBetween, daysSinceDate } from "@/lib/weekly/week";
import { attentionOrder, type AttentionItem } from "./attention-items";
import { canUseTasks } from "./permissions";

// The daily Needs Attention list: overdue tasks, tasks due today, client approvals that have waited too long,
// things waiting on suppliers, goods at risk of arriving after installation and items to order soon. Built from records that already exist. Every query filters on the studio.
// A studio admin sees the whole studio. A designer sees their own tasks and the projects they run.

export type AttentionOptions = { now?: Date; /** Days a client can sit on a presentation before it is listed. */ approvalDays?: number; /** Days a supplier can leave a request unanswered before it is listed. */ supplierDays?: number; limit?: number };

const DAY = 24 * 60 * 60 * 1000;

export async function needsAttention(ctx: StudioContext, options: AttentionOptions = {}): Promise<AttentionItem[]> {
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  if (!canUseTasks(actor)) return [];
  const now = options.now ?? new Date();
  const approvalDays = options.approvalDays ?? 3;
  const supplierDays = options.supplierDays ?? 3;
  const studioId = ctx.studio.id;
  const today = brisbaneDate(now);
  const everyone = can(actor, "studio.manage_team");
  // The projects a designer runs: assigned to them, or made by them when nobody is assigned.
  const runsProject = everyone ? sql`true` : sql`coalesce(${projects.assignedTo}, ${projects.createdBy}) = ${ctx.user.id}`;
  const taskScope = everyone ? sql`true` : or(eq(projectTasks.ownerUserId, ctx.user.id), runsProject);

  const [due, waitingTasks, requests, shown] = await Promise.all([
    db
      .select({ id: projectTasks.id, title: projectTasks.title, dueDate: projectTasks.dueDate, owner: projectTasks.owner, assigneeName: users.name, projectId: projects.id, projectName: projects.name })
      .from(projectTasks)
      .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
      .leftJoin(users, eq(projectTasks.ownerUserId, users.id))
      .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.done, false), isNotNull(projectTasks.dueDate), lte(projectTasks.dueDate, today), taskScope))
      .orderBy(asc(projectTasks.dueDate))
      .limit(200),
    // Tasks marked Waiting that are about an order line: the studio is waiting on a supplier.
    db
      .selectDistinctOn([projectTasks.id], { id: projectTasks.id, title: projectTasks.title, label: taskLinks.label, updatedAt: projectTasks.updatedAt, projectId: projects.id, projectName: projects.name })
      .from(projectTasks)
      .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
      .innerJoin(taskLinks, and(eq(taskLinks.taskId, projectTasks.id), eq(taskLinks.studioId, studioId), eq(taskLinks.targetType, "order_line")))
      .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.done, false), eq(projectTasks.status, "waiting"), or(isNull(projectTasks.dueDate), sql`${projectTasks.dueDate} > ${today}`), taskScope))
      .limit(100),
    // Orders and stock checks sent to a supplier who has not replied.
    db
      .select({ id: supplierRequests.id, kind: supplierRequests.kind, poNumber: supplierRequests.poNumber, sentAt: supplierRequests.sentAt, supplierName: suppliers.name, projectId: projects.id, projectName: projects.name })
      .from(supplierRequests)
      .innerJoin(projects, and(eq(supplierRequests.projectId, projects.id), eq(projects.studioId, studioId)))
      .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
      .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.status, "sent"), isNotNull(supplierRequests.sentAt), lt(supplierRequests.sentAt, new Date(now.getTime() - supplierDays * DAY)), runsProject))
      .orderBy(asc(supplierRequests.sentAt))
      .limit(100),
    // Presentations the client has had for longer than the wait allowed.
    db
      .select({ id: presentations.id, title: presentations.title, publishedAt: presentations.publishedAt, projectId: projects.id, projectName: projects.name })
      .from(presentations)
      .innerJoin(projects, and(eq(presentations.projectId, projects.id), eq(projects.studioId, studioId)))
      .where(and(eq(presentations.studioId, studioId), eq(presentations.status, "published"), isNotNull(presentations.publishedAt), lt(presentations.publishedAt, new Date(now.getTime() - approvalDays * DAY)), notInArray(projects.stage, ["approved", "ordering", "complete"]), runsProject))
      .orderBy(asc(presentations.publishedAt))
      .limit(60),
  ]);

  // A presentation is still waiting when at least one of the items it shows has no answer from the client.
  const approvals: AttentionItem[] = [];
  if (shown.length) {
    const ids = shown.map((p) => p.id);
    const [sections, decisions] = await Promise.all([
      db
        .select({ id: presentationSections.id, presentationId: presentationSections.presentationId, roomId: presentationSections.roomId })
        .from(presentationSections)
        .where(and(eq(presentationSections.studioId, studioId), inArray(presentationSections.presentationId, ids), eq(presentationSections.kind, "items"))),
      db
        .select({ presentationId: presentationDecisions.presentationId, sectionId: presentationDecisions.sectionId, slotId: presentationDecisions.slotId, decision: presentationDecisions.decision, createdAt: presentationDecisions.createdAt })
        .from(presentationDecisions)
        .where(and(eq(presentationDecisions.studioId, studioId), inArray(presentationDecisions.presentationId, ids))),
    ]);
    const roomIds = [...new Set(sections.flatMap((s) => (s.roomId ? [s.roomId] : [])))];
    const selected = roomIds.length
      ? await db
          .select({ slotId: roomSlots.id, roomId: roomSlots.roomId })
          .from(roomSlots)
          .innerJoin(slotOptions, and(eq(slotOptions.slotId, roomSlots.id), eq(slotOptions.selected, true)))
          .where(and(eq(roomSlots.studioId, studioId), inArray(roomSlots.roomId, roomIds)))
      : [];
    for (const p of shown) {
      const items = sections.filter((s) => s.presentationId === p.id).flatMap((s) => selected.filter((slot) => slot.roomId === s.roomId).map((slot) => ({ presentationId: p.id, sectionId: s.id, slotId: slot.slotId })));
      const waiting = tallyApprovals(items, decisions.filter((d) => d.presentationId === p.id)).waiting;
      if (!waiting) continue;
      const days = daysBetween(p.publishedAt!, now);
      approvals.push({ id: `approval:${p.id}`, kind: "approval", title: `Waiting on the Client: ${p.title}`, detail: `${waiting === 1 ? "1 item has" : `${waiting} items have`} had no answer for ${days} days.`, projectName: p.projectName, href: `/projects/${p.projectId}/presentations/${p.id}`, days });
    }
  }

  const items: AttentionItem[] = [
    ...due.map((t): AttentionItem => {
      const days = daysSinceDate(t.dueDate!, now);
      const who = t.assigneeName ?? t.owner ?? "Nobody assigned";
      return { id: `task:${t.id}`, kind: days > 0 ? "overdue" : "today", title: t.title, detail: days > 0 ? `${who}. ${days === 1 ? "1 day" : `${days} days`} overdue.` : `${who}. Due today.`, projectName: t.projectName, href: `/projects/${t.projectId}/tasks/${t.id}`, days };
    }),
    ...approvals,
    ...requests.map((r): AttentionItem => {
      const days = daysBetween(r.sentAt!, now);
      return { id: `request:${r.id}`, kind: "supplier", title: `Waiting on ${r.supplierName}`, detail: `${r.kind === "order" ? `Order ${r.poNumber ?? ""}`.trim() : "A stock check"} was sent ${days} days ago with no reply.`, projectName: r.projectName, href: `/projects/${r.projectId}/orders/${r.id}`, days };
    }),
    ...waitingTasks.map((t): AttentionItem => {
      const days = daysBetween(t.updatedAt, now);
      return { id: `waiting:${t.id}`, kind: "supplier", title: t.title, detail: `Waiting on the supplier for ${t.label}.`, projectName: t.projectName, href: `/projects/${t.projectId}/tasks/${t.id}`, days };
    }),
  ];
  // Goods that will arrive after installation, and items to order soon, from lib/planning.
  items.push(...(await planningAttention(ctx, now)));
  return attentionOrder(items).slice(0, options.limit ?? 100);
}
