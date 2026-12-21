import "server-only";
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { agreements, bills, cardPayments, clients, invoiceLines, invoices, payments, projectCashflowPlans, projects, receivableExpectations, studioCashflowSettings, suppliers, variationLines, variations } from "@/lib/db/schema";
import { allSupplierPayments } from "@/lib/orders/supplier-payments";
import { feeBreakdown } from "@/lib/proposals/fees";
import { loadSchedule } from "@/lib/selection/queries";
import { asLine } from "@/lib/variations/queries";
import { variationInvoiceLines } from "@/lib/variations/totals";
import { asLikelihood, balanceToday, brisbaneToday, buildForecast, businessDaysBefore, nextFourWeeks, withoutBilledOrders, type FlowItem, type Forecast, type NextFourWeeks, type OpeningBalance } from "./cashflow";
import { outstanding } from "./figures";
import { brisbaneDate } from "./periods";
import { notPractice, notPracticeProject } from "@/lib/learn/practice";
import { safeError } from "@/lib/log/safe-error";

// Every query takes the studio id and filters on it. The forecast includes what the studio pays suppliers, so
// callers must have checked projects.view_costs. Nothing here is ever read for a client.

const kindLabels: Record<string, string> = { deposit: "Deposit", progress: "Progress Payment", final: "Final Invoice", time: "Extra Design Hours", variation: "Variation" };

// A table added for the forecast may not exist until its migration has run. The forecast then works without it.
async function optional<T>(what: string, query: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await query();
  } catch (error) {
    console.error(`Reading ${what} failed`, safeError(error));
    return fallback;
  }
}

export async function getOpeningBalance(studioId: string): Promise<OpeningBalance | null> {
  const row = await optional("the opening balance", async () => (await db.select().from(studioCashflowSettings).where(eq(studioCashflowSettings.studioId, studioId)).limit(1))[0], undefined);
  return row?.openingBalanceCents != null && row.openingBalanceDate ? { cents: row.openingBalanceCents, date: row.openingBalanceDate } : null;
}

export type ProjectPlanRow = { projectId: string; stillToInvoiceDate: string | null; designFeeBalanceDate: string | null; designFeeSettled: boolean };

/** Each project's expected dates, by project id. */
export async function getProjectPlans(studioId: string): Promise<Map<string, ProjectPlanRow>> {
  const rows = await optional("project cash flow dates", () => db.select().from(projectCashflowPlans).where(eq(projectCashflowPlans.studioId, studioId)), []);
  return new Map(rows.map((r) => [r.projectId, { projectId: r.projectId, stillToInvoiceDate: r.stillToInvoiceDate, designFeeBalanceDate: r.designFeeBalanceDate, designFeeSettled: r.designFeeSettled }]));
}

// A project's selections are money the client is expected to pay once they have agreed to them: the project has
// reached Approved or Ordering, or it has already been invoiced.
const committedStages = new Set(["approved", "ordering"]);

export type CashflowData = {
  items: FlowItem[];
  projects: { id: string; name: string }[];
  /** Projects with something not yet invoiced, with the dates the designer can set. */
  planned: { projectId: string; projectName: string; stillToInvoiceCents: number; variationCents: number; designFeeCents: number; plan: ProjectPlanRow | null }[];
};

