import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { cache } from "react";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import {
  calendarEvents,
  lineDeliveries,
  lineEtaChanges,
  planningSettings,
  presentationDecisions,
  productVariants,
  products,
  projectPhases,
  projects,
  projectTasks,
  rooms,
  roomSlots,
  slotOptions,
  supplierRequestLines,
  supplierRequests,
  suppliers,
  taskActivity,
  taskTemplates,
} from "@/lib/db/schema";
import { formatDate } from "@/lib/format";
import type { AttentionItem } from "@/lib/tasks/attention-items";
import { ensurePhases, phaseRows } from "@/lib/tasks/queries";
import { diffDays } from "@/lib/tasks/model";
import { phaseKey, STANDARD_TEMPLATE_KEY, standardResidentialTemplate } from "@/lib/tasks/templates";
import { templateContentSchema, type TemplateContent } from "@/lib/validation/tasks";
import { brisbaneDate } from "@/lib/weekly/week";
import {
  approvalShift,
  DEFAULT_LEAD_TIME_DAYS,
  expectedDelivery,
  itemOrderBys,
  leadTimeFor,
  milestoneTitles,
  orderByDate,
  orderSoon,
  planFromTemplate,
  planningRisks,
  projectStatus,
  type Deadline,
  type InstallSource,
  type MilestoneKey,
  type PlanInput,
  type PlanItem,
  type PlanLine,
  type Risk,
} from "./rules";
import { safeError } from "@/lib/log/safe-error";

// The database side of planning: the studio's default lead time, each project's installation day, order by dates,
// expected deliveries and what is at risk. Every query filters on the studio. Every date that moves is written to the
// audit log with the project's id, so it shows in the project's activity. Nothing here ever moves a date silently.

const log = (studioId: string, userId: string | null, action: string, projectId: string, meta: Record<string, unknown>) => audit({ studioId, userId, action, targetType: "project", targetId: projectId, meta: { projectId, ...meta } });

// ----- Settings -----

export async function getPlanningSettings(studioId: string): Promise<{ defaultLeadTimeDays: number; defaultTemplateId: string | null }> {
  const [row] = await db.select({ defaultLeadTimeDays: planningSettings.defaultLeadTimeDays, defaultTemplateId: planningSettings.defaultTemplateId }).from(planningSettings).where(eq(planningSettings.studioId, studioId)).limit(1);
  return { defaultLeadTimeDays: row?.defaultLeadTimeDays ?? DEFAULT_LEAD_TIME_DAYS, defaultTemplateId: row?.defaultTemplateId ?? null };
}

/** Which of these templates is the studio's default: the one chosen, or the Standard Residential Project. */
export async function defaultTemplateIdFor(studioId: string, templates: { id: string; standard: boolean }[]): Promise<string | null> {
  const { defaultTemplateId } = await getPlanningSettings(studioId);
  return templates.find((t) => t.id === defaultTemplateId)?.id ?? templates.find((t) => t.standard)?.id ?? null;
}

/** Makes a template the studio's default: the one projects are planned from. */
export async function setDefaultTemplate(studioId: string, userId: string, templateId: string) {
  const values = { defaultTemplateId: templateId, updatedBy: userId, updatedAt: new Date() };
  await db.insert(planningSettings).values({ studioId, ...values }).onConflictDoUpdate({ target: planningSettings.studioId, set: values });
}

export async function savePlanningSettings(studioId: string, userId: string, defaultLeadTimeDays: number) {
  const values = { defaultLeadTimeDays, updatedBy: userId, updatedAt: new Date() };
  await db.insert(planningSettings).values({ studioId, ...values }).onConflictDoUpdate({ target: planningSettings.studioId, set: values });
  await audit({ studioId, userId, action: "studio.planning_settings_saved", targetType: "studio", targetId: studioId, meta: { defaultLeadTimeDays } });
}

// ----- Installation days -----

export type InstallDay = { date: string; source: InstallSource };

/**
 * Each project's installation day: its Installation milestone, or failing that its first install day on the
 * calendar, or failing that its target completion date.
 */
