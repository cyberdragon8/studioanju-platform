import "server-only";
import { and, eq, gte, isNotNull, lte } from "drizzle-orm";
import { can, type Actor } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { sampleRequests, signatureRequests, suppliers } from "@/lib/db/schema";
import { ageDocuments, isLive, marginBps, monthlyTrend, outstanding, payablesDue } from "@/lib/finance/figures";
import { periodBefore } from "@/lib/finance/format";
import { studioFigures } from "@/lib/finance/studio-figures";
import { brisbaneDate, resolvePeriod } from "@/lib/finance/periods";
import { tallyApprovals } from "@/lib/projects/next-step";
import { dayStart, financeData, orderData, presentationData, studioProjects } from "@/lib/reports/data";
import { activeOn, delta, percentText } from "@/lib/reports/figures";
import { addDays, previousPeriod, trendMonths } from "@/lib/reports/periods";
import { wholeMoney } from "@/lib/reports/table";
import type { Figure } from "@/lib/reports/types";
import { installingIds } from "@/lib/projects/installation";
import { phaseFor, phases } from "@/lib/projects/steps";
import type { UpcomingEvent } from "./upcoming";

// The dashboard's figures: a row of headline tiles with how each moved against the same days last month and a
// twelve month trend, projects by stage, and what is coming up in the next fortnight. Every query is scoped to the
// studio, and money only reaches people who may see trade cost and margin.

export type Tile = Figure & { key: string; href: string; against?: string; tone?: "warn"; trend?: { values: (number | null)[]; labels: string[]; kind: "money" | "count" | "percent" } };

export type MoneyLine = { id: string; title: string; who: string; projectName: string; cents: number; dueDate: string; daysOverdue: number; href: string };

const kindLabels: Record<string, string> = { deposit: "Deposit", progress: "Progress payment", final: "Final invoice" };
const OPEN_LINES = new Set(["requested", "available", "ordered", "backordered"]);

