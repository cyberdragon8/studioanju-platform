import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { bills, cardPayments, clients, invoices, payments, projects, studioFinanceSettings, suppliers } from "@/lib/db/schema";
import { summariseBudget } from "@/lib/pricing/budget";
import { loadSchedule } from "@/lib/selection/queries";
import { combinePayments, type ProjectPlan } from "./figures";
import { brisbaneDate } from "./periods";
import { defaultFinanceSettings, financeSettingsFrom, type FinanceSettings } from "./settings";
import { notPractice, notPracticeProject } from "@/lib/learn/practice";
import { safeError } from "@/lib/log/safe-error";

// Every query takes the studio id and filters on it. Trade cost and margin never leave the studio.

export async function getFinanceSettings(studioId: string): Promise<FinanceSettings> {
  try {
    const [row] = await db.select().from(studioFinanceSettings).where(eq(studioFinanceSettings.studioId, studioId)).limit(1);
    return financeSettingsFrom(row);
  } catch (error) {
    // Money screens keep working on the defaults if the settings cannot be read.
    console.error("Reading finance settings failed", safeError(error));
    return defaultFinanceSettings;
  }
}

// Every invoice, bill and payment the studio has, with the names the Finance page shows beside them.
export async function loadStudioFinance(studioId: string) {
  const [invoiceRows, billRows, paymentRows, cardRows, projectRows] = await Promise.all([
    db
      .select({ id: invoices.id, projectId: invoices.projectId, kind: invoices.kind, title: invoices.title, status: invoices.status, issueDate: invoices.issueDate, dueDate: invoices.dueDate, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents, xeroNumber: invoices.xeroNumber, clientName: clients.name })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(and(eq(invoices.studioId, studioId), notPracticeProject(invoices.projectId))),
    db
      .select({ id: bills.id, projectId: bills.projectId, status: bills.status, issueDate: bills.issueDate, dueDate: bills.dueDate, totalCents: bills.totalCents, amountPaidCents: bills.amountPaidCents, supplierReference: bills.supplierReference, xeroBatchPaymentId: bills.xeroBatchPaymentId, supplierName: suppliers.name })
      .from(bills)
      .innerJoin(suppliers, eq(bills.supplierId, suppliers.id))
      .where(and(eq(bills.studioId, studioId), notPracticeProject(bills.projectId))),
    db.select({ id: payments.id, invoiceId: payments.invoiceId, billId: payments.billId, xeroPaymentId: payments.xeroPaymentId, paidOn: payments.paidOn, amountCents: payments.amountCents }).from(payments).where(eq(payments.studioId, studioId)),
    db.select({ id: cardPayments.id, invoiceId: cardPayments.invoiceId, status: cardPayments.status, paidAt: cardPayments.paidAt, amountCents: cardPayments.amountCents, xeroPaymentId: cardPayments.xeroPaymentId }).from(cardPayments).where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.status, "paid"))),
    db
      .select({ id: projects.id, name: projects.name, stage: projects.stage, budgetCents: projects.budgetCents, gstInclusive: projects.gstInclusive, targetMarginBps: projects.targetMarginBps, clientName: clients.name })
      .from(projects)
      .leftJoin(clients, eq(projects.clientId, clients.id))
      .where(and(eq(projects.studioId, studioId), notPractice())),
  ]);

  const movements = combinePayments({
    xeroPayments: paymentRows,
    cardPayments: cardRows.map((c) => ({ ...c, paidOn: c.paidAt ? brisbaneDate(c.paidAt) : null })),
    invoiceProjects: new Map(invoiceRows.map((i) => [i.id, i.projectId])),
    bills: new Map(billRows.map((b) => [b.id, { projectId: b.projectId, batch: Boolean(b.xeroBatchPaymentId) }])),
  });
  return { invoices: invoiceRows, bills: billRows, movements, projects: projectRows };
}

// What a project planned to sell and earn, from its selections, and its budget before GST.
export async function projectPlan(studioId: string, project: { id: string; budgetCents: number | null; gstInclusive: boolean; targetMarginBps: number }): Promise<ProjectPlan> {
  const schedule = await loadSchedule(studioId, project.id);
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: [] });
  return {
    budgetExGstCents: budget.hasBudget ? budget.exGst : null,
    plannedSellCents: schedule.totals.sellCents,
    plannedSellExGstCents: schedule.totals.sellExGstCents,
    plannedMarginExGstCents: schedule.totals.marginExGstCents,
    targetMarginBps: project.targetMarginBps,
  };
}