export async function installDays(studioId: string, projectIds: string[]): Promise<Map<string, InstallDay>> {
  const out = new Map<string, InstallDay>();
  if (!projectIds.length) return out;
  const [milestones, events, targets] = await Promise.all([
    db
      .select({ projectId: projectTasks.projectId, date: projectTasks.dueDate })
      .from(projectTasks)
      .where(and(eq(projectTasks.studioId, studioId), inArray(projectTasks.projectId, projectIds), eq(projectTasks.milestone, "installation"), isNotNull(projectTasks.dueDate))),
    db
      .select({ projectId: calendarEvents.projectId, date: sql<string>`min(${calendarEvents.eventDate})` })
      .from(calendarEvents)
      .where(and(eq(calendarEvents.studioId, studioId), inArray(calendarEvents.projectId, projectIds), eq(calendarEvents.kind, "install"), ne(calendarEvents.status, "cancelled")))
      .groupBy(calendarEvents.projectId),
    db.select({ projectId: projects.id, date: projects.targetDate }).from(projects).where(and(eq(projects.studioId, studioId), inArray(projects.id, projectIds), isNotNull(projects.targetDate))),
  ]);
  for (const t of targets) if (t.date) out.set(t.projectId, { date: t.date, source: "target" });
  for (const e of events) if (e.date) out.set(e.projectId, { date: e.date, source: "event" });
  for (const m of milestones) if (m.date) out.set(m.projectId, { date: m.date, source: "milestone" });
  return out;
}

// ----- What each project's plan is worked out from -----

export type ProjectPlan = { projectId: string; projectName: string; targetDate: string | null; install: InstallDay | null; input: PlanInput };

