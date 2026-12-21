import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { billLines, bills, cardPayments, clients, invoiceLines, invoices, payments, projects, suppliers, xeroConnections, xeroLinks, xeroSyncLog } from "@/lib/db/schema";
import { formatMoney } from "@/lib/pricing/money";
import { getConnection, xero, XeroError, XeroReconnectError, type XeroConnection } from "./client";
import { batchPaymentPayload, billPayload, cardPaymentPayload, contactPayload, invoicePayload, localStatus, parseXeroDocument, whereValue, type XeroDocumentState, type XeroMapping } from "./payloads";
import type { XeroEvent } from "./webhook";
import { safeError } from "@/lib/log/safe-error";

// Everything that moves records between the studio and Xero. Each step is safe to run twice: contacts are
// matched before they are created, documents are updated once they have a Xero id, and every send carries a
// key so Xero ignores a repeat.

export const mappingOf = (c: XeroConnection): XeroMapping => ({
  salesAccountCode: c.salesAccountCode,
  purchasesAccountCode: c.purchasesAccountCode,
  salesTaxType: c.salesTaxType,
  purchasesTaxType: c.purchasesTaxType,
  trackingCategoryName: c.trackingCategoryName,
  brandingThemeId: c.brandingThemeId,
  approveInvoices: c.approveInvoices,
});

export async function logSync(studioId: string, entry: { action: string; targetType?: string; targetId?: string; ok: boolean; message: string }) {
  await db.insert(xeroSyncLog).values({ studioId, ...entry, message: entry.message.slice(0, 500) }).catch((error) => console.error("Xero sync log failed", safeError(error)));
}

// The message shown to the person, whatever went wrong.
export const xeroProblem = (error: unknown) =>
  error instanceof XeroReconnectError ? "Xero needs to be connected again. A studio admin can do this in Accounting settings." : error instanceof XeroError ? error.message : error instanceof Error && /accounting settings/i.test(error.message) ? error.message : "That could not be sent to Xero. Try again shortly.";

const refused = (error: unknown) => error instanceof XeroError && error.status >= 400 && error.status < 500;

async function connected(studioId: string): Promise<XeroConnection> {
  const connection = await getConnection(studioId);
  if (!connection || connection.status !== "connected") throw new XeroReconnectError("Xero is not connected");
  return connection;
}

// Finds or creates the Xero contact for a client or supplier. A contact with the same name is reused.
export async function ensureContact(studioId: string, kind: "client" | "supplier", localId: string): Promise<string> {
  const [link] = await db.select().from(xeroLinks).where(and(eq(xeroLinks.studioId, studioId), eq(xeroLinks.kind, kind), eq(xeroLinks.localId, localId))).limit(1);
  if (link) return link.xeroId;

  let details: Parameters<typeof contactPayload>[0];
  if (kind === "client") {
    const [client] = await db.select().from(clients).where(and(eq(clients.studioId, studioId), eq(clients.id, localId))).limit(1);
    if (!client) throw new Error("That client no longer exists");
    details = { name: client.name, email: client.email, phone: client.phone, address: client.address, isSupplier: false };
  } else {
    const [supplier] = await db.select().from(suppliers).where(and(eq(suppliers.studioId, studioId), eq(suppliers.id, localId))).limit(1);
    if (!supplier) throw new Error("That supplier no longer exists");
    details = { name: supplier.name, email: supplier.orderEmail, phone: supplier.phone, address: null, isSupplier: true, accountNumber: null };
  }

  const found = await xero<{ Contacts?: { ContactID: string; ContactStatus?: string }[] }>(studioId, "GET", `/Contacts?where=${encodeURIComponent(`Name==${whereValue(details.name.trim())}`)}`);
  let xeroId = found.Contacts?.find((c) => c.ContactStatus !== "ARCHIVED")?.ContactID;
  const matched = Boolean(xeroId);
  if (!xeroId) {
    const created = await xero<{ Contacts?: { ContactID: string }[] }>(studioId, "POST", "/Contacts", { Contacts: [contactPayload(details)] }, { idempotencyKey: `contact-${kind}-${localId}` });
    xeroId = created.Contacts?.[0]?.ContactID;
  }
  if (!xeroId) throw new XeroError("Xero did not return the contact. Try again shortly.", 502);
  await db.insert(xeroLinks).values({ studioId, kind, localId, xeroId }).onConflictDoNothing();
  await logSync(studioId, { action: matched ? "contact.matched" : "contact.created", targetType: kind, targetId: localId, ok: true, message: `${details.name} ${matched ? "matched to an existing Xero contact" : "created in Xero"}.` });
  return xeroId;
}

