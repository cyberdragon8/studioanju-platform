"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { billLines, bills, invoiceLines, invoices, supplierRequestLines } from "@/lib/db/schema";
import { marginGate } from "@/lib/finance/margin-guard";
import { getRequest } from "@/lib/orders/queries";
import { parseMoney } from "@/lib/pricing/money";
import { getProject } from "@/lib/projects/queries";
import { allowRequest } from "@/lib/security/rate-limit";
import { scheduleInvoicedCents } from "@/lib/time/burn";
import { newBillSchema, newInvoiceSchema } from "@/lib/validation/accounting";
import { addWaitingVariations } from "@/lib/variations/workflow";
import { draftBill, draftInvoice, todayInBrisbane, type InvoiceRequest } from "@/lib/xero/drafts";
import { invoiceableItems } from "@/lib/xero/queries";
import { payBills, pushBill, pushInvoice, refreshOpen, xeroProblem } from "@/lib/xero/sync";
import { invoicePoaProblem } from "@/lib/pricing/poa";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project, invoice or bill no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, targetType: string, targetId: string) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType, targetId });

// Invoices and bills show what the studio pays suppliers, so both permissions are needed.
async function scope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs")) return null;
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}
// Sends to Xero are limited per person, so a stuck button cannot flood the studio's Xero allowance.
const withinLimit = (ctx: StudioContext) => allowRequest(`xero:${ctx.user.id}`, 40, 60);
const busy = fail("That is a lot of requests to Xero in a short time. Wait a minute and try again.");

export async function createInvoice(projectId: string, input: unknown, marginAck?: unknown) {
  reindexSoon({ type: "invoice", projectId });
  const parsed = newInvoiceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId);
  if (!s) return missing;
  const v = parsed.data;
  const clientId = s.project.clientId;
  if (!clientId) return fail("This project has no client. Add one on the project's edit screen before invoicing.");
  const today = todayInBrisbane();
  if (v.dueDate < today) return { ok: false as const, fieldErrors: { dueDate: ["The due date cannot be in the past"] } };
  // An invoice from the selections bills their prices, so the project's margin is checked first.
  const stop = await marginGate(s.ctx, s.project, "create_invoice", marginAck);
  if (stop) return stop;

  const [{ items, unpriced }, earlier] = await Promise.all([
    invoiceableItems(s.ctx.studio.id, projectId),
    db.select({ id: invoices.id, total: invoices.totalCents }).from(invoices).where(and(eq(invoices.studioId, s.ctx.studio.id), eq(invoices.projectId, projectId), ne(invoices.status, "voided"))),
  ]);
  // A Price on Application item cannot be billed at $0 or left off quietly. A price has to be entered first.
  const poa = invoicePoaProblem(unpriced);
  if (poa) return fail(poa);
  // Lines that are not selected items, such as extra design hours, do not use up what is left to invoice.
  const offSchedule = earlier.length ? await db.select({ invoiceId: invoiceLines.invoiceId, quantity: invoiceLines.quantity, unitCents: invoiceLines.unitCents }).from(invoiceLines).where(and(eq(invoiceLines.studioId, s.ctx.studio.id), inArray(invoiceLines.invoiceId, earlier.map((e) => e.id)), eq(invoiceLines.offSchedule, true))) : [];
  const alreadyInvoicedCents = scheduleInvoicedCents(earlier.map((e) => ({ totalCents: e.total, offScheduleCents: offSchedule.filter((l) => l.invoiceId === e.id).reduce((sum, l) => sum + l.quantity * l.unitCents, 0) })));
  const request: InvoiceRequest = v.kind === "final" ? { kind: "final" } : v.basis === "percent" ? { kind: v.kind, basis: "percent", percentBps: Math.round(Number(v.percent) * 100) } : { kind: v.kind, basis: "amount", amountCents: parseMoney(v.amount) ?? 0 };
  const draft = draftInvoice({ request, projectName: s.project.name, items, alreadyInvoicedCents });
  if (!draft.ok) return fail(draft.problem);

  const [invoice] = await db
    .insert(invoices)
    .values({ studioId: s.ctx.studio.id, projectId, clientId, kind: v.kind, title: draft.title, issueDate: today, dueDate: v.dueDate, totalCents: draft.totalCents, createdBy: s.ctx.user.id })
    .returning({ id: invoices.id });
  await db.insert(invoiceLines).values(draft.lines.map((line, i) => ({ studioId: s.ctx.studio.id, invoiceId: invoice.id, slotId: line.slotId, description: line.description, quantity: line.quantity, unitCents: line.unitCents, sortOrder: i })));
  // Approved variations marked for the next invoice bring their design hours and other amounts onto this one.
  await addWaitingVariations(s.ctx.studio.id, projectId, invoice.id);
  await log(s.ctx, "invoice.created", "invoice", invoice.id);
  return { ok: true as const, invoiceId: invoice.id };
}