async function loadPlans(studioId: string, projectIds: string[], today: string): Promise<ProjectPlan[]> {
  if (!projectIds.length) return [];
  const [projectRows, install, settings, chosen, lineRows] = await Promise.all([
    db.select({ id: projects.id, name: projects.name, targetDate: projects.targetDate }).from(projects).where(and(eq(projects.studioId, studioId), inArray(projects.id, projectIds))),
    installDays(studioId, projectIds),
    getPlanningSettings(studioId),
    // Every chosen product, with its supplier's lead time.
    db
      .select({ id: roomSlots.id, projectId: roomSlots.projectId, name: roomSlots.name, shiftDays: roomSlots.orderByShiftDays, roomName: rooms.name, productName: products.name, leadTimeDays: suppliers.leadTimeDays })
      .from(roomSlots)
      .innerJoin(rooms, and(eq(roomSlots.roomId, rooms.id), eq(rooms.studioId, studioId)))
      .innerJoin(slotOptions, and(eq(slotOptions.slotId, roomSlots.id), eq(slotOptions.selected, true), eq(slotOptions.studioId, studioId)))
      .innerJoin(productVariants, eq(slotOptions.variantId, productVariants.id))
      .innerJoin(products, eq(productVariants.productId, products.id))
      .innerJoin(suppliers, and(eq(products.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
      .where(and(eq(roomSlots.studioId, studioId), inArray(roomSlots.projectId, projectIds))),
    // Lines on purchase orders that have gone to the supplier, with their expected delivery.
    db
      .select({ id: supplierRequestLines.id, requestId: supplierRequests.id, projectId: supplierRequests.projectId, slotId: supplierRequestLines.slotId, productName: supplierRequestLines.productName, status: supplierRequestLines.status, expectedDeliveryDate: lineDeliveries.expectedDeliveryDate })
      .from(supplierRequestLines)
      .innerJoin(supplierRequests, and(eq(supplierRequestLines.requestId, supplierRequests.id), eq(supplierRequests.studioId, studioId)))
      .leftJoin(lineDeliveries, and(eq(lineDeliveries.lineId, supplierRequestLines.id), eq(lineDeliveries.studioId, studioId)))
      .where(and(eq(supplierRequestLines.studioId, studioId), inArray(supplierRequests.projectId, projectIds), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"), inArray(supplierRequestLines.status, ["ordered", "backordered", "delivered"]))),
  ]);
  const ordered = new Set(lineRows.flatMap((l) => (l.slotId ? [l.slotId] : [])));
  return projectRows.map((p) => {
    const items: PlanItem[] = chosen.filter((c) => c.projectId === p.id).map((c) => ({ id: c.id, name: c.name, roomName: c.roomName, productName: c.productName, leadTimeDays: c.leadTimeDays, shiftDays: c.shiftDays, ordered: ordered.has(c.id) }));
    const lines: PlanLine[] = lineRows.filter((l) => l.projectId === p.id).map((l) => ({ id: l.id, requestId: l.requestId, slotId: l.slotId, productName: l.productName, expectedDeliveryDate: l.expectedDeliveryDate, delivered: l.status === "delivered" }));
    const day = install.get(p.id) ?? null;
    return { projectId: p.id, projectName: p.name, targetDate: p.targetDate, install: day, input: { installDate: day?.date ?? null, defaultLeadDays: settings.defaultLeadTimeDays, today, items, lines } };
  });
}

export type ProjectPlanning = ProjectPlan & { risks: Risk[]; status: ReturnType<typeof projectStatus>; orderBys: ReturnType<typeof itemOrderBys> };

/** One project's plan: its installation day, order by dates, what is at risk, and the status line with the next deadlines. */
export async function projectPlanning(studioId: string, projectId: string, today: string): Promise<ProjectPlanning | null> {
  const [plan] = await loadPlans(studioId, [projectId], today);
  if (!plan) return null;
  const openTasks = await db
    .select({ id: projectTasks.id, title: projectTasks.title, dueDate: projectTasks.dueDate, milestone: projectTasks.milestone })
    .from(projectTasks)
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.done, false), isNotNull(projectTasks.dueDate)))
    .orderBy(asc(projectTasks.dueDate))
    .limit(200);
  const risks = planningRisks(plan.input);
  const orderBys = itemOrderBys(plan.input);
  const deadlines: Deadline[] = [
    ...openTasks.map((t) => ({ key: `task:${t.id}`, date: t.dueDate!, label: t.title, kind: t.milestone ? ("milestone" as const) : ("task" as const) })),
    ...orderBys.map((o) => ({ key: `order:${o.item.id}`, date: o.date, label: `Order ${o.item.name}`, kind: "order_by" as const })),
  ];
  // An installation day that comes from the calendar or the target date is a deadline too.
  if (plan.install && plan.install.source !== "milestone") deadlines.push({ key: "install", date: plan.install.date, label: plan.install.source === "event" ? "Install Day" : "Target Completion", kind: "milestone" });
  if (plan.targetDate && !openTasks.some((t) => t.milestone === "target_completion") && plan.install?.source !== "target") deadlines.push({ key: "target", date: plan.targetDate, label: "Target Completion", kind: "milestone" });
  return { ...plan, risks, orderBys, status: projectStatus({ installDate: plan.input.installDate, risks, deadlines, today }) };
}

/** projectPlanning once per request, so the overview's status line and its Needs Attention card share one read. */
export const projectPlanningOnce = cache((studioId: string, projectId: string, today: string) => projectPlanning(studioId, projectId, today));

/** Order by dates for a project's schedule items, by item id, as the Tasks tab lists them. */
export async function scheduleOrderBys(studioId: string, projectId: string, today: string) {
  const [plan] = await loadPlans(studioId, [projectId], today);
  return plan ? { install: plan.install, orderBys: itemOrderBys(plan.input), risks: planningRisks(plan.input), defaultLeadDays: plan.input.defaultLeadDays } : null;
}

/**
 * Needs Attention entries for planning: anything that will arrive after installation, and chosen items to order
 * within a week or already past their order by date. A studio admin sees every active project. A designer sees the
 * projects they run. A problem reading it never stops the rest of the list.
 */
export async function planningAttention(ctx: StudioContext, now: Date): Promise<AttentionItem[]> {
  const studioId = ctx.studio.id;
  const everyone = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team");
  const today = brisbaneDate(now);
  try {
    const active = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.studioId, studioId), ne(projects.stage, "complete"), everyone ? undefined : sql`coalesce(${projects.assignedTo}, ${projects.createdBy}) = ${ctx.user.id}`))
      .limit(300);
    const plans = await loadPlans(studioId, active.map((p) => p.id), today);
    const items: AttentionItem[] = [];
    for (const plan of plans) {
      const base = `/projects/${plan.projectId}`;
      const risks = planningRisks(plan.input);
      for (const r of risks) items.push({ id: `risk:${r.key}`, kind: "at_risk", title: r.text, detail: r.detail, projectName: plan.projectName, href: r.requestId ? `${base}/orders/${r.requestId}` : `${base}/schedule`, days: r.days });
      for (const o of orderSoon(plan.input, risks)) {
        const late = diffDays(o.date, today);
        items.push({
          id: `order-by:${o.item.id}`,
          kind: "order_by",
          title: `Order ${o.item.name}`,
          detail: late > 0 ? `It was due to be ordered by ${formatDate(o.date)} to arrive by installation.` : o.date === today ? "Order it today to arrive by installation." : `Order by ${formatDate(o.date)} to arrive by installation.`,
          projectName: plan.projectName,
          href: `${base}/orders`,
          days: late,
        });
      }
    }
    return items;
  } catch (error) {
    console.error("Planning attention failed", safeError(error));
    return [];
  }
}