// Makes sure the project exists as an option of the chosen tracking category. If that cannot be done the
// document is sent without tracking, since a missing option would make Xero refuse the whole document.
async function trackingFor(studioId: string, mapping: XeroMapping, projectName: string): Promise<XeroMapping> {
  if (!mapping.trackingCategoryName) return mapping;
  try {
    const data = await xero<{ TrackingCategories?: { TrackingCategoryID: string; Name: string; Options?: { Name: string }[] }[] }>(studioId, "GET", "/TrackingCategories");
    const category = data.TrackingCategories?.find((c) => c.Name === mapping.trackingCategoryName);
    if (!category) throw new Error("The tracking category chosen in settings no longer exists in Xero");
    const option = projectName.slice(0, 100);
    if (!category.Options?.some((o) => o.Name.toLowerCase() === option.toLowerCase())) await xero(studioId, "PUT", `/TrackingCategories/${category.TrackingCategoryID}/Options`, { Name: option });
    return mapping;
  } catch (error) {
    if (error instanceof XeroReconnectError) throw error;
    await logSync(studioId, { action: "tracking.skipped", ok: false, message: `Sent without project tracking: ${error instanceof Error ? error.message : "the tracking option could not be added"}` });
    return { ...mapping, trackingCategoryName: null };
  }
}

async function savePayments(studioId: string, target: { invoiceId: string } | { billId: string }, state: XeroDocumentState) {
  if (!state.payments.length) return;
  await db
    .insert(payments)
    .values(state.payments.map((p) => ({ studioId, ...target, xeroPaymentId: p.xeroPaymentId, paidOn: p.paidOn, amountCents: p.amountCents })))
    .onConflictDoNothing();
}

// Card payments received here that Xero has not recorded yet. They are added to what Xero says has been paid,
// so reading an invoice back from Xero never makes a card payment look unpaid while it waits to be recorded.
async function withCardPayments(studioId: string, invoiceId: string, state: XeroDocumentState): Promise<XeroDocumentState> {
  const [row] = await db
    .select({ cents: sql<number>`coalesce(sum(${cardPayments.amountCents}), 0)::int` })
    .from(cardPayments)
    .where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.invoiceId, invoiceId), eq(cardPayments.status, "paid"), isNull(cardPayments.xeroPaymentId)));
  const waiting = Number(row?.cents ?? 0);
  return waiting > 0 ? { ...state, amountPaidCents: Math.min(state.totalCents, state.amountPaidCents + waiting) } : state;
}

// Sends a client invoice to Xero, or updates it there if it has already been sent.
export async function pushInvoice(studioId: string, invoiceId: string): Promise<void> {
  const [row] = await db
    .select({ invoice: invoices, projectName: projects.name })
    .from(invoices)
    .innerJoin(projects, eq(invoices.projectId, projects.id))
    .where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId)))
    .limit(1);
  if (!row) throw new Error("That invoice no longer exists");
  const { invoice, projectName } = row;
  try {
    const connection = await connected(studioId);
    const lines = await db.select().from(invoiceLines).where(and(eq(invoiceLines.studioId, studioId), eq(invoiceLines.invoiceId, invoiceId))).orderBy(invoiceLines.sortOrder);
    const contactId = await ensureContact(studioId, "client", invoice.clientId);
    const mapping = await trackingFor(studioId, mappingOf(connection), projectName);
    const payload = invoicePayload({ contactId, lines, issueDate: invoice.issueDate, dueDate: invoice.dueDate, reference: invoice.title, projectName, mapping, xeroInvoiceId: invoice.xeroInvoiceId });
    const result = await xero<{ Invoices?: unknown[] }>(studioId, "POST", "/Invoices", { Invoices: [payload] }, { idempotencyKey: `invoice-${invoice.id}-${invoice.updatedAt.getTime()}` });
    const sent = parseXeroDocument(result.Invoices?.[0]);
    if (!sent) throw new XeroError("Xero did not return the invoice. Check Xero before trying again.", 502);
    const state = await withCardPayments(studioId, invoiceId, sent);

    // An approved invoice has a page where the client can view and pay it.
    let onlineUrl = invoice.onlineUrl;
    if (state.xeroStatus === "AUTHORISED" && !onlineUrl) {
      const online = await xero<{ OnlineInvoices?: { OnlineInvoiceUrl?: string }[] }>(studioId, "GET", `/Invoices/${state.xeroInvoiceId}/OnlineInvoice`).catch(() => null);
      onlineUrl = online?.OnlineInvoices?.[0]?.OnlineInvoiceUrl ?? null;
    }
    await db
      .update(invoices)
      .set({ status: localStatus("invoice", state), xeroInvoiceId: state.xeroInvoiceId, xeroNumber: state.number, xeroStatus: state.xeroStatus, amountPaidCents: state.amountPaidCents, onlineUrl, syncedAt: new Date(), syncError: null })
      .where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId)));
    await savePayments(studioId, { invoiceId }, state);
    await logSync(studioId, { action: "invoice.sent", targetType: "invoice", targetId: invoiceId, ok: true, message: `Invoice ${state.number ?? ""} for ${projectName} sent to Xero as ${state.xeroStatus === "AUTHORISED" ? "approved" : "a draft"}.` });
  } catch (error) {
    const message = xeroProblem(error);
    // After a definite refusal the next try is a new request. After a timeout it stays the same request,
    // so Xero will not create the invoice twice if the first try did get through.
    await db.update(invoices).set({ syncError: message, ...(refused(error) ? { updatedAt: new Date() } : {}) }).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId)));
    await logSync(studioId, { action: "invoice.sent", targetType: "invoice", targetId: invoiceId, ok: false, message });
    throw error;
  }
}