export async function sendInvoiceToXero(projectId: string, invoiceId: string) {
  reindexSoon({ type: "invoice", id: invoiceId });
  const s = await scope(projectId);
  if (!s || !uuid.safeParse(invoiceId).success) return missing;
  const [invoice] = await db.select().from(invoices).where(and(eq(invoices.studioId, s.ctx.studio.id), eq(invoices.projectId, projectId), eq(invoices.id, invoiceId))).limit(1);
  if (!invoice) return missing;
  if (invoice.status !== "draft") return fail("That invoice has already been sent to Xero.");
  // Xero takes money owed back to a client as a credit note, not as an invoice with a negative total.
  if (invoice.totalCents <= 0) return fail("This is a credit, and Xero does not take a credit as an invoice. Raise the credit note in Xero, or delete this draft and add the variation to the next invoice.");
  if (!(await withinLimit(s.ctx))) return busy;
  try {
    await pushInvoice(s.ctx.studio.id, invoiceId);
  } catch (error) {
    return fail(xeroProblem(error));
  }
  await log(s.ctx, "invoice.sent_to_xero", "invoice", invoiceId);
  return { ok: true as const };
}

// Only a draft can be deleted here. Once it is in Xero it is voided there, and that shows here.
export async function deleteInvoice(projectId: string, invoiceId: string) {
  reindexSoon({ type: "invoice", id: invoiceId });
  const s = await scope(projectId);
  if (!s || !uuid.safeParse(invoiceId).success) return missing;
  const removed = await db.delete(invoices).where(and(eq(invoices.studioId, s.ctx.studio.id), eq(invoices.projectId, projectId), eq(invoices.id, invoiceId), eq(invoices.status, "draft"))).returning({ id: invoices.id });
  if (!removed.length) return fail("Only a draft can be deleted. To cancel an invoice that is in Xero, void it in Xero.");
  await log(s.ctx, "invoice.deleted", "invoice", invoiceId);
  return { ok: true as const };
}

export async function createBill(projectId: string, input: unknown) {
  reindexSoon({ type: "bill", projectId });
  const parsed = newBillSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId);
  if (!s) return missing;
  const v = parsed.data;
  const found = await getRequest(s.ctx.studio.id, v.requestId);
  if (!found || found.request.projectId !== projectId || found.request.kind !== "order" || found.request.status === "draft") return { ok: false as const, fieldErrors: { requestId: ["Choose a purchase order that has been sent"] } };
  const [existing] = await db.select({ id: bills.id }).from(bills).where(and(eq(bills.studioId, s.ctx.studio.id), eq(bills.requestId, v.requestId))).limit(1);
  if (existing) return { ok: false as const, fieldErrors: { requestId: ["That purchase order already has a bill"] } };

  const orderLines = await db.select().from(supplierRequestLines).where(and(eq(supplierRequestLines.studioId, s.ctx.studio.id), eq(supplierRequestLines.requestId, v.requestId)));
  const totalCents = parseMoney(v.total) ?? 0;
  const lines = draftBill({ poNumber: found.request.poNumber, totalCents, lines: orderLines.map((l) => ({ description: `${l.productName}${l.sku ? ` (${l.sku})` : ""}, ${l.roomName}`.slice(0, 500), quantity: l.quantity, unitCostCents: l.unitCostCents })) });
  const [bill] = await db
    .insert(bills)
    .values({ studioId: s.ctx.studio.id, projectId, supplierId: found.request.supplierId, requestId: v.requestId, supplierReference: v.supplierReference, issueDate: v.issueDate, dueDate: v.dueDate, totalCents, createdBy: s.ctx.user.id })
    .returning({ id: bills.id });
  await db.insert(billLines).values(lines.map((line, i) => ({ studioId: s.ctx.studio.id, billId: bill.id, description: line.description, quantity: line.quantity, unitCents: line.unitCents, sortOrder: i })));
  await log(s.ctx, "bill.created", "bill", bill.id);
  return { ok: true as const, billId: bill.id };
}

