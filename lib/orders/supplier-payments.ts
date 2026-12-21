import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { bills, deliverySettings, invoices, lineDeliveries, orderDeposits, orderPaymentOverrides, projects, supplierRequestLines, supplierRequests, suppliers, users } from "@/lib/db/schema";
import { brisbaneDate } from "@/lib/finance/periods";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { invoiceableItems } from "@/lib/xero/queries";
import { orderTotal } from "./compose";
import { allPaymentsDue, balanceDueOn, clientShareCheck, defaultTerms, deliverySettingsFrom, paymentsDueBetween, sellValue, type BalanceDueWhen, type DeliveryDefaults, type DepositTerms, type OrderForPayments, type PaymentDue } from "./deposits";
import { safeError } from "@/lib/log/safe-error";

// Every query takes the studio id and filters on it. These figures are trade cost, so callers must have checked
// projects.view_costs before showing them.

export async function getDeliverySettings(studioId: string): Promise<DeliveryDefaults & { saved: boolean }> {
  try {
    const [row] = await db.select().from(deliverySettings).where(eq(deliverySettings.studioId, studioId)).limit(1);
    return { ...deliverySettingsFrom(row), saved: Boolean(row) };
  } catch (error) {
    // Ordering keeps working on the defaults if the settings cannot be read.
    console.error("Reading delivery settings failed", safeError(error));
    return { ...deliverySettingsFrom(null), saved: false };
  }
}

export type DepositRow = typeof orderDeposits.$inferSelect;

export function termsFrom(row: DepositRow | null | undefined, defaults: DeliveryDefaults): DepositTerms {
  if (!row) return defaultTerms(defaults);
  return {
    customOrder: row.customOrder,
    depositKind: row.depositKind === "amount" ? "amount" : "percent",
    depositBps: row.depositBps,
    depositAmountCents: row.depositAmountCents,
    depositPaidCents: row.depositPaidCents,
    balanceDueWhen: (row.balanceDueWhen === "on_delivery" ? "on_delivery" : "before_dispatch") satisfies BalanceDueWhen,
    balanceDueDate: row.balanceDueDate,
    balancePaidCents: row.balancePaidCents,
  };
}

export type OrderPayments = OrderForPayments & { deposit: DepositRow | null; sentAt: Date | null };

/** Every sent purchase order with its total at trade cost, its deposit terms and what has been paid. */
export async function loadOrdersForPayments(studioId: string, filter: { projectId?: string; requestId?: string; includeDrafts?: boolean } = {}): Promise<OrderPayments[]> {
  const orders = await db
    .select({ id: supplierRequests.id, projectId: supplierRequests.projectId, projectName: projects.name, supplierId: suppliers.id, supplierName: suppliers.name, poNumber: supplierRequests.poNumber, sentAt: supplierRequests.sentAt, createdAt: supplierRequests.createdAt })
    .from(supplierRequests)
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .innerJoin(projects, eq(supplierRequests.projectId, projects.id))
    .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.kind, "order"), filter.includeDrafts ? undefined : ne(supplierRequests.status, "draft"), filter.projectId ? eq(supplierRequests.projectId, filter.projectId) : undefined, filter.requestId ? eq(supplierRequests.id, filter.requestId) : undefined));
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const [lines, deposits, billRows, defaults] = await Promise.all([
    db
      .select({ requestId: supplierRequestLines.requestId, quantity: supplierRequestLines.quantity, unitCostCents: supplierRequestLines.unitCostCents, status: supplierRequestLines.status, ship: lineDeliveries.expectedShipDate, eta: lineDeliveries.expectedDeliveryDate, booked: lineDeliveries.bookedDate })
      .from(supplierRequestLines)
      .leftJoin(lineDeliveries, and(eq(lineDeliveries.lineId, supplierRequestLines.id), eq(lineDeliveries.studioId, studioId)))
      .where(and(eq(supplierRequestLines.studioId, studioId), inArray(supplierRequestLines.requestId, ids))),
    db.select().from(orderDeposits).where(and(eq(orderDeposits.studioId, studioId), inArray(orderDeposits.requestId, ids))),
    db.select({ requestId: bills.requestId, status: bills.status, amountPaidCents: bills.amountPaidCents }).from(bills).where(and(eq(bills.studioId, studioId), inArray(bills.requestId, ids))),
    getDeliverySettings(studioId),
  ]);
  return orders.map((o) => {
    // Lines the supplier could not supply are not paid for.
    const mine = lines.filter((l) => l.requestId === o.id && l.status !== "unavailable");
    const deposit = deposits.find((d) => d.requestId === o.id) ?? null;
    const terms = termsFrom(deposit, defaults);
    const bill = billRows.find((b) => b.requestId === o.id && b.status !== "voided");
    return {
      requestId: o.id,
      projectId: o.projectId,
      projectName: o.projectName,
      supplierId: o.supplierId,
      supplierName: o.supplierName,
      poNumber: o.poNumber,
      totalCents: orderTotal(mine),
      terms,
      billPaidCents: bill?.amountPaidCents ?? 0,
      orderedOn: brisbaneDate(o.sentAt ?? o.createdAt),
      balanceDue: balanceDueOn(terms, { ship: mine.map((l) => l.ship), delivery: mine.map((l) => l.booked ?? l.eta) }),
      deposit,
      sentAt: o.sentAt,
    };
  });
}