// Sends a supplier bill to Xero awaiting approval, or approved when approve is set.
export async function pushBill(studioId: string, billId: string, options: { approve: boolean }): Promise<void> {
  const [row] = await db
    .select({ bill: bills, projectName: projects.name })
    .from(bills)
    .innerJoin(projects, eq(bills.projectId, projects.id))
    .where(and(eq(bills.studioId, studioId), eq(bills.id, billId)))
    .limit(1);
  if (!row) throw new Error("That bill no longer exists");
  const { bill, projectName } = row;
  try {
    const connection = await connected(studioId);
    const lines = await db.select().from(billLines).where(and(eq(billLines.studioId, studioId), eq(billLines.billId, billId))).orderBy(billLines.sortOrder);
    const contactId = await ensureContact(studioId, "supplier", bill.supplierId);
    const mapping = await trackingFor(studioId, mappingOf(connection), projectName);
    const payload = billPayload({ contactId, lines, issueDate: bill.issueDate, dueDate: bill.dueDate, supplierReference: bill.supplierReference, projectName, mapping, xeroInvoiceId: bill.xeroInvoiceId, approved: options.approve });
    const result = await xero<{ Invoices?: unknown[] }>(studioId, "POST", "/Invoices", { Invoices: [payload] }, { idempotencyKey: `bill-${bill.id}-${options.approve ? "approved" : "submitted"}-${bill.updatedAt.getTime()}` });
    const state = parseXeroDocument(result.Invoices?.[0]);
    if (!state) throw new XeroError("Xero did not return the bill. Check Xero before trying again.", 502);
    await db
      .update(bills)
      .set({ status: localStatus("bill", state), xeroInvoiceId: state.xeroInvoiceId, xeroStatus: state.xeroStatus, amountPaidCents: state.amountPaidCents, syncedAt: new Date(), syncError: null })
      .where(and(eq(bills.studioId, studioId), eq(bills.id, billId)));
    await savePayments(studioId, { billId }, state);
    await logSync(studioId, { action: options.approve ? "bill.approved" : "bill.sent", targetType: "bill", targetId: billId, ok: true, message: `Bill ${bill.supplierReference} for ${projectName} ${options.approve ? "approved in Xero" : "sent to Xero for approval"}.` });
  } catch (error) {
    const message = xeroProblem(error);
    await db.update(bills).set({ syncError: message, ...(refused(error) ? { updatedAt: new Date() } : {}) }).where(and(eq(bills.studioId, studioId), eq(bills.id, billId)));
    await logSync(studioId, { action: options.approve ? "bill.approved" : "bill.sent", targetType: "bill", targetId: billId, ok: false, message });
    throw error;
  }
}