// ----- Phases and milestones from the project's dates -----

// The studio's default template, or the Standard Residential Project when none is chosen.
async function studioTemplate(studioId: string): Promise<TemplateContent> {
  const { defaultTemplateId } = await getPlanningSettings(studioId);
  const [row] = await db
    .select({ content: taskTemplates.content })
    .from(taskTemplates)
    .where(and(eq(taskTemplates.studioId, studioId), defaultTemplateId ? eq(taskTemplates.id, defaultTemplateId) : eq(taskTemplates.seedKey, STANDARD_TEMPLATE_KEY), isNull(taskTemplates.archivedAt)))
    .limit(1);
  const parsed = row ? templateContentSchema.safeParse(row.content) : null;
  return parsed?.success && parsed.data.phases.some((p) => p.stage) ? parsed.data : standardResidentialTemplate;
}

/**
 * Gives a project its phase dates and its Installation and Target Completion milestones, from its start and target
 * dates and the studio's standard project template. Safe to run any number of times: phases that already have dates
 * keep them, and a milestone the project already has is never made again. With fillDates, a project with no start
 * starts today and one with no target gets the template's length (used for a project made from a signed agreement).
 * Returns what it added, or null when the project has no start date to work from.
 */
export async function ensureProjectSchedule(studioId: string, projectId: string, options: { userId: string | null; userName?: string; fillDates?: boolean; now?: Date }): Promise<{ phases: number; milestones: MilestoneKey[] } | null> {
  const [project] = await db.select({ id: projects.id, startDate: projects.startDate, targetDate: projects.targetDate }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1);
  if (!project) return null;
  const start = project.startDate ?? (options.fillDates ? brisbaneDate(options.now ?? new Date()) : null);
  if (!start) return null;
  const plan = planFromTemplate(await studioTemplate(studioId), { start, target: project.targetDate });
  const target = project.targetDate ?? plan.targetCompletion;
  if (options.fillDates && (!project.startDate || !project.targetDate)) {
    await db
      .update(projects)
      .set({ startDate: sql`coalesce(${projects.startDate}, ${start})`, targetDate: sql`coalesce(${projects.targetDate}, ${target})`, updatedAt: new Date() })
      .where(and(eq(projects.studioId, studioId), eq(projects.id, projectId)));
  }

  await ensurePhases(studioId, projectId);
  const phases = await phaseRows(studioId, projectId);
  const planned = new Map(plan.phases.map((p) => [p.key, p]));
  let dated = 0;
  for (const phase of phases) {
    const want = planned.get(phaseKey(phase));
    if (!want || phase.plannedStart || phase.plannedEnd || (!want.plannedStart && !want.plannedEnd)) continue;
    // Only a phase still without dates is filled, so two runs at once cannot overwrite a date someone has set.
    const updated = await db
      .update(projectPhases)
      .set({ plannedStart: want.plannedStart, plannedEnd: want.plannedEnd })
      .where(and(eq(projectPhases.studioId, studioId), eq(projectPhases.id, phase.id), isNull(projectPhases.plannedStart), isNull(projectPhases.plannedEnd)))
      .returning({ id: projectPhases.id });
    dated += updated.length;
  }

  // An install day already on the calendar is the installation milestone's date.
  const [booked] = await db
    .select({ date: sql<string>`min(${calendarEvents.eventDate})` })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.studioId, studioId), eq(calendarEvents.projectId, projectId), eq(calendarEvents.kind, "install"), ne(calendarEvents.status, "cancelled")));
  const lastPhase = phases.find((p) => p.stage === "complete") ?? phases.at(-1) ?? null;
  const dates: Record<MilestoneKey, string> = { installation: booked?.date ?? plan.installation, target_completion: target };
  const notes: Record<MilestoneKey, string> = {
    installation: "The day the goods are installed. Order by dates on the Selections schedule count back from this day, so move it here if installation moves.",
    target_completion: "The project's target completion date. It follows the target date on the project's details.",
  };
  const inserted = await db
    .insert(projectTasks)
    .values((["installation", "target_completion"] as const).map((key) => ({ studioId, projectId, title: milestoneTitles[key], notes: notes[key], dueDate: dates[key], priority: "high", phaseId: lastPhase?.id ?? null, milestone: key, source: "template", createdBy: options.userId })))
    .onConflictDoNothing()
    .returning({ id: projectTasks.id, milestone: projectTasks.milestone });
  if (inserted.length) {
    await db.insert(taskActivity).values(inserted.map((t) => ({ studioId, taskId: t.id, projectId, userId: options.userId, userName: options.userName ?? "Studio Anju", action: "created", detail: "Added as a milestone from the project's dates" })));
  }
  const milestones = inserted.flatMap((t) => (t.milestone ? [t.milestone as MilestoneKey] : []));
  if (dated || milestones.length) await log(studioId, options.userId, "planning.schedule_created", projectId, { phases: dated, milestones, installation: dates.installation, target });
  return { phases: dated, milestones };
}

