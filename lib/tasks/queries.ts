import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  calendarEvents,
  invoices,
  mailThreads,
  presentations,
  projectMeetings,
  projectPhases,
  projects,
  projectTasks,
  rooms,
  roomSlots,
  supplierRequestLines,
  supplierRequests,
  suppliers,
  taskActivity,
  taskAttachments,
  taskComments,
  taskLinks,
  taskSubtasks,
  users,
} from "@/lib/db/schema";
import { isPhase, stagesForPhase } from "@/lib/projects/steps";
import { stages } from "@/lib/validation/projects";
import { brisbaneDate } from "@/lib/weekly/week";
import { effectiveStatus, isLinkType, isPriority, linkHref, type LinkChip, type LinkType, type PhaseView, type TaskStatus, type TaskView } from "./model";
import { safeError } from "@/lib/log/safe-error";

// A project's tasks and phases. Every query takes the studio id first and filters on it.

/** Open tasks first, soonest due first with undated ones last, then finished tasks newest first. */
export function listTasks(studioId: string, projectId: string) {
  return db
    .select()
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId)))
    .orderBy(asc(projectTasks.done), sql`${projectTasks.dueDate} asc nulls last`, desc(projectTasks.doneAt), asc(projectTasks.createdAt));
}

export async function getTask(studioId: string, taskId: string) {
  const rows = await db
    .select()
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.id, taskId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function countOpenTasks(studioId: string, projectId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.done, false)));
  return Number(row?.n ?? 0);
}

/** Matches an owner written as text to a team member by full name or first name, when exactly one fits. */
export function matchOwner(owner: string, team: { id: string; name: string }[]): string | null {
  const wanted = owner.trim().toLowerCase();
  if (!wanted) return null;
  const full = team.filter((t) => t.name.trim().toLowerCase() === wanted);
  if (full.length === 1) return full[0].id;
  const first = team.filter((t) => t.name.trim().toLowerCase().split(/\s+/)[0] === wanted);
  return first.length === 1 ? first[0].id : null;
}

// ----- Phases -----

/**
 * Makes sure a project has a phase for each stage. They are made the first time they are needed and never
 * twice: the database allows one phase per stage per project, so two people opening the tab together is safe.
 */
export async function ensurePhases(studioId: string, projectId: string) {
  const existing = await db
    .select({ stage: projectPhases.stage })
    .from(projectPhases)
    .where(and(eq(projectPhases.studioId, studioId), eq(projectPhases.projectId, projectId), isNotNull(projectPhases.stage)));
  const have = new Set(existing.map((p) => p.stage));
  const missing = stages.map((s, i) => ({ studioId, projectId, name: s.label, stage: s.value as string, sortOrder: i * 10 })).filter((p) => !have.has(p.stage));
  if (missing.length) await db.insert(projectPhases).values(missing).onConflictDoNothing();
}

export function phaseRows(studioId: string, projectId: string) {
  return db
    .select()
    .from(projectPhases)
    .where(and(eq(projectPhases.studioId, studioId), eq(projectPhases.projectId, projectId)))
    .orderBy(asc(projectPhases.sortOrder), asc(projectPhases.createdAt));
}

/** A project's phases in order, with the one for its current stage marked. */
export async function listPhases(studioId: string, project: { id: string; stage: string }): Promise<PhaseView[]> {
  await ensurePhases(studioId, project.id);
  const rows = await phaseRows(studioId, project.id);
  return rows.map((p) => ({ id: p.id, name: p.name, stage: p.stage, plannedStart: p.plannedStart, plannedEnd: p.plannedEnd, sortOrder: p.sortOrder, current: p.stage === project.stage }));
}

export async function getPhase(studioId: string, phaseId: string) {
  const rows = await db
    .select()
    .from(projectPhases)
    .where(and(eq(projectPhases.studioId, studioId), eq(projectPhases.id, phaseId)))
    .limit(1);
  return rows[0] ?? null;
}

// ----- Tasks as the screens show them -----

type Joined = { task: typeof projectTasks.$inferSelect; projectName: string; assigneeName: string | null; phaseName: string | null };

function joined(studioId: string, where: (SQL | undefined)[], limit = 2000): Promise<Joined[]> {
  return db
    .select({ task: projectTasks, projectName: projects.name, assigneeName: users.name, phaseName: projectPhases.name })
    .from(projectTasks)
    .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
    .leftJoin(users, eq(projectTasks.ownerUserId, users.id))
    .leftJoin(projectPhases, and(eq(projectTasks.phaseId, projectPhases.id), eq(projectPhases.studioId, studioId)))
    .where(and(eq(projectTasks.studioId, studioId), ...where))
    .orderBy(sql`${projectTasks.dueDate} asc nulls last`, asc(projectTasks.createdAt))
    .limit(limit);
}