/**
 * What the studio owes suppliers on its purchase orders with a due date from one day to another (YYYY-MM-DD, both
 * included): unpaid deposits, due the day the order was sent, and unpaid balances, due before dispatch or on
 * delivery. Amounts are integer cents at trade cost including GST. Balances with no date yet are left out. Use
 * allSupplierPayments for those too. Made for the cash flow forecast.
 */
export async function supplierPaymentsDue(studioId: string, from: string, to: string): Promise<PaymentDue[]> {
  return paymentsDueBetween(await allSupplierPayments(studioId), from, to);
}

/** Every payment still owed to suppliers, soonest first, with undated balances last. */
export async function allSupplierPayments(studioId: string, today = todayInBrisbane()): Promise<PaymentDue[]> {
  return allPaymentsDue(await loadOrdersForPayments(studioId), today);
}

/**
 * Whether the client has paid their share for an order to be placed, and any override recorded for it. The share
 * is measured over this order plus every order already placed on the project, against payments on its invoices.
 */
export async function orderClientShare(studioId: string, request: { id: string; projectId: string }, lines: { slotId: string | null; quantity: number }[]) {
  const [sellable, placed, paid, overrides, settings] = await Promise.all([
    invoiceableItems(studioId, request.projectId),
    db
      .select({ slotId: supplierRequestLines.slotId, quantity: supplierRequestLines.quantity })
      .from(supplierRequestLines)
      .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
      .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, request.projectId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"), ne(supplierRequests.id, request.id), inArray(supplierRequestLines.status, ["ordered", "backordered", "delivered"]))),
    db.select({ status: invoices.status, amountPaidCents: invoices.amountPaidCents }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, request.projectId))),
    db
      .select({ id: orderPaymentOverrides.id, reason: orderPaymentOverrides.reason, requiredCents: orderPaymentOverrides.requiredCents, receivedCents: orderPaymentOverrides.receivedCents, createdAt: orderPaymentOverrides.createdAt, byName: users.name })
      .from(orderPaymentOverrides)
      .leftJoin(users, eq(orderPaymentOverrides.overriddenBy, users.id))
      .where(and(eq(orderPaymentOverrides.studioId, studioId), eq(orderPaymentOverrides.requestId, request.id)))
      .orderBy(desc(orderPaymentOverrides.createdAt)),
    getDeliverySettings(studioId),
  ]);
  const sellBySlot = new Map(sellable.items.map((i) => [i.slotId, i.unitCents]));
  const share = clientShareCheck({
    shareBps: settings.clientShareBps,
    placedSellCents: sellValue(placed, sellBySlot),
    thisOrderSellCents: sellValue(lines, sellBySlot),
    receivedCents: paid.filter((i) => i.status !== "draft" && i.status !== "voided").reduce((sum, i) => sum + i.amountPaidCents, 0),
  });
  return { share, shareBps: settings.clientShareBps, override: overrides[0] ?? null };
}

/** Stops an order going to a supplier before the client has paid their share, unless someone has recorded why it can. */
export async function orderPaymentProblem(studioId: string, request: { id: string; projectId: string; kind: string }, lines: { slotId: string | null; quantity: number }[]): Promise<string | null> {
  if (request.kind !== "order") return null;
  const { share, override } = await orderClientShare(studioId, request, lines);
  return share.ok || override ? null : "The client has not paid their share for these items yet. Record why this order can go ahead under Client Payment on this page, then send it.";
}

/** This supplier's bills on a project, for linking a deposit payment to the bill it was paid against. */
export function billsForSupplier(studioId: string, projectId: string, supplierId: string) {
  return db.select({ id: bills.id, supplierReference: bills.supplierReference, totalCents: bills.totalCents, status: bills.status }).from(bills).where(and(eq(bills.studioId, studioId), eq(bills.projectId, projectId), eq(bills.supplierId, supplierId), ne(bills.status, "voided"))).orderBy(desc(bills.createdAt));
}