/** Everything the studio expects to receive and pay, as one list. Dates are left as recorded: the forecast places them. */
export async function loadCashflowItems(studioId: string, today = brisbaneToday()): Promise<CashflowData> {
  const [invoiceRows, billRows, projectRows, expectations, plans, supplierDue, agreementRows, variationRows] = await Promise.all([
    db
      .select({ id: invoices.id, projectId: invoices.projectId, kind: invoices.kind, title: invoices.title, status: invoices.status, dueDate: invoices.dueDate, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents, number: invoices.xeroNumber, clientName: clients.name })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(and(eq(invoices.studioId, studioId), ne(invoices.status, "voided"), notPracticeProject(invoices.projectId))),
    db
      .select({ id: bills.id, projectId: bills.projectId, requestId: bills.requestId, status: bills.status, dueDate: bills.dueDate, totalCents: bills.totalCents, amountPaidCents: bills.amountPaidCents, reference: bills.supplierReference, supplierName: suppliers.name })
      .from(bills)
      .innerJoin(suppliers, eq(bills.supplierId, suppliers.id))
      .where(and(eq(bills.studioId, studioId), ne(bills.status, "voided"), notPracticeProject(bills.projectId))),
    db.select({ id: projects.id, name: projects.name, stage: projects.stage, startDate: projects.startDate }).from(projects).where(and(eq(projects.studioId, studioId), notPractice())),
    optional("expected payment dates", () => db.select().from(receivableExpectations).where(eq(receivableExpectations.studioId, studioId)), []),
    getProjectPlans(studioId),
    allSupplierPayments(studioId, today),
    db.select({ id: agreements.id, projectId: agreements.projectId, content: agreements.content, signedAt: agreements.signedAt, version: agreements.version }).from(agreements).where(and(eq(agreements.studioId, studioId), eq(agreements.status, "signed"), isNotNull(agreements.projectId), notPracticeProject(agreements.projectId))).orderBy(desc(agreements.version)),
    db.select().from(variations).where(and(eq(variations.studioId, studioId), eq(variations.status, "approved"), isNull(variations.invoiceId))),
  ]);

  const projectById = new Map(projectRows.map((p) => [p.id, p]));
  const nameOf = (projectId: string) => projectById.get(projectId)?.name ?? "Project";
  const expectationOf = new Map(expectations.map((e) => [e.invoiceId, e]));
  const items: FlowItem[] = [];

  // ----- Money in: invoices -----
  for (const invoice of invoiceRows) {
    const owing = outstanding(invoice);
    if (owing <= 0 || invoice.status === "paid") continue;
    const name = `${kindLabels[invoice.kind] ?? "Invoice"}${invoice.number ? ` ${invoice.number}` : ""}, ${invoice.clientName}`;
    const href = `/projects/${invoice.projectId}/money`;
    if (invoice.status === "draft") {
      items.push({ id: `draft:${invoice.id}`, direction: "in", kind: "draft_invoice", label: `${invoice.title}, ${invoice.clientName}`, projectId: invoice.projectId, projectName: nameOf(invoice.projectId), amountCents: owing, date: invoice.dueDate, dueDate: invoice.dueDate, href });
      continue;
    }
    const expectation = expectationOf.get(invoice.id);
    items.push({ id: `invoice:${invoice.id}`, direction: "in", kind: "invoice", label: name, projectId: invoice.projectId, projectName: nameOf(invoice.projectId), amountCents: owing, date: expectation?.expectedDate ?? invoice.dueDate, dueDate: invoice.dueDate, href, invoiceId: invoice.id, likelihood: asLikelihood(expectation?.likelihood) });
  }

  // ----- Money in: not yet invoiced -----
  const invoicedBy = new Map<string, number>();
  const designFeeInvoicedBy = new Map<string, number>();
  for (const invoice of invoiceRows) {
    invoicedBy.set(invoice.projectId, (invoicedBy.get(invoice.projectId) ?? 0) + invoice.totalCents);
    if (/^design fee/i.test(invoice.title)) designFeeInvoicedBy.set(invoice.projectId, (designFeeInvoicedBy.get(invoice.projectId) ?? 0) + invoice.totalCents);
  }
  const committed = projectRows.filter((p) => p.stage !== "complete" && (committedStages.has(p.stage) || invoicedBy.has(p.id)));
  const offScheduleRows = invoiceRows.length
    ? await db.select({ invoiceId: invoiceLines.invoiceId, quantity: invoiceLines.quantity, unitCents: invoiceLines.unitCents }).from(invoiceLines).where(and(eq(invoiceLines.studioId, studioId), eq(invoiceLines.offSchedule, true), inArray(invoiceLines.invoiceId, invoiceRows.map((i) => i.id))))
    : [];
  const invoiceProject = new Map(invoiceRows.map((i) => [i.id, i.projectId]));
  const offScheduleBy = new Map<string, number>();
  for (const line of offScheduleRows) {
    const projectId = invoiceProject.get(line.invoiceId);
    if (projectId) offScheduleBy.set(projectId, (offScheduleBy.get(projectId) ?? 0) + line.quantity * line.unitCents);
  }
  const schedules = await Promise.all(committed.map((p) => loadSchedule(studioId, p.id)));
  const stillBy = new Map<string, number>();
  committed.forEach((project, i) => {
    // Lines that are not selected items, such as extra design hours, are sold on top of the selections.
    const still = Math.max(0, schedules[i].totals.sellCents + (offScheduleBy.get(project.id) ?? 0) - (invoicedBy.get(project.id) ?? 0));
    if (still <= 0) return;
    stillBy.set(project.id, still);
    const date = plans.get(project.id)?.stillToInvoiceDate ?? null;
    items.push({ id: `still:${project.id}`, direction: "in", kind: "still_to_invoice", label: "Selections Still to Invoice", projectId: project.id, projectName: project.name, amountCents: still, date, href: `/projects/${project.id}/money` });
  });

  // ----- Money in: the design fee on a signed agreement -----
  const designFeeBy = new Map<string, number>();
  const seen = new Set<string>();
  for (const agreement of agreementRows) {
    const projectId = agreement.projectId;
    // The newest signed agreement for a project is the one that stands.
    if (!projectId || seen.has(projectId)) continue;
    seen.add(projectId);
    const project = projectById.get(projectId);
    const plan = plans.get(projectId);
    if (!project || project.stage === "complete" || plan?.designFeeSettled) continue;
    const fee = feeBreakdown(agreement.content.fee.exGstCents, agreement.content.fee.gstRegistered, agreement.content.fee.depositBps);
    const invoiced = designFeeInvoicedBy.get(projectId) ?? 0;
    const depositLeft = Math.max(0, fee.depositCents - invoiced);
    const balanceLeft = Math.max(0, fee.incGstCents - Math.max(invoiced, fee.depositCents));
    const href = `/projects/${projectId}/money`;
    if (depositLeft > 0) items.push({ id: `fee-deposit:${agreement.id}`, direction: "in", kind: "design_fee", label: "Design Fee Deposit, Due on Signing", projectId, projectName: project.name, amountCents: depositLeft, date: agreement.signedAt ? brisbaneDate(agreement.signedAt) : null, href });
    if (balanceLeft > 0) {
      const worked = project.startDate ? businessDaysBefore(project.startDate, agreement.content.fee.balanceBusinessDays ?? 10) : null;
      items.push({ id: `fee-balance:${agreement.id}`, direction: "in", kind: "design_fee", label: "Balance of the Design Fee", projectId, projectName: project.name, amountCents: balanceLeft, date: plan?.designFeeBalanceDate ?? worked, href });
    }
    if (depositLeft + balanceLeft > 0) designFeeBy.set(projectId, depositLeft + balanceLeft);
  }

  // ----- Money in: approved variations not yet billed -----
  const variationBy = new Map<string, number>();
  if (variationRows.length) {
    const lines = await db.select().from(variationLines).where(and(eq(variationLines.studioId, studioId), inArray(variationLines.variationId, variationRows.map((v) => v.id))));
    for (const variation of variationRows) {
      const project = projectById.get(variation.projectId);
      if (!project || project.stage === "complete") continue;
      // Once a variation has changed the schedule, its items are part of the selections still to invoice. Only
      // its design hours and other amounts are counted here, so nothing is counted twice.
      const mine = lines.filter((l) => l.variationId === variation.id).map(asLine);
      const amount = variation.appliedAt ? variationInvoiceLines({ number: variation.number, lines: mine, gstRegistered: variation.gstRegistered, only: "off_schedule" }).reduce((sum, l) => sum + l.quantity * l.unitCents, 0) : variation.totalCents;
      if (amount === 0) continue;
      variationBy.set(project.id, (variationBy.get(project.id) ?? 0) + amount);
      items.push({ id: `variation:${variation.id}`, direction: "in", kind: "variation", label: `Variation ${variation.number}: ${variation.title}`, projectId: project.id, projectName: project.name, amountCents: amount, date: plans.get(project.id)?.stillToInvoiceDate ?? null, href: `/projects/${project.id}/variations/${variation.id}` });
    }
  }

  // ----- Money out: supplier deposits and balances, and bills -----
  for (const due of withoutBilledOrders(supplierDue, billRows.map((b) => b.requestId))) {
    items.push({ id: `${due.kind}:${due.requestId}`, direction: "out", kind: due.kind === "deposit" ? "supplier_deposit" : "supplier_balance", label: `${due.supplierName}${due.poNumber ? `, ${due.poNumber}` : ""}`, projectId: due.projectId, projectName: due.projectName, amountCents: due.amountCents, date: due.dueDate, dueDate: due.dueDate, href: `/projects/${due.projectId}/orders/${due.requestId}` });
  }
  for (const bill of billRows) {
    const owing = outstanding(bill);
    if (owing <= 0 || bill.status === "paid") continue;
    items.push({ id: `bill:${bill.id}`, direction: "out", kind: "bill", label: `${bill.supplierName}, ${bill.reference}`, projectId: bill.projectId, projectName: nameOf(bill.projectId), amountCents: owing, date: bill.dueDate, dueDate: bill.dueDate, href: `/projects/${bill.projectId}/money` });
  }

  const plannedIds = [...new Set([...stillBy.keys(), ...variationBy.keys(), ...designFeeBy.keys()])];
  return {
    items,
    projects: projectRows.filter((p) => items.some((i) => i.projectId === p.id)).map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    planned: plannedIds
      .map((projectId) => ({ projectId, projectName: nameOf(projectId), stillToInvoiceCents: stillBy.get(projectId) ?? 0, variationCents: variationBy.get(projectId) ?? 0, designFeeCents: designFeeBy.get(projectId) ?? 0, plan: plans.get(projectId) ?? null }))
      .sort((a, b) => a.projectName.localeCompare(b.projectName)),
  };
}