/** The chips for the records a set of tasks are linked to. An order line's chip opens its order. */
async function linkChips(studioId: string, projectOf: Map<string, string>): Promise<Map<string, LinkChip[]>> {
  const out = new Map<string, LinkChip[]>();
  const taskIds = [...projectOf.keys()];
  if (!taskIds.length) return out;
  const rows = await db
    .select({ id: taskLinks.id, taskId: taskLinks.taskId, type: taskLinks.targetType, targetId: taskLinks.targetId, label: taskLinks.label, orderId: supplierRequestLines.requestId })
    .from(taskLinks)
    .leftJoin(supplierRequestLines, and(eq(taskLinks.targetType, "order_line"), eq(supplierRequestLines.id, taskLinks.targetId), eq(supplierRequestLines.studioId, studioId)))
    .where(and(eq(taskLinks.studioId, studioId), inArray(taskLinks.taskId, taskIds)))
    .orderBy(asc(taskLinks.createdAt));
  for (const row of rows) {
    if (!isLinkType(row.type)) continue;
    out.set(row.taskId, [...(out.get(row.taskId) ?? []), { id: row.id, type: row.type, label: row.label, href: linkHref(projectOf.get(row.taskId)!, row.type, row.targetId, row.orderId) }]);
  }
  return out;
}

async function toViews(studioId: string, rows: Joined[]): Promise<TaskView[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.task.id);
  const [subs, chips] = await Promise.all([
    db
      .select({ taskId: taskSubtasks.taskId, total: count(), done: sql<number>`count(*) filter (where ${taskSubtasks.done})` })
      .from(taskSubtasks)
      .where(and(eq(taskSubtasks.studioId, studioId), inArray(taskSubtasks.taskId, ids)))
      .groupBy(taskSubtasks.taskId),
    linkChips(studioId, new Map(rows.map((r) => [r.task.id, r.task.projectId]))),
  ]);
  const progress = new Map(subs.map((s) => [s.taskId, s]));
  return rows.map(({ task, projectName, assigneeName, phaseName }) => ({
    id: task.id,
    projectId: task.projectId,
    projectName,
    title: task.title,
    notes: task.notes,
    status: effectiveStatus(task),
    priority: isPriority(task.priority) ? task.priority : "normal",
    assigneeId: task.ownerUserId,
    owner: task.ownerUserId ? (assigneeName ?? task.owner) : task.owner,
    startDate: task.startDate,
    dueDate: task.dueDate,
    phaseId: task.phaseId,
    phaseName,
    tags: Array.isArray(task.tags) ? task.tags : [],
    dependsOnId: task.dependsOnId,
    sortOrder: task.sortOrder,
    subtasksDone: Number(progress.get(task.id)?.done ?? 0),
    subtasksTotal: Number(progress.get(task.id)?.total ?? 0),
    links: chips.get(task.id) ?? [],
    fromMeeting: task.source === "meeting",
    createdAt: task.createdAt.toISOString(),
  }));
}

/** Everything the project Tasks tab shows: the phases and every task. */
export async function loadProjectTasks(studioId: string, project: { id: string; stage: string }): Promise<{ phases: PhaseView[]; tasks: TaskView[] }> {
  const [phases, rows] = await Promise.all([listPhases(studioId, project), joined(studioId, [eq(projectTasks.projectId, project.id)])]);
  return { phases, tasks: await toViews(studioId, rows) };
}

/** One person's open tasks across every project in the studio. */
export async function loadMyTasks(studioId: string, userId: string): Promise<TaskView[]> {
  return toViews(studioId, await joined(studioId, [eq(projectTasks.ownerUserId, userId), eq(projectTasks.done, false)], 500));
}

/** The stored stages whose phases a step covers. A stored stage from an older link covers just itself. */
const phaseStages = (value: string): string[] => (isPhase(value) ? stagesForPhase[value] : [value]);

export type StudioTaskFilter = { userId?: string | null; projectId?: string | null; phase?: string | null; status?: TaskStatus | null };

/**
 * Everyone's tasks, for Studio Tasks. phase is one of the six steps, such as "design" (the Concept and Selection
 * phases), a stored stage from an older link, or "custom" for the studio's own phases. With no status chosen only open tasks are listed.
 */