// Reads one invoice or bill back from Xero and updates its status, amount paid and payments here.
// Returns false when the document is not one of ours.
export async function refreshDocument(studioId: string, xeroInvoiceId: string): Promise<boolean> {
  const [invoice] = await db.select().from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.xeroInvoiceId, xeroInvoiceId))).limit(1);
  const [bill] = invoice ? [] : await db.select().from(bills).where(and(eq(bills.studioId, studioId), eq(bills.xeroInvoiceId, xeroInvoiceId))).limit(1);
  if (!invoice && !bill) return false;
  const result = await xero<{ Invoices?: unknown[] }>(studioId, "GET", `/Invoices/${encodeURIComponent(xeroInvoiceId)}`);
  const read = parseXeroDocument(result.Invoices?.[0]);
  if (!read) return false;
  const state = invoice ? await withCardPayments(studioId, invoice.id, read) : read;

  if (invoice) {
    const status = localStatus("invoice", state);
    let onlineUrl = invoice.onlineUrl;
    if (state.xeroStatus === "AUTHORISED" && !onlineUrl) {
      const online = await xero<{ OnlineInvoices?: { OnlineInvoiceUrl?: string }[] }>(studioId, "GET", `/Invoices/${state.xeroInvoiceId}/OnlineInvoice`).catch(() => null);
      onlineUrl = online?.OnlineInvoices?.[0]?.OnlineInvoiceUrl ?? null;
    }
    await db.update(invoices).set({ status, xeroStatus: state.xeroStatus, xeroNumber: state.number ?? invoice.xeroNumber, amountPaidCents: state.amountPaidCents, onlineUrl, syncedAt: new Date(), syncError: null }).where(eq(invoices.id, invoice.id));
    await savePayments(studioId, { invoiceId: invoice.id }, state);
    if (status !== invoice.status || state.amountPaidCents !== invoice.amountPaidCents) await logSync(studioId, { action: "invoice.updated", targetType: "invoice", targetId: invoice.id, ok: true, message: `Invoice ${state.number ?? ""} is now ${status.replace("_", " ")} in Xero.` });
  } else if (bill) {
    const status = localStatus("bill", state);
    await db.update(bills).set({ status, xeroStatus: state.xeroStatus, amountPaidCents: state.amountPaidCents, syncedAt: new Date(), syncError: null }).where(eq(bills.id, bill.id));
    await savePayments(studioId, { billId: bill.id }, state);
    if (status !== bill.status || state.amountPaidCents !== bill.amountPaidCents) await logSync(studioId, { action: "bill.updated", targetType: "bill", targetId: bill.id, ok: true, message: `Bill ${bill.supplierReference} is now ${status.replace("_", " ")} in Xero.` });
  }
  return true;
}

const OPEN = ["in_xero", "approved", "part_paid"];

// Checks every invoice and bill that is still waiting on something in Xero. Run daily as a backstop for
// webhooks, and from the Refresh button. A project can be given to limit it.
export async function refreshOpen(studioId: string, projectId?: string): Promise<{ checked: number; failed: number }> {
  // Card payments waiting to be recorded go first, so what is read back already includes them.
  await pushQueuedCardPayments(studioId);
  const scope = <T extends typeof invoices | typeof bills>(t: T) => and(eq(t.studioId, studioId), inArray(t.status, OPEN), ...(projectId ? [eq(t.projectId, projectId)] : []));
  const [openInvoices, openBills] = await Promise.all([
    db.select({ id: invoices.xeroInvoiceId }).from(invoices).where(scope(invoices)).limit(150),
    db.select({ id: bills.xeroInvoiceId }).from(bills).where(scope(bills)).limit(150),
  ]);
  let checked = 0;
  let failed = 0;
  for (const { id } of [...openInvoices, ...openBills]) {
    if (!id) continue;
    try {
      await refreshDocument(studioId, id);
      checked++;
    } catch (error) {
      if (error instanceof XeroReconnectError) throw error;
      failed++;
    }
  }
  return { checked, failed };
}

// Xero tells us an invoice or bill has changed. Each one that is ours is read back.
export async function handleXeroEvents(events: XeroEvent[]): Promise<void> {
  for (const event of events) {
    if (event.category !== "INVOICE") continue;
    const [connection] = await db.select({ studioId: xeroConnections.studioId }).from(xeroConnections).where(and(eq(xeroConnections.tenantId, event.tenantId), eq(xeroConnections.status, "connected"))).limit(1);
    if (!connection) continue;
    await refreshDocument(connection.studioId, event.resourceId).catch((error) => console.error("Xero webhook refresh failed", safeError(error)));
  }
}