/** Keeps the Target Completion milestone on the project's target date when that date is changed. */
export async function syncTargetMilestone(studioId: string, projectId: string, targetDate: string | null, user: { id: string; name: string }) {
  if (!targetDate) return;
  const moved = await db
    .update(projectTasks)
    .set({ dueDate: targetDate, updatedAt: new Date() })
    .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, projectId), eq(projectTasks.milestone, "target_completion"), or(isNull(projectTasks.dueDate), ne(projectTasks.dueDate, targetDate))))
    .returning({ id: projectTasks.id });
  if (!moved.length) return;
  await db.insert(taskActivity).values(moved.map((t) => ({ studioId, taskId: t.id, projectId, userId: user.id, userName: user.name, action: "dates", detail: `Moved to ${formatDate(targetDate)} with the project's target date` })));
}

// ----- Expected deliveries -----

/** The expected delivery of each line that has one, by line id. */
export async function expectedDates(studioId: string, lineIds: string[]): Promise<Map<string, string>> {
  if (!lineIds.length) return new Map();
  const rows = await db.select({ lineId: lineDeliveries.lineId, date: lineDeliveries.expectedDeliveryDate }).from(lineDeliveries).where(and(eq(lineDeliveries.studioId, studioId), inArray(lineDeliveries.lineId, lineIds), isNotNull(lineDeliveries.expectedDeliveryDate)));
  return new Map(rows.map((r) => [r.lineId, r.date!]));
}

async function upsertDelivery(studioId: string, projectId: string, lineId: string, date: string, userId: string | null, onlyWhenEmpty: boolean) {
  const values = { expectedDeliveryDate: date, updatedBy: userId, updatedAt: new Date() };
  const rows = await db
    .insert(lineDeliveries)
    .values({ lineId, studioId, projectId, ...values })
    .onConflictDoUpdate({ target: lineDeliveries.lineId, set: values, setWhere: onlyWhenEmpty ? and(eq(lineDeliveries.studioId, studioId), isNull(lineDeliveries.expectedDeliveryDate)) : eq(lineDeliveries.studioId, studioId) })
    .returning({ lineId: lineDeliveries.lineId });
  return rows.length > 0;
}