export async function loadStudioTasks(studioId: string, filter: StudioTaskFilter = {}): Promise<TaskView[]> {
  const where: (SQL | undefined)[] = [
    filter.userId === "none" ? isNull(projectTasks.ownerUserId) : filter.userId ? eq(projectTasks.ownerUserId, filter.userId) : undefined,
    filter.projectId ? eq(projectTasks.projectId, filter.projectId) : undefined,
    filter.phase === "custom" ? and(isNotNull(projectTasks.phaseId), isNull(projectPhases.stage)) : filter.phase ? inArray(projectPhases.stage, phaseStages(filter.phase)) : undefined,
    filter.status === "done" ? eq(projectTasks.done, true) : filter.status ? and(eq(projectTasks.done, false), filter.status === "todo" ? sql`${projectTasks.status} not in ('in_progress', 'waiting')` : eq(projectTasks.status, filter.status)) : eq(projectTasks.done, false),
  ];
  return toViews(studioId, await joined(studioId, where, 1000));
}

/** Every open task in the studio with just what the workload strip counts. */
export function openTaskLoad(studioId: string) {
  return db
    .select({ assigneeId: projectTasks.ownerUserId, dueDate: projectTasks.dueDate })
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.done, false), isNotNull(projectTasks.ownerUserId)));
}

export type TaskDetail = {
  task: TaskView;
  subtasks: { id: string; title: string; done: boolean }[];
  attachments: { id: string; filename: string; sizeBytes: number; uploadedAt: Date }[];
  comments: { id: string; authorId: string | null; authorName: string; body: string; createdAt: Date }[];
  activity: { id: string; userName: string; detail: string; createdAt: Date }[];
};

export async function loadTaskDetail(studioId: string, projectId: string, taskId: string): Promise<TaskDetail | null> {
  const rows = await joined(studioId, [eq(projectTasks.id, taskId), eq(projectTasks.projectId, projectId)], 1);
  if (!rows.length) return null;
  const [[task], subtasks, attachments, comments, activity] = await Promise.all([
    toViews(studioId, rows),
    db.select({ id: taskSubtasks.id, title: taskSubtasks.title, done: taskSubtasks.done }).from(taskSubtasks).where(and(eq(taskSubtasks.studioId, studioId), eq(taskSubtasks.taskId, taskId))).orderBy(asc(taskSubtasks.sortOrder), asc(taskSubtasks.createdAt)),
    db.select({ id: taskAttachments.id, filename: taskAttachments.filename, sizeBytes: taskAttachments.sizeBytes, uploadedAt: taskAttachments.createdAt }).from(taskAttachments).where(and(eq(taskAttachments.studioId, studioId), eq(taskAttachments.taskId, taskId))).orderBy(asc(taskAttachments.createdAt)),
    db.select({ id: taskComments.id, authorId: taskComments.authorId, authorName: taskComments.authorName, body: taskComments.body, createdAt: taskComments.createdAt }).from(taskComments).where(and(eq(taskComments.studioId, studioId), eq(taskComments.taskId, taskId))).orderBy(asc(taskComments.createdAt)),
    db.select({ id: taskActivity.id, userName: taskActivity.userName, detail: taskActivity.detail, createdAt: taskActivity.createdAt }).from(taskActivity).where(and(eq(taskActivity.studioId, studioId), eq(taskActivity.taskId, taskId))).orderBy(desc(taskActivity.createdAt)).limit(100),
  ]);
  return { task, subtasks, attachments, comments, activity };
}

/** Records who changed what on a task. Never stops the change itself: a missed history line is not worth losing the edit. */
export async function logTaskActivity(entry: { studioId: string; projectId: string; taskId: string; user: { id: string; name: string }; action: string; detail: string }) {
  try {
    await db.insert(taskActivity).values({ studioId: entry.studioId, projectId: entry.projectId, taskId: entry.taskId, userId: entry.user.id, userName: entry.user.name, action: entry.action, detail: entry.detail.slice(0, 500) });
  } catch (error) {
    console.error("Task history could not be saved", safeError(error));
  }
}

// ----- Records a task can be linked to -----

export type LinkOption = { id: string; label: string };

const orderLineLabel = (line: { productName: string; supplierName: string; poNumber: string | null }) => `${line.productName}, ${line.supplierName}${line.poNumber ? `, order ${line.poNumber}` : ""}`;

