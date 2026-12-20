import "server-only";
import { formatMarginBps, isLive, marginBps, monthlyTrend, sumGst, type FinanceDoc } from "@/lib/finance/figures";
import { studioFigures } from "@/lib/finance/studio-figures";
import { inRange, type DateRange } from "@/lib/finance/periods";
import { financeData, studioProjects } from "./data";
import { delta, deltaWords, percentText } from "./figures";
import { monthsIn, trendMonths } from "./periods";
import { wholeMoney, type ReportTable, type Row } from "./table";
import type { Figure, ReportInput, ReportResult } from "./types";

// Studio Performance: what the studio earned and kept, how many projects started and finished, and whether the
// money invoiced has come in. Revenue and cost count invoices and bills by their date, before GST, like Finance.

export async function studioPerformance(input: ReportInput) {
  const [fin, projects] = await Promise.all([financeData(input.studioId), studioProjects(input.studioId)]);
  const gst = fin.settings.gstRegistered;
  const { period, comparison } = input;

  // The same figures Finance shows for the period, from the same data and the same sums.
  const summary = (range: DateRange) => studioFigures(fin, range, input.today, gst);
  const invoicedIn = (range: DateRange) => fin.invoices.filter((d: FinanceDoc) => isLive(d) && inRange(d.issueDate, range));
  // The average invoiced, before GST, across the projects invoiced in the range.
  const perProject = (range: DateRange) => {
    const docs = invoicedIn(range);
    const projectsInvoiced = new Set(docs.map((d) => d.projectId)).size;
    return projectsInvoiced ? Math.round(sumGst(docs, gst).exGst / projectsInvoiced) : 0;
  };
  const started = (range: DateRange) => projects.filter((p) => inRange(p.createdOn, range)).length;
  const completed = (range: DateRange) => projects.filter((p) => p.completedOn && inRange(p.completedOn, range)).length;
  const invoicedInc = (range: DateRange) => sumGst(invoicedIn(range), gst).incGst;

  const now = summary(period);
  const before = summary(comparison);
  const collected = (invoiced: number, received: number) => (invoiced > 0 ? Math.round((received * 10_000) / invoiced) : null);
  const measures = [
    { key: "revenue", label: "Revenue", sub: gst ? "Invoiced, before GST" : "Invoiced", kind: "money" as const, now: now.revenue.exGst, before: before.revenue.exGst, upIsGood: true },
    { key: "profit", label: "Gross Profit", sub: "Revenue less supplier bills", kind: "money" as const, now: now.grossProfitCents, before: before.grossProfitCents, upIsGood: true },
    { key: "margin", label: "Gross Margin", sub: "Profit as a share of revenue", kind: "percent" as const, now: now.marginBps, before: before.marginBps, upIsGood: true },
    { key: "per-project", label: "Average Invoiced per Project", sub: "Across projects invoiced in the period", kind: "money" as const, now: perProject(period), before: perProject(comparison), upIsGood: true },
    { key: "started", label: "Projects Started", sub: "New projects created", kind: "count" as const, now: started(period), before: started(comparison), upIsGood: true },
    { key: "completed", label: "Projects Completed", sub: "Moved to Complete", kind: "count" as const, now: completed(period), before: completed(comparison), upIsGood: true },
    { key: "invoiced", label: "Invoiced", sub: gst ? "Including GST" : "To clients", kind: "money" as const, now: invoicedInc(period), before: invoicedInc(comparison), upIsGood: true },
    { key: "received", label: "Received", sub: "Client payments in the period", kind: "money" as const, now: now.cashReceivedCents, before: before.cashReceivedCents, upIsGood: true },
    { key: "collected", label: "Received Against Invoiced", sub: "How much of what was invoiced came in", kind: "percent" as const, now: collected(invoicedInc(period), now.cashReceivedCents), before: collected(invoicedInc(comparison), before.cashReceivedCents), upIsGood: true },
  ];

  const show = (kind: "money" | "percent" | "count", value: number | null) => (value == null ? "None Yet" : kind === "money" ? wholeMoney(value) : kind === "percent" ? percentText(value) : value.toLocaleString("en-AU"));
  const figures: Figure[] = measures.map((m) => ({
    label: m.label,
    value: show(m.kind, m.now),
    sub: m.sub,
    delta: m.now == null || m.before == null ? null : delta(m.now, m.before),
    deltaKind: m.kind === "percent" ? "points" : m.kind === "count" ? "count" : "percent",
    upIsGood: m.upIsGood,
    previous: show(m.kind, m.before),
  }));

  const summaryTable: ReportTable = {
    key: "summary",
    title: "This Period Against the Last",
    description: `Each figure for this period beside the same figure for ${comparison.label}.`,
    columns: [
      { key: "measure", label: "Measure", kind: "text" },
      { key: "current", label: "This Period", kind: "money" },
      { key: "previous", label: "Previous Period", kind: "money" },
      { key: "change", label: "Change", kind: "money" },
    ],
    rows: measures.map((m): Row => ({
      id: m.key,
      sub: m.sub,
      // A change in a percentage is in points, so it is written out rather than shown as a percentage.
      cells: { measure: m.label, current: m.now, previous: m.before, change: m.now == null || m.before == null ? null : m.kind === "percent" ? deltaWords(delta(m.now, m.before), "points") : m.now - m.before },
      kinds: { current: m.kind, previous: m.kind, change: m.kind === "percent" ? "text" : m.kind },
    })),
    empty: "Nothing to show for this period.",
  };

  // Month by month, with the same month of the previous period beside it.
  const months = monthsIn(period);
  const previousMonths = monthsIn(comparison);
  const trend = monthlyTrend({ months, invoices: fin.invoices, bills: fin.bills, gstRegistered: gst });
  const previousTrend = monthlyTrend({ months: previousMonths, invoices: fin.invoices, bills: fin.bills, gstRegistered: gst });
  const monthTable: ReportTable = {
    key: "months",
    title: "Month by Month",
    description: gst ? "Revenue, cost of sales and gross profit each month, before GST, with the matching month of the previous period." : "Revenue, cost of sales and gross profit each month, with the matching month of the previous period.",
    columns: [
      { key: "month", label: "Month", kind: "text" },
      { key: "revenue", label: "Revenue", kind: "money" },
      { key: "cost", label: "Cost of Sales", kind: "money" },
      { key: "profit", label: "Gross Profit", kind: "money" },
      { key: "margin", label: "Margin", kind: "percent" },
      { key: "previousRevenue", label: "Previous Revenue", kind: "money" },
      { key: "previousProfit", label: "Previous Gross Profit", kind: "money" },
    ],
    rows: trend.map((m, i) => ({
      id: m.key,
      cells: {
        month: m.label,
        revenue: m.revenueCents,
        cost: m.costCents,
        profit: m.profitCents,
        margin: marginBps(m.profitCents, m.revenueCents),
        previousRevenue: previousTrend[i]?.revenueCents ?? null,
        previousProfit: previousTrend[i]?.profitCents ?? null,
      },
    })),
    totals: {
      revenue: now.revenue.exGst,
      cost: now.costOfSales.exGst,
      profit: now.grossProfitCents,
      margin: now.marginBps,
      previousRevenue: before.revenue.exGst,
      previousProfit: before.grossProfitCents,
    },
    empty: "No months in this period.",
  };

  // The chart shows the period's months, or the last six when the period is shorter than three months.
  const chartMonths = months.length >= 3 ? trend : monthlyTrend({ months: trendMonths(period.to < input.today ? period.to : input.today, 6), invoices: fin.invoices, bills: fin.bills, gstRegistered: gst });
  const sparkMonths = trendMonths(period.to < input.today ? period.to : input.today);
  const spark = monthlyTrend({ months: sparkMonths, invoices: fin.invoices, bills: fin.bills, gstRegistered: gst });

  const result: ReportResult = {
    headline: { ...figures[0], trend: spark.map((m) => m.revenueCents), trendKind: "money", trendLabels: sparkMonths.map((m) => m.label), note: `${formatMarginBps(now.marginBps)} margin` },
    figures,
    tables: [summaryTable, monthTable],
  };
  return {
    ...result,
    gst,
    chart: { months: chartMonths, whole: months.length >= 3 },
    collection: { invoiced: invoicedInc(period), received: now.cashReceivedCents },
  };
}