// Pays several approved bills in one Xero batch payment. Xero records them as paid and produces the bank
// file. The money itself moves when that file is loaded into the bank.
export async function payBills(studioId: string, billIds: string[]): Promise<{ paid: number }> {
  const connection = await connected(studioId);
  if (!connection.bankAccountId) throw new Error("Choose the bank account for supplier payments in accounting settings first");
  const rows = await db.select().from(bills).where(and(eq(bills.studioId, studioId), inArray(bills.id, billIds), eq(bills.status, "approved")));
  const payable = rows.filter((b) => b.xeroInvoiceId && b.totalCents - b.amountPaidCents > 0);
  if (!payable.length) return { paid: 0 };
  const ids = payable.map((b) => b.id).sort();
  try {
    const today = new Date().toISOString().slice(0, 10);
    const payload = batchPaymentPayload({ bankAccountId: connection.bankAccountId, date: today, reference: "Studio Anju", bills: payable.map((b) => ({ xeroInvoiceId: b.xeroInvoiceId!, amountDueCents: b.totalCents - b.amountPaidCents })) });
    const result = await xero<{ BatchPayments?: { BatchPaymentID?: string }[] }>(studioId, "POST", "/BatchPayments", { BatchPayments: [payload] }, { idempotencyKey: `batch-${today}-${ids.join("").slice(0, 90)}` });
    const batchId = result.BatchPayments?.[0]?.BatchPaymentID ?? null;
    await db.update(bills).set({ xeroBatchPaymentId: batchId }).where(and(eq(bills.studioId, studioId), inArray(bills.id, ids)));
    for (const bill of payable) await refreshDocument(studioId, bill.xeroInvoiceId!).catch(() => undefined);
    await logSync(studioId, { action: "bills.paid", ok: true, message: `${payable.length === 1 ? "1 bill" : `${payable.length} bills`} added to a Xero batch payment.` });
    return { paid: payable.length };
  } catch (error) {
    await logSync(studioId, { action: "bills.paid", ok: false, message: xeroProblem(error) });
    throw error;
  }
}

export type XeroChoices = {
  revenueAccounts: { value: string; label: string }[];
  costAccounts: { value: string; label: string }[];
  bankAccounts: { value: string; label: string }[];
  // Accounts a payment can be recorded against: bank accounts, and others set to accept payments, such as a clearing account.
  paymentAccounts: { value: string; label: string }[];
  salesTaxes: { value: string; label: string }[];
  purchaseTaxes: { value: string; label: string }[];
  trackingCategories: { value: string; label: string }[];
  brandingThemes: { value: string; label: string }[];
};

// The lists the settings screen offers, read from the studio's own Xero organisation.
export async function loadXeroChoices(studioId: string): Promise<XeroChoices> {
  type Account = { AccountID: string; Code?: string; Name: string; Type: string; Status?: string; EnablePaymentsToAccount?: boolean };
  type Tax = { Name: string; TaxType: string; Status?: string; CanApplyToRevenue?: boolean; CanApplyToExpenses?: boolean };
  const [accounts, taxes, tracking, themes] = await Promise.all([
    xero<{ Accounts?: Account[] }>(studioId, "GET", "/Accounts"),
    xero<{ TaxRates?: Tax[] }>(studioId, "GET", "/TaxRates"),
    xero<{ TrackingCategories?: { Name: string; Status?: string }[] }>(studioId, "GET", "/TrackingCategories").catch(() => ({ TrackingCategories: [] })),
    xero<{ BrandingThemes?: { BrandingThemeID: string; Name: string }[] }>(studioId, "GET", "/BrandingThemes").catch(() => ({ BrandingThemes: [] })),
  ]);
  const active = (accounts.Accounts ?? []).filter((a) => (a.Status ?? "ACTIVE") === "ACTIVE");
  const coded = (types: string[]) => active.filter((a) => types.includes(a.Type) && a.Code).map((a) => ({ value: a.Code!, label: `${a.Code} ${a.Name}` }));
  const liveTaxes = (taxes.TaxRates ?? []).filter((t) => (t.Status ?? "ACTIVE") === "ACTIVE");
  return {
    revenueAccounts: coded(["REVENUE", "SALES", "OTHERINCOME"]),
    costAccounts: coded(["DIRECTCOSTS", "EXPENSE", "OVERHEADS"]),
    bankAccounts: active.filter((a) => a.Type === "BANK").map((a) => ({ value: a.AccountID, label: a.Name })),
    paymentAccounts: active.filter((a) => a.Type === "BANK" || a.EnablePaymentsToAccount).map((a) => ({ value: a.AccountID, label: a.Code ? `${a.Code} ${a.Name}` : a.Name })),
    salesTaxes: liveTaxes.filter((t) => t.CanApplyToRevenue !== false).map((t) => ({ value: t.TaxType, label: t.Name })),
    purchaseTaxes: liveTaxes.filter((t) => t.CanApplyToExpenses !== false).map((t) => ({ value: t.TaxType, label: t.Name })),
    trackingCategories: (tracking.TrackingCategories ?? []).filter((c) => (c.Status ?? "ACTIVE") === "ACTIVE").map((c) => ({ value: c.Name, label: c.Name })),
    brandingThemes: (themes.BrandingThemes ?? []).map((t) => ({ value: t.BrandingThemeID, label: t.Name })),
  };
}

