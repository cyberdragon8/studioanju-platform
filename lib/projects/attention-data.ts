import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, lt, min, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoices, presentations, projectTasks, scrapeRuns, sourcingAlerts, suppliers } from "@/lib/db/schema";
import { getMarginSettings } from "@/lib/finance/margin-guard";
import { orderSoon } from "@/lib/planning/rules";
import { projectPlanningOnce } from "@/lib/planning/server";
import { assessMargin } from "@/lib/pricing/guardrail";
import type { loadProjectFlow } from "@/lib/projects/flow";
import { scheduleMarginLines } from "@/lib/selection/margin-lines";
import type { AlertKind } from "@/lib/sourcing/alerts";
import { buildProjectAttention, type AttentionInput, type ProjectAttentionRow } from "./attention";
import type { OverviewFacts } from "./overview";
import { safeError } from "@/lib/log/safe-error";

// The reads behind a project's Needs Attention card. Each one is small and filtered on the studio and the project,
// and each is an extra: a problem with one leaves that source out and never stops the overview showing.

const safe = <T,>(work: Promise<T>, fallback: T, what: string) =>
  work.catch((error) => {
    console.error(`Needs Attention: ${what} failed`, safeError(error));
    return fallback;
  });

/** Days a client can sit on a presentation before its approvals are listed, as on the studio's Needs Attention. */
const APPROVAL_DAYS = 3;
const DAY = 86_400_000;

type Project = { id: string; stage: string; budgetCents: number | null; targetMarginBps: number };
type Flow = Awaited<ReturnType<typeof loadProjectFlow>>;

export async function loadProjectAttention(input: { studioId: string; project: Project; today: string; showCosts: boolean; facts: OverviewFacts; flow: Flow; selectedCents: number; now?: Date }): Promise<ProjectAttentionRow[]> {
  const { studioId, project, today, showCosts, flow } = input;
  const now = input.now ?? new Date();
  const supplierIds = [...new Set(flow.schedule.rooms.flatMap((r) => r.slots.flatMap((s) => s.options.filter((o) => o.selected).map((o) => o.supplierId))))];
  const askApprovals = flow.approvals.waiting > 0 && !["approved", "ordering", "complete"].includes(project.stage);

  const [plan, overdueTasks, alertRows, firstPublished, invoiceRows, latestRuns, margin] = await Promise.all([
    safe(projectPlanningOnce(studioId, project.id, today), null, "planning"),
    safe(
      db
        .select({ id: projectTasks.id, title: projectTasks.title, dueDate: projectTasks.dueDate, milestone: projectTasks.milestone })
        .from(projectTasks)
        .where(and(eq(projectTasks.studioId, studioId), eq(projectTasks.projectId, project.id), eq(projectTasks.done, false), isNotNull(projectTasks.dueDate), lt(projectTasks.dueDate, today)))
        .orderBy(asc(projectTasks.dueDate))
        .limit(50),
      [],
      "overdue tasks",
    ),
    safe(
      db
        .select({ kind: sourcingAlerts.kind, n: count() })
        .from(sourcingAlerts)
        .where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.projectId, project.id), eq(sourcingAlerts.status, "open")))
        .groupBy(sourcingAlerts.kind),
      [],
      "alerts",
    ),
    askApprovals
      ? safe(
          db
            .select({ at: min(presentations.publishedAt) })
            .from(presentations)
            .where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, project.id), eq(presentations.status, "published"), isNotNull(presentations.publishedAt)))
            .then(([row]) => row?.at ?? null),
          null,
          "approvals",
        )
      : Promise.resolve(null),
    showCosts
      ? safe(
          db
            .select({ id: invoices.id, title: invoices.title, dueDate: invoices.dueDate, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents })
            .from(invoices)
            .where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, project.id), notInArray(invoices.status, ["draft", "paid", "voided"]), lt(invoices.dueDate, today)))
            .orderBy(asc(invoices.dueDate))
            .limit(20),
          [],
          "invoices",
        )
      : Promise.resolve([]),
    supplierIds.length
      ? safe(
          db
            .selectDistinctOn([scrapeRuns.supplierId], { supplierId: scrapeRuns.supplierId, status: scrapeRuns.status, name: suppliers.name })
            .from(scrapeRuns)
            .innerJoin(suppliers, and(eq(scrapeRuns.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
            .where(and(eq(scrapeRuns.studioId, studioId), inArray(scrapeRuns.supplierId, supplierIds), notInArray(scrapeRuns.status, ["queued", "running"])))
            .orderBy(scrapeRuns.supplierId, desc(scrapeRuns.startedAt)),
          [],
          "supplier updates",
        )
      : Promise.resolve([]),
    showCosts
      ? safe(
          getMarginSettings(studioId).then((g) => assessMargin(scheduleMarginLines(flow.schedule), { targetBps: project.targetMarginBps, warnBelowBps: g.warnBelowBps, blockBelowBps: g.blockBelowBps })),
          null,
          "margin",
        )
      : Promise.resolve(null),
  ]);

  const planning: AttentionInput["planning"] = plan
    ? {
        installDate: plan.input.installDate,
        risks: plan.risks,
        orderSoon: orderSoon(plan.input, plan.risks),
        lateLines: plan.input.lines.flatMap((l) => (!l.delivered && l.expectedDeliveryDate && l.expectedDeliveryDate < today ? [{ id: l.id, requestId: l.requestId, productName: l.productName, expectedDeliveryDate: l.expectedDeliveryDate }] : [])),
      }
    : null;
  const approvalDays = firstPublished ? Math.floor((now.getTime() - new Date(firstPublished).getTime()) / DAY) : 0;

  return buildProjectAttention({
    projectId: project.id,
    today,
    planning,
    overdueTasks: overdueTasks.map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate!, milestone: Boolean(t.milestone) })),
    unsizedRooms: input.facts.rooms.filter((r) => !r.hasSize).length,
    budget: { budgetCents: project.budgetCents, selectedCents: input.selectedCents },
    margin: margin && margin.level !== "ok" && margin.marginBps != null ? { marginBps: margin.marginBps, floorBps: margin.level === "block" && margin.blockBelowBps != null ? margin.blockBelowBps : margin.warnBelowBps, level: margin.level } : null,
    alerts: alertRows.map((a) => ({ kind: a.kind as AlertKind, count: Number(a.n) })),
    approvals: askApprovals && approvalDays >= APPROVAL_DAYS ? { waiting: flow.approvals.waiting, days: approvalDays } : null,
    invoices: invoiceRows.map((i) => ({ id: i.id, title: i.title, dueDate: i.dueDate, owingCents: i.totalCents - i.amountPaidCents })),
    failedSuppliers: latestRuns.filter((r) => r.status === "failed").map((r) => ({ id: r.supplierId, name: r.name })),
  });
}