/** Money in and out recorded after a day, for moving the opening balance on to today. A card payment is counted once. */
async function movementsSince(studioId: string, date: string) {
  const [paid, cards] = await Promise.all([
    db.select({ invoiceId: payments.invoiceId, billId: payments.billId, xeroPaymentId: payments.xeroPaymentId, paidOn: payments.paidOn, amountCents: payments.amountCents }).from(payments).where(and(eq(payments.studioId, studioId), gt(payments.paidOn, date))),
    db.select({ paidAt: cardPayments.paidAt, amountCents: cardPayments.amountCents, xeroPaymentId: cardPayments.xeroPaymentId }).from(cardPayments).where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.status, "paid"))),
  ]);
  const fromCard = new Set(cards.flatMap((c) => (c.xeroPaymentId ? [c.xeroPaymentId] : [])));
  const moved: { direction: "in" | "out"; date: string; amountCents: number }[] = [];
  for (const c of cards) if (c.paidAt) moved.push({ direction: "in", date: brisbaneDate(c.paidAt), amountCents: c.amountCents });
  for (const p of paid) {
    if (p.invoiceId && !fromCard.has(p.xeroPaymentId)) moved.push({ direction: "in", date: p.paidOn, amountCents: p.amountCents });
    else if (!p.invoiceId && p.billId) moved.push({ direction: "out", date: p.paidOn, amountCents: p.amountCents });
  }
  return moved;
}

