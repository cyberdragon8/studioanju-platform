import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { billLines, bills, invoiceLines, invoices, payments, supplierRequests, suppliers } from "@/lib/db/schema";
import { loadSchedule } from "@/lib/selection/queries";
import type { ScheduleItem } from "./drafts";

// Every query takes the studio id and filters on it.

// The selected products on a project at the client's price, ready to be invoiced. Never includes trade cost.
// unpriced lists the selected items with no client price, because their supplier price is Price on Application.
// They cannot go on an invoice until a client price is typed on the item.
export async function invoiceableItems(studioId: string, projectId: string): Promise<{ items: ScheduleItem[]; unpriced: string[]; sellCents: number; costCents: number; sellExGstCents: number; marginExGstCents: number }> {
  const schedule = await loadSchedule(studioId, projectId);
  const items: ScheduleItem[] = [];
  const unpriced: string[] = [];
  for (const room of schedule.rooms) {
    for (const slot of room.slots) {
      const chosen = slot.options.find((o) => o.selected);
      if (!chosen) continue;
      if (chosen.figures.sellCents == null) {
        unpriced.push(`${room.name}: ${slot.name}`);
        continue;
      }
      items.push({ slotId: slot.id, description: `${room.name}: ${slot.name}, ${chosen.variantName === "Standard" ? chosen.productName : `${chosen.productName}, ${chosen.variantName}`}`.slice(0, 500), quantity: slot.quantity, unitCents: chosen.figures.sellCents });
    }
  }
  return { items, unpriced, sellCents: schedule.totals.sellCents, costCents: schedule.totals.costCents, sellExGstCents: schedule.totals.sellExGstCents, marginExGstCents: schedule.totals.marginExGstCents };
}

export async function projectMoney(studioId: string, projectId: string) {
  const [invoiceRows, billRows] = await Promise.all([
    db.select().from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId))).orderBy(desc(invoices.createdAt)),
    db.select({ bill: bills, supplierName: suppliers.name, poNumber: supplierRequests.poNumber }).from(bills).innerJoin(suppliers, eq(bills.supplierId, suppliers.id)).leftJoin(supplierRequests, eq(bills.requestId, supplierRequests.id)).where(and(eq(bills.studioId, studioId), eq(bills.projectId, projectId))).orderBy(desc(bills.createdAt)),
  ]);
  const invoiceIds = invoiceRows.map((i) => i.id);
  const billIds = billRows.map((b) => b.bill.id);
  const [iLines, bLines, paid] = await Promise.all([
    invoiceIds.length ? db.select().from(invoiceLines).where(and(eq(invoiceLines.studioId, studioId), inArray(invoiceLines.invoiceId, invoiceIds))).orderBy(asc(invoiceLines.sortOrder)) : [],
    billIds.length ? db.select().from(billLines).where(and(eq(billLines.studioId, studioId), inArray(billLines.billId, billIds))).orderBy(asc(billLines.sortOrder)) : [],
    db.select().from(payments).where(eq(payments.studioId, studioId)).orderBy(asc(payments.paidOn)),
  ]);
  return {
    invoices: invoiceRows.map((invoice) => ({ ...invoice, lines: iLines.filter((l) => l.invoiceId === invoice.id), payments: paid.filter((p) => p.invoiceId === invoice.id) })),
    bills: billRows.map(({ bill, supplierName, poNumber }) => ({ ...bill, supplierName, poNumber, lines: bLines.filter((l) => l.billId === bill.id), payments: paid.filter((p) => p.billId === bill.id) })),
  };
}

// Purchase orders that have been sent and do not have a bill yet.
export function ordersAwaitingBill(studioId: string, projectId: string) {
  return db
    .select({ id: supplierRequests.id, poNumber: supplierRequests.poNumber, supplierName: suppliers.name })
    .from(supplierRequests)
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .leftJoin(bills, eq(bills.requestId, supplierRequests.id))
    .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"), isNull(bills.id)))
    .orderBy(desc(supplierRequests.createdAt));
}