/**
 * When a purchase order goes to the supplier, each line with no expected delivery yet gets one: the order date plus
 * the supplier's lead time, or the studio's default. Each is kept in the line's delivery date history.
 */
export async function estimateOrderDeliveries(studioId: string, requestId: string, userId: string | null, orderedOn: string): Promise<number> {
  const [request] = await db
    .select({ projectId: supplierRequests.projectId, poNumber: supplierRequests.poNumber, leadTimeDays: suppliers.leadTimeDays })
    .from(supplierRequests)
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.id, requestId), eq(supplierRequests.kind, "order")))
    .limit(1);
  if (!request) return 0;
  const [settings, lines, existing] = await Promise.all([
    getPlanningSettings(studioId),
    db.select({ id: supplierRequestLines.id }).from(supplierRequestLines).where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequestLines.requestId, requestId), inArray(supplierRequestLines.status, ["ordered", "backordered"]))),
    db.select({ lineId: lineDeliveries.lineId, date: lineDeliveries.expectedDeliveryDate }).from(lineDeliveries).innerJoin(supplierRequestLines, eq(lineDeliveries.lineId, supplierRequestLines.id)).where(and(eq(lineDeliveries.studioId, studioId), eq(supplierRequestLines.requestId, requestId))),
  ]);
  const lead = leadTimeFor(request.leadTimeDays, settings.defaultLeadTimeDays);
  const date = expectedDelivery(orderedOn, lead);
  const reason = request.leadTimeDays != null ? `Worked out from the order date and the supplier's lead time of ${lead} days` : `Worked out from the order date and the studio's default lead time of ${lead} days`;
  let set = 0;
  for (const line of lines) {
    if (existing.some((e) => e.lineId === line.id && e.date)) continue;
    if (!(await upsertDelivery(studioId, request.projectId, line.id, date, userId, true))) continue;
    await db.insert(lineEtaChanges).values({ studioId, lineId: line.id, previousDate: null, newDate: date, reason, changedBy: userId });
    set++;
  }
  if (set) await log(studioId, userId, "planning.deliveries_estimated", request.projectId, { requestId, poNumber: request.poNumber, lines: set, date, leadTimeDays: lead });
  return set;
}

/**
 * Sets the expected delivery of an order's lines (or the chosen ones) to a date, such as one from the supplier's
 * reply. Each change is kept in the line's history and the audit log. Returns what is now at risk on those lines.
 */
export async function applyDeliveryDate(input: { studioId: string; user: { id: string; name: string }; requestId: string; lineIds?: string[] | null; date: string; reason: string; today: string }): Promise<{ lines: number; risks: Risk[]; projectId: string } | null> {
  const { studioId, requestId } = input;
  const [request] = await db
    .select({ projectId: supplierRequests.projectId, poNumber: supplierRequests.poNumber })
    .from(supplierRequests)
    .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.id, requestId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft")))
    .limit(1);
  if (!request) return null;
  const lines = await db
    .select({ id: supplierRequestLines.id, before: lineDeliveries.expectedDeliveryDate })
    .from(supplierRequestLines)
    .leftJoin(lineDeliveries, and(eq(lineDeliveries.lineId, supplierRequestLines.id), eq(lineDeliveries.studioId, studioId)))
    .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequestLines.requestId, requestId), inArray(supplierRequestLines.status, ["ordered", "backordered"]), input.lineIds?.length ? inArray(supplierRequestLines.id, input.lineIds) : undefined));
  let changed = 0;
  for (const line of lines) {
    if (line.before === input.date) continue;
    await upsertDelivery(studioId, request.projectId, line.id, input.date, input.user.id, false);
    await db.insert(lineEtaChanges).values({ studioId, lineId: line.id, previousDate: line.before ?? null, newDate: input.date, reason: input.reason.slice(0, 300), changedBy: input.user.id });
    changed++;
  }
  // Re-check the installation risk with the new date.
  const [plan] = await loadPlans(studioId, [request.projectId], input.today);
  const ids = new Set(lines.map((l) => l.id));
  const risks = plan ? planningRisks(plan.input).filter((r) => r.lineId && ids.has(r.lineId)) : [];
  if (changed) await log(studioId, input.user.id, "planning.delivery_date_updated", request.projectId, { requestId, poNumber: request.poNumber, lines: changed, date: input.date, reason: input.reason.slice(0, 300), atRisk: risks.length > 0, installation: plan?.input.installDate ?? null });
  return { lines: changed, risks, projectId: request.projectId };
}