export const recentSyncLog = (studioId: string, limit = 30) => db.select().from(xeroSyncLog).where(eq(xeroSyncLog.studioId, studioId)).orderBy(desc(xeroSyncLog.createdAt)).limit(limit);

// Records one card payment in Xero against its invoice. If Xero is not connected, or the account for card payments
// has not been chosen, it stays queued and is sent by the next sync. A payment is never recorded twice: once it
// has a Xero id it is skipped, and the request carries a key so Xero ignores a repeat.
export async function recordCardPayment(studioId: string, cardPaymentId: string): Promise<"recorded" | "queued" | "failed" | "skipped"> {
  const [row] = await db
    .select({ payment: cardPayments, xeroInvoiceId: invoices.xeroInvoiceId, number: invoices.xeroNumber })
    .from(cardPayments)
    .innerJoin(invoices, eq(cardPayments.invoiceId, invoices.id))
    .where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.id, cardPaymentId)))
    .limit(1);
  if (!row || row.payment.status !== "paid" || row.payment.xeroPaymentId) return "skipped";
  const { payment } = row;
  const what = `Card payment of ${formatMoney(payment.amountCents)}${row.number ? ` for invoice ${row.number}` : ""}`;
  try {
    const connection = await connected(studioId);
    if (!connection.cardAccountId) throw new Error("Choose the account for card payments in accounting settings first");
    if (!row.xeroInvoiceId) throw new Error("The invoice has not been sent to Xero yet");
    const payload = cardPaymentPayload({ xeroInvoiceId: row.xeroInvoiceId, accountId: connection.cardAccountId, date: (payment.paidAt ?? new Date()).toISOString().slice(0, 10), amountCents: payment.amountCents, reference: `Card ${payment.paymentIntentId ?? payment.stripeSessionId}` });
    const result = await xero<{ Payments?: { PaymentID?: string }[] }>(studioId, "PUT", "/Payments", { Payments: [payload] }, { idempotencyKey: `card-payment-${payment.id}` });
    const xeroPaymentId = result.Payments?.[0]?.PaymentID;
    if (!xeroPaymentId) throw new XeroError("Xero did not return the payment. Check Xero before trying again.", 502);
    await db.update(cardPayments).set({ xeroStatus: "recorded", xeroPaymentId, xeroError: null, updatedAt: new Date() }).where(eq(cardPayments.id, payment.id));
    await logSync(studioId, { action: "card_payment.recorded", targetType: "invoice", targetId: payment.invoiceId, ok: true, message: `${what} recorded in Xero.` });
    await refreshDocument(studioId, row.xeroInvoiceId).catch(() => undefined);
    return "recorded";
  } catch (error) {
    const message = xeroProblem(error);
    // A definite refusal, such as more than is owing, needs a person. Anything else is tried again later.
    const outcome = refused(error) ? "failed" : "queued";
    await db.update(cardPayments).set({ xeroStatus: outcome, xeroError: message, updatedAt: new Date() }).where(eq(cardPayments.id, payment.id));
    await logSync(studioId, { action: "card_payment.recorded", targetType: "invoice", targetId: payment.invoiceId, ok: false, message: `${what} not recorded yet: ${message}` });
    return outcome;
  }
}

// Sends every card payment still waiting for Xero. Run before each check against Xero.
export async function pushQueuedCardPayments(studioId: string): Promise<number> {
  const connection = await getConnection(studioId);
  if (!connection || connection.status !== "connected" || !connection.cardAccountId) return 0;
  const waiting = await db
    .select({ id: cardPayments.id })
    .from(cardPayments)
    .where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.status, "paid"), isNull(cardPayments.xeroPaymentId), inArray(cardPayments.xeroStatus, ["queued", "failed"])))
    .limit(50);
  let recorded = 0;
  for (const { id } of waiting) {
    const outcome = await recordCardPayment(studioId, id).catch(() => "queued" as const);
    if (outcome === "recorded") recorded++;
    else if (outcome === "queued") break;
  }
  return recorded;
}