export type StudioForecast = { forecast: Forecast; data: CashflowData; opening: OpeningBalance | null; startCents: number | null; today: string };

/** The studio's forecast. With a project chosen the opening balance is left out, since a bank balance belongs to the whole studio. */
export async function studioForecast(studioId: string, options: { view?: "weeks" | "months"; projectId?: string | null; countUnsure?: boolean; today?: string } = {}): Promise<StudioForecast> {
  const today = options.today ?? brisbaneToday();
  const [data, opening] = await Promise.all([loadCashflowItems(studioId, today), getOpeningBalance(studioId)]);
  const projectId = options.projectId && data.projects.some((p) => p.id === options.projectId) ? options.projectId : null;
  const startCents = opening && !projectId ? balanceToday(opening, await movementsSince(studioId, opening.date), today) : null;
  return { forecast: buildForecast({ items: data.items, today, view: options.view, startCents, countUnsure: options.countUnsure, projectId }), data, opening, startCents, today };
}

/**
 * The next four weeks of cash for the dashboard: money in, money out, the net and the lowest point.
 * Pass the result to NextFourWeeksCash in components/finance/next-four-weeks.tsx. Only for people with
 * projects.view_costs.
 */
export async function nextFourWeeksCash(studioId: string): Promise<NextFourWeeks> {
  const { forecast } = await studioForecast(studioId, { view: "weeks" });
  return nextFourWeeks(forecast);
}