export async function dashboardInsights(studioId: string, actor: Actor, now: Date) {
  const seesCosts = can(actor, "projects.view_costs");
  const today = brisbaneDate(now);
  const month = resolvePeriod({ period: "month" }, today);
  const lastMonth = previousPeriod(month, today);
  const months = trendMonths(today);
  const end = addDays(today, 14);

  const [projects, presented, fin, orders, signatures, samples] = await Promise.all([
    studioProjects(studioId),
    presentationData(studioId),
    seesCosts ? financeData(studioId) : null,
    orderData(studioId),
    db
      .select({ id: signatureRequests.id, projectId: signatureRequests.projectId, title: signatureRequests.title, recipientName: signatureRequests.recipientName, expiresAt: signatureRequests.expiresAt })
      .from(signatureRequests)
      .where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.status, "sent"), gte(signatureRequests.expiresAt, now), lte(signatureRequests.expiresAt, dayStart(addDays(end, 1))))),
    db
      .select({ id: sampleRequests.id, description: sampleRequests.description, dueBackOn: sampleRequests.dueBackOn, supplierName: suppliers.name })
      .from(sampleRequests)
      .leftJoin(suppliers, eq(sampleRequests.supplierId, suppliers.id))
      .where(and(eq(sampleRequests.studioId, studioId), eq(sampleRequests.status, "arrived"), isNotNull(sampleRequests.dueBackOn), gte(sampleRequests.dueBackOn, today), lte(sampleRequests.dueBackOn, end))),
  ]);

  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const projectNames = projectName;
  const running = projects.filter((p) => p.stage !== "complete");
  const dated = projects.map((p) => ({ createdOn: p.createdOn, completedOn: p.completedOn }));

  // ---------- Tiles ----------
  const activeBefore = activeOn(dated, lastMonth.to);
  const startedThisMonth = projects.filter((p) => p.createdOn >= month.from && p.createdOn <= today).length;
  const tiles: Tile[] = [
    {
      key: "active",
      label: "Active Projects",
      value: String(running.length),
      sub: startedThisMonth ? `${startedThisMonth} started this month` : "None started this month",
      delta: delta(running.length, activeBefore),
      deltaKind: "count",
      against: `from ${activeBefore} a month ago`,
      href: "/projects",
      trend: { values: months.map((m) => activeOn(dated, m.to < today ? m.to : today)), labels: months.map((m) => m.label), kind: "count" },
    },
  ];

  // Client invoices past their due date, for the quiet count on the Money tab.
  let overdueInvoices = 0;
  // What clients owe, oldest due first, and supplier bills overdue or due within a fortnight, for the Money tab.
  const owed: MoneyLine[] = [];
  const toPay: MoneyLine[] = [];
  if (fin) {
    const gst = fin.settings.gstRegistered;
    // The same figures as Finance for This Month, from the same data and the same sums, so the two always match.
    const financeMonth = resolvePeriod({ period: "month" }, today, fin.settings.financialYearStartMonth);
    const current = studioFigures(fin, financeMonth, today, gst);
    const before = studioFigures(fin, periodBefore(financeMonth), today, gst);
    const trend = monthlyTrend({ months, invoices: fin.invoices, bills: fin.bills, gstRegistered: gst });
    const ageing = ageDocuments(fin.invoices, today);
    const overdue = current.overdueCents;
    overdueInvoices = current.overdueInvoices;
    for (const d of ageing.buckets.flatMap((b) => b.docs).sort((a, b) => a.dueDate.localeCompare(b.dueDate)))
      owed.push({ id: d.id, title: `${kindLabels[d.kind] ?? "Invoice"}${d.xeroNumber ? ` ${d.xeroNumber}` : ""}`, who: d.clientName, projectName: projectNames.get(d.projectId) ?? "Project", cents: d.owingCents, dueDate: d.dueDate, daysOverdue: d.daysOverdue, href: `/projects/${d.projectId}/money` });
    const bills = payablesDue(fin.bills, today, 14);
    for (const b of [...bills.overdue, ...bills.dueSoon])
      toPay.push({ id: b.id, title: b.supplierName, who: b.supplierName, projectName: projectNames.get(b.projectId) ?? "Project", cents: b.owingCents, dueDate: b.dueDate, daysOverdue: Math.max(0, -b.days), href: `/projects/${b.projectId}/money` });
    tiles.push(
      {
        key: "invoiced",
        label: "Invoiced This Month",
        value: wholeMoney(current.revenue.exGst),
        sub: gst ? "To clients, before GST" : "To clients",
        delta: delta(current.revenue.exGst, before.revenue.exGst),
        deltaKind: "percent",
        upIsGood: true,
        against: `on ${wholeMoney(before.revenue.exGst)} last month`,
        href: "/finance?period=month",
        trend: { values: trend.map((m) => m.revenueCents), labels: months.map((m) => m.label), kind: "money" },
      },
      {
        key: "billed",
        label: "Billed This Month",
        value: wholeMoney(current.costOfSales.exGst),
        sub: gst ? "By suppliers, before GST" : "By suppliers",
        delta: delta(current.costOfSales.exGst, before.costOfSales.exGst),
        deltaKind: "percent",
        against: `on ${wholeMoney(before.costOfSales.exGst)} last month`,
        href: "/finance?period=month&tab=money-out",
        trend: { values: trend.map((m) => m.costCents), labels: months.map((m) => m.label), kind: "money" },
      },
      {
        key: "margin",
        label: "Gross Margin",
        value: percentText(current.marginBps),
        sub: current.marginBps == null ? "Nothing invoiced this month yet" : `${wholeMoney(current.grossProfitCents)} gross profit this month`,
        delta: current.marginBps != null && before.marginBps != null ? delta(current.marginBps, before.marginBps) : null,
        deltaKind: "points",
        upIsGood: true,
        against: before.marginBps != null ? `on ${percentText(before.marginBps)} last month` : undefined,
        href: "/finance?period=month&tab=profit-and-loss",
        trend: { values: trend.map((m) => marginBps(m.profitCents, m.revenueCents)), labels: months.map((m) => m.label), kind: "percent" },
      },
      {
        key: "owed",
        label: "Owed to You",
        value: wholeMoney(current.owedToYouCents),
        sub: overdue > 0 ? `${wholeMoney(overdue)} overdue` : "None overdue",
        tone: overdue > 0 ? "warn" : undefined,
        href: "/finance",
      },
    );
  }

  const approvals = tallyApprovals(presented.items, presented.decisions);
  const waitingPresentations = presented.presentations.filter((p) => {
    if (p.status !== "published") return false;
    const items = presented.items.filter((i) => i.presentationId === p.id);
    const answered = (sectionId: string, slotId: string) => presented.decisions.some((d) => d.sectionId === sectionId && (d.slotId === slotId || d.slotId == null));
    return items.length ? items.some((i) => !answered(i.sectionId, i.slotId)) : !presented.decisions.some((d) => d.presentationId === p.id);
  }).length;
  tiles.push({
    key: "waiting",
    label: "Waiting on Clients",
    value: String(approvals.waiting),
    sub: approvals.waiting || waitingPresentations ? `${approvals.waiting === 1 ? "Item" : "Items"} to approve, in ${waitingPresentations} ${waitingPresentations === 1 ? "presentation" : "presentations"}` : "Nothing waiting on a client",
    href: "/reports/client-decisions",
  });

  // ---------- Projects by stage ----------
  // The six steps, less Handover. A project in Ordering counts under Installation once everything has arrived.
  const arrived = await installingIds(studioId, running);
  const byStage = phases.filter((s) => s.key !== "handover").map((s) => ({ value: s.key as string, label: s.label as string, count: running.filter((p) => phaseFor(p.stage, arrived.has(p.id)) === s.key).length }));
  const completeThisYear = projects.filter((p) => p.completedOn && p.completedOn >= resolvePeriod({}, today).from).length;

  // ---------- Coming up ----------
  const events: UpcomingEvent[] = [];
  for (const p of running) {
    if (p.targetDate) events.push({ id: `target-${p.id}`, kind: "target", on: p.targetDate, title: p.name, detail: p.clientName ? `Target date for ${p.clientName}` : "Target date", href: `/projects/${p.id}` });
    if (p.startDate && p.startDate >= today) events.push({ id: `start-${p.id}`, kind: "start", on: p.startDate, title: p.name, detail: "Work starts", href: `/projects/${p.id}` });
  }
  if (fin) {
    for (const i of fin.invoices) {
      if (!isLive(i) || outstanding(i) <= 0) continue;
      events.push({ id: `invoice-${i.id}`, kind: "invoice", on: i.dueDate, title: `${kindLabels[i.kind] ?? "Invoice"}${i.xeroNumber ? ` ${i.xeroNumber}` : ""}`, detail: `${wholeMoney(outstanding(i))} from ${i.clientName}, ${projectName.get(i.projectId) ?? "project"}`, href: `/projects/${i.projectId}/money` });
    }
    for (const b of fin.bills) {
      if (!isLive(b) || outstanding(b) <= 0) continue;
      events.push({ id: `bill-${b.id}`, kind: "bill", on: b.dueDate, title: b.supplierName, detail: `${wholeMoney(outstanding(b))} to pay, ${projectName.get(b.projectId) ?? "project"}`, href: `/projects/${b.projectId}/money` });
    }
  }
  for (const o of orders) {
    if (o.kind !== "order" || o.status === "closed" || !o.sentAt || o.leadTimeDays == null) continue;
    const open = o.lines.filter((l) => OPEN_LINES.has(l.status)).reduce((s, l) => s + l.quantity, 0);
    if (!open) continue;
    events.push({
      id: `delivery-${o.id}`,
      kind: "delivery",
      on: addDays(brisbaneDate(o.sentAt), o.leadTimeDays),
      title: o.supplierName,
      detail: `${open} ${open === 1 ? "item" : "items"} for ${projectName.get(o.projectId) ?? "a project"}, from their lead time`,
      href: seesCosts ? `/projects/${o.projectId}/orders/${o.id}` : `/projects/${o.projectId}`,
    });
  }
  for (const s of signatures) events.push({ id: `signature-${s.id}`, kind: "signature", on: brisbaneDate(s.expiresAt), title: s.title, detail: `Not yet signed by ${s.recipientName}`, href: `/projects/${s.projectId}` });
  for (const s of samples) if (s.dueBackOn) events.push({ id: `sample-${s.id}`, kind: "sample", on: s.dueBackOn, title: s.description, detail: s.supplierName ? `Back to ${s.supplierName}` : "Back to the supplier", href: "/finishes/samples" });

  return { tiles, byStage, completeThisYear, events, today, seesCosts, overdueInvoices, owed, toPay };
}