// ----- Approvals that came late -----

/**
 * After the client approves items: any approved after its order by date has that date, and the expected delivery of
 * any of its goods already on order, moved later by the delay. Each move is recorded in the audit log (and so in
 * the project's activity), with whether installation is now at risk. Returns the moves made.
 */
export async function applyLateApprovals(studioId: string, projectId: string, slotIds: string[], approvedAt: Date): Promise<{ slotId: string; days: number; atRisk: boolean }[]> {
  if (!slotIds.length) return [];
  const approvedOn = brisbaneDate(approvedAt);
  const [plan] = await loadPlans(studioId, [projectId], approvedOn);
  if (!plan?.input.installDate) return [];
  const installDate = plan.input.installDate;
  const unique = [...new Set(slotIds)];
  // Only a first approval counts. An item approved again later, say after a swap was approved, does not move twice.
  const approvals = await db
    .select({ slotId: presentationDecisions.slotId, n: sql<number>`count(*)::int` })
    .from(presentationDecisions)
    .where(and(eq(presentationDecisions.studioId, studioId), inArray(presentationDecisions.slotId, unique), eq(presentationDecisions.decision, "approved")))
    .groupBy(presentationDecisions.slotId);
  const moves: { slotId: string; days: number; atRisk: boolean }[] = [];
  for (const slotId of unique) {
    const item = plan.input.items.find((i) => i.id === slotId);
    if (!item || (approvals.find((a) => a.slotId === slotId)?.n ?? 0) > 1) continue;
    const lead = leadTimeFor(item.leadTimeDays, plan.input.defaultLeadDays);
    const lines = plan.input.lines.filter((l) => l.slotId === slotId);
    const shift = approvalShift({ orderBy: orderByDate({ installDate, leadTimeDays: lead, shiftDays: item.shiftDays }), approvedOn, lines });
    if (!shift.delayDays) continue;
    const updated = await db
      .update(roomSlots)
      .set({ orderByShiftDays: item.shiftDays + shift.delayDays })
      .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.id, slotId), eq(roomSlots.orderByShiftDays, item.shiftDays)))
      .returning({ id: roomSlots.id });
    // Someone else moved it at the same moment. Their move stands.
    if (!updated.length) continue;
    const reason = `Moved ${shift.delayDays === 1 ? "1 day" : `${shift.delayDays} days`} later because the client approved ${item.name} late`;
    for (const [lineId, date] of shift.lines) {
      const before = lines.find((l) => l.id === lineId)?.expectedDeliveryDate ?? null;
      await upsertDelivery(studioId, projectId, lineId, date, null, false);
      await db.insert(lineEtaChanges).values({ studioId, lineId, previousDate: before, newDate: date, reason, changedBy: null });
    }
    const after = planningRisks({ ...plan.input, items: plan.input.items.map((i) => (i.id === slotId ? { ...i, shiftDays: i.shiftDays + shift.delayDays } : i)), lines: plan.input.lines.map((l) => (shift.lines.has(l.id) ? { ...l, expectedDeliveryDate: shift.lines.get(l.id)! } : l)) });
    const atRisk = after.some((r) => r.slotId === slotId);
    await log(studioId, null, "planning.approval_late", projectId, { slotId, item: item.name, days: shift.delayDays, orderBy: shift.orderBy, lines: shift.lines.size, installation: installDate, atRisk });
    moves.push({ slotId, days: shift.delayDays, atRisk });
  }
  return moves;
}