async function billIn(s: NonNullable<Awaited<ReturnType<typeof scope>>>, projectId: string, billId: string) {
  if (!uuid.safeParse(billId).success) return null;
  const [bill] = await db.select().from(bills).where(and(eq(bills.studioId, s.ctx.studio.id), eq(bills.projectId, projectId), eq(bills.id, billId))).limit(1);
  return bill ?? null;
}

export async function sendBillToXero(projectId: string, billId: string) {
  reindexSoon({ type: "bill", id: billId });
  const s = await scope(projectId);
  const bill = s ? await billIn(s, projectId, billId) : null;
  if (!s || !bill) return missing;
  if (bill.status !== "draft") return fail("That bill has already been sent to Xero.");
  if (!(await withinLimit(s.ctx))) return busy;
  try {
    await pushBill(s.ctx.studio.id, billId, { approve: false });
  } catch (error) {
    return fail(xeroProblem(error));
  }
  await log(s.ctx, "bill.sent_to_xero", "bill", billId);
  return { ok: true as const };
}

// Approving a bill says it is right and can be paid. Only studio admins can.
export async function approveBill(projectId: string, billId: string) {
  reindexSoon({ type: "bill", id: billId });
  const s = await scope(projectId);
  const bill = s ? await billIn(s, projectId, billId) : null;
  if (!s || !bill) return missing;
  if (!can({ platformRole: s.ctx.user.platformRole, role: s.ctx.role }, "studio.manage_accounting")) return fail("Only a studio admin can approve a bill for payment.");
  if (bill.status !== "in_xero") return fail("Only a bill that is in Xero and waiting for approval can be approved.");
  if (!(await withinLimit(s.ctx))) return busy;
  try {
    await pushBill(s.ctx.studio.id, billId, { approve: true });
  } catch (error) {
    return fail(xeroProblem(error));
  }
  await log(s.ctx, "bill.approved", "bill", billId);
  return { ok: true as const };
}

export async function deleteBill(projectId: string, billId: string) {
  reindexSoon({ type: "bill", id: billId });
  const s = await scope(projectId);
  if (!s || !uuid.safeParse(billId).success) return missing;
  const removed = await db.delete(bills).where(and(eq(bills.studioId, s.ctx.studio.id), eq(bills.projectId, projectId), eq(bills.id, billId), eq(bills.status, "draft"))).returning({ id: bills.id });
  if (!removed.length) return fail("Only a draft can be deleted. To cancel a bill that is in Xero, void it in Xero.");
  await log(s.ctx, "bill.deleted", "bill", billId);
  return { ok: true as const };
}

// Adds every chosen approved bill to one Xero batch payment. Only studio admins can.
export async function payApprovedBills(projectId: string, billIds: unknown) {
  reindexSoon({ type: "bill", projectId });
  const ids = z.array(uuid).min(1).max(50).safeParse(billIds);
  const s = await scope(projectId);
  if (!s) return missing;
  if (!ids.success) return fail("Choose at least one approved bill to pay.");
  if (!can({ platformRole: s.ctx.user.platformRole, role: s.ctx.role }, "studio.manage_accounting")) return fail("Only a studio admin can pay bills.");
  const mine = await db.select({ id: bills.id }).from(bills).where(and(eq(bills.studioId, s.ctx.studio.id), eq(bills.projectId, projectId), inArray(bills.id, ids.data), eq(bills.status, "approved")));
  if (!mine.length) return fail("None of those bills are approved and waiting to be paid.");
  if (!(await withinLimit(s.ctx))) return busy;
  try {
    const result = await payBills(s.ctx.studio.id, mine.map((b) => b.id));
    await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "bills.batch_payment", targetType: "project", targetId: projectId, meta: { bills: result.paid } });
    return { ok: true as const, paid: result.paid };
  } catch (error) {
    return fail(xeroProblem(error));
  }
}

export async function refreshFromXero(projectId: string) {
  reindexSoon({ type: "invoice", projectId });
  const s = await scope(projectId);
  if (!s) return missing;
  if (!(await withinLimit(s.ctx))) return busy;
  try {
    const result = await refreshOpen(s.ctx.studio.id, projectId);
    return { ok: true as const, ...result };
  } catch (error) {
    return fail(xeroProblem(error));
  }
}