/** Everything on a project a task can be linked to, grouped by kind, for the picker. */
export async function linkOptions(studioId: string, projectId: string): Promise<Record<LinkType, LinkOption[]>> {
  const [lines, slots, roomRows, invoiceRows, meetings, threads] = await Promise.all([
    db
      .select({ id: supplierRequestLines.id, productName: supplierRequestLines.productName, supplierName: suppliers.name, poNumber: supplierRequests.poNumber })
      .from(supplierRequestLines)
      .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
      .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
      .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), eq(supplierRequests.kind, "order")))
      .orderBy(desc(supplierRequests.createdAt))
      .limit(300),
    db
      .select({ id: roomSlots.id, name: roomSlots.name, roomName: rooms.name })
      .from(roomSlots)
      .innerJoin(rooms, eq(roomSlots.roomId, rooms.id))
      .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId)))
      .orderBy(asc(rooms.sortOrder), asc(roomSlots.name))
      .limit(500),
    db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))).orderBy(asc(rooms.sortOrder)),
    db.select({ id: invoices.id, title: invoices.title, number: invoices.xeroNumber }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId), ne(invoices.status, "voided"))).orderBy(desc(invoices.issueDate)).limit(100),
    db.select({ id: projectMeetings.id, title: projectMeetings.title }).from(projectMeetings).where(and(eq(projectMeetings.studioId, studioId), eq(projectMeetings.projectId, projectId))).orderBy(desc(projectMeetings.heldAt)).limit(100),
    db.select({ id: mailThreads.id, subject: mailThreads.subject }).from(mailThreads).where(and(eq(mailThreads.studioId, studioId), eq(mailThreads.projectId, projectId))).orderBy(desc(mailThreads.lastMessageAt)).limit(100),
  ]);
  return {
    order_line: lines.map((l) => ({ id: l.id, label: orderLineLabel(l) })),
    selection_item: slots.map((s) => ({ id: s.id, label: `${s.name} in ${s.roomName}` })),
    room: roomRows.map((r) => ({ id: r.id, label: r.name })),
    invoice: invoiceRows.map((i) => ({ id: i.id, label: i.number ? `${i.number}, ${i.title}` : i.title })),
    meeting: meetings.map((m) => ({ id: m.id, label: m.title })),
    mail_thread: threads.map((t) => ({ id: t.id, label: t.subject })),
  };
}

/** The name of one record a task is being linked to, or null when it is not on this studio's project. */
export async function linkTargetLabel(studioId: string, projectId: string, type: LinkType, targetId: string): Promise<string | null> {
  const options = await linkOptions(studioId, projectId);
  return options[type].find((o) => o.id === targetId)?.label ?? null;
}

// ----- Dates already on the project, shown read only on the timeline -----

export type Milestone = { key: string; date: string; label: string; kind: "target" | "presentation" | "delivery" | "install" };

export async function projectMilestones(studioId: string, project: { id: string; targetDate: string | null }): Promise<Milestone[]> {
  const [shown, events] = await Promise.all([
    db
      .select({ id: presentations.id, title: presentations.title, publishedAt: presentations.publishedAt })
      .from(presentations)
      .where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, project.id), eq(presentations.status, "published"), isNotNull(presentations.publishedAt))),
    db
      .select({ id: calendarEvents.id, kind: calendarEvents.kind, title: calendarEvents.title, date: calendarEvents.eventDate })
      .from(calendarEvents)
      .where(and(eq(calendarEvents.studioId, studioId), eq(calendarEvents.projectId, project.id), inArray(calendarEvents.kind, ["delivery", "install"]), ne(calendarEvents.status, "cancelled"))),
  ]);
  const out: Milestone[] = [
    ...(project.targetDate ? [{ key: "target", date: project.targetDate, label: "Target Completion", kind: "target" as const }] : []),
    ...shown.map((p) => ({ key: `presentation:${p.id}`, date: brisbaneDate(p.publishedAt!), label: `Presentation: ${p.title}`, kind: "presentation" as const })),
    ...events.map((e) => ({ key: `event:${e.id}`, date: e.date, label: `${e.kind === "install" ? "Install Day" : "Delivery"}: ${e.title}`, kind: e.kind === "install" ? ("install" as const) : ("delivery" as const) })),
  ];
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

/** The studio's projects by name, for pickers. */
export function projectChoices(studioId: string) {
  return db.select({ id: projects.id, name: projects.name, stage: projects.stage }).from(projects).where(eq(projects.studioId, studioId)).orderBy(asc(projects.name));
}

/** Open tasks with a due date, for the calendar and its feed. */
export function datedOpenTasks(studioId: string, projectId?: string) {
  return db
    .select({ id: projectTasks.id, projectId: projectTasks.projectId, title: projectTasks.title, dueDate: projectTasks.dueDate, owner: projectTasks.owner, assigneeName: users.name, status: projectTasks.status })
    .from(projectTasks)
    .leftJoin(users, eq(projectTasks.ownerUserId, users.id))
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.done, false), isNotNull(projectTasks.dueDate), projectId ? eq(projectTasks.projectId, projectId) : undefined))
    .orderBy(asc(projectTasks.dueDate))
    .limit(2000);
}
