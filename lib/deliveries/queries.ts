import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { calendarEvents, calendarFeedTokens, claims, invoices, lineDeliveries, lineEtaChanges, lineReceipts, memberships, projects, receiptPhotos, supplierRequestLines, supplierRequests, suppliers, users } from "@/lib/db/schema";
import { installDays } from "@/lib/planning/server";
import { projectSchedule } from "@/lib/projects/workspace";
import { datedOpenTasks } from "@/lib/tasks/queries";
import { buildEntries, isLate, type CalendarEntry, type EventRow, type LineRow } from "./calendar";
import { clientBalance, isReceivable, lineProgress, rollUp, type LineProgress, type RollUp } from "./receiving";

// Every query takes the studio id and filters on it. Nothing here reads trade cost.

export type OrderLineRow = {
  lineId: string;
  requestId: string;
  projectId: string;
  projectName: string;
  supplierId: string;
  supplierName: string;
  poNumber: string | null;
  roomName: string;
  itemName: string;
  productName: string;
  sku: string | null;
  quantity: number;
  status: string;
  note: string | null;
  expectedShipDate: string | null;
  expectedDeliveryDate: string | null;
  destination: string;
  destinationAddress: string | null;
  bookedDate: string | null;
  bookedFrom: string | null;
  bookedTo: string | null;
};

/** The lines of every purchase order that has been sent, with their delivery dates. For one project, or the whole studio. */
export async function orderLines(studioId: string, projectId?: string): Promise<OrderLineRow[]> {
  const rows = await db
    .select({
      lineId: supplierRequestLines.id,
      requestId: supplierRequests.id,
      projectId: supplierRequests.projectId,
      projectName: projects.name,
      supplierId: suppliers.id,
      supplierName: suppliers.name,
      poNumber: supplierRequests.poNumber,
      roomName: supplierRequestLines.roomName,
      itemName: supplierRequestLines.itemName,
      productName: supplierRequestLines.productName,
      sku: supplierRequestLines.sku,
      quantity: supplierRequestLines.quantity,
      status: supplierRequestLines.status,
      note: supplierRequestLines.note,
      expectedShipDate: lineDeliveries.expectedShipDate,
      expectedDeliveryDate: lineDeliveries.expectedDeliveryDate,
      destination: lineDeliveries.destination,
      destinationAddress: lineDeliveries.destinationAddress,
      bookedDate: lineDeliveries.bookedDate,
      bookedFrom: lineDeliveries.bookedFrom,
      bookedTo: lineDeliveries.bookedTo,
    })
    .from(supplierRequestLines)
    .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .innerJoin(projects, eq(supplierRequests.projectId, projects.id))
    .leftJoin(lineDeliveries, and(eq(lineDeliveries.lineId, supplierRequestLines.id), eq(lineDeliveries.studioId, studioId)))
    .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"), projectId ? eq(supplierRequests.projectId, projectId) : undefined))
    .orderBy(asc(supplierRequests.createdAt), asc(supplierRequestLines.roomName), asc(supplierRequestLines.itemName));
  return rows.filter(isReceivable).map((r) => ({ ...r, destination: r.destination ?? "site" }));
}

export type Receipt = typeof lineReceipts.$inferSelect & { receivedByName: string | null; photoIds: string[] };
export type Claim = typeof claims.$inferSelect;

async function receiptsAndClaims(studioId: string, lineIds: string[]) {
  if (!lineIds.length) return { receipts: [] as Receipt[], claimRows: [] as Claim[] };
  const [receiptRows, claimRows, photos] = await Promise.all([
    db
      .select({ receipt: lineReceipts, receivedByName: users.name })
      .from(lineReceipts)
      .leftJoin(users, eq(lineReceipts.receivedBy, users.id))
      .where(and(eq(lineReceipts.studioId, studioId), inArray(lineReceipts.lineId, lineIds)))
      .orderBy(asc(lineReceipts.receivedOn), asc(lineReceipts.createdAt)),
    db.select().from(claims).where(and(eq(claims.studioId, studioId), inArray(claims.lineId, lineIds))).orderBy(asc(claims.createdAt)),
    db.select({ id: receiptPhotos.id, receiptId: receiptPhotos.receiptId }).from(receiptPhotos).innerJoin(lineReceipts, eq(receiptPhotos.receiptId, lineReceipts.id)).where(and(eq(receiptPhotos.studioId, studioId), inArray(lineReceipts.lineId, lineIds))).orderBy(asc(receiptPhotos.createdAt)),
  ]);
  const receipts = receiptRows.map(({ receipt, receivedByName }) => ({ ...receipt, receivedByName, photoIds: photos.filter((p) => p.receiptId === receipt.id).map((p) => p.id) }));
  return { receipts, claimRows };
}

export type ReceivingLine = OrderLineRow & { progress: LineProgress; late: boolean; receipts: Receipt[]; claims: Claim[] };

/** Every line on order with where it is up to: what has arrived, what is held by a claim, and what is late. */
export async function loadReceiving(studioId: string, today: string, projectId?: string): Promise<ReceivingLine[]> {
  const lines = await orderLines(studioId, projectId);
  const { receipts, claimRows } = await receiptsAndClaims(studioId, lines.map((l) => l.lineId));
  return lines.map((line) => {
    const mine = receipts.filter((r) => r.lineId === line.lineId);
    const lineClaims = claimRows.filter((c) => c.lineId === line.lineId);
    const progress = lineProgress(line, mine, lineClaims);
    return { ...line, progress, late: isLate(line.expectedDeliveryDate, progress.outstandingQty === 0 && !progress.held, today), receipts: mine, claims: lineClaims };
  });
}

export const rollUpLines = (lines: ReceivingLine[]): RollUp => rollUp(lines.map((l) => l.progress));

/** Received counts for each order, by request id. */
export function rollUpByOrder(lines: ReceivingLine[]): Map<string, RollUp> {
  const byOrder = new Map<string, LineProgress[]>();
  for (const line of lines) byOrder.set(line.requestId, [...(byOrder.get(line.requestId) ?? []), line.progress]);
  return new Map([...byOrder].map(([id, list]) => [id, rollUp(list)]));
}

export async function etaHistory(studioId: string, lineIds: string[]) {
  if (!lineIds.length) return [];
  return db
    .select({ id: lineEtaChanges.id, lineId: lineEtaChanges.lineId, previousDate: lineEtaChanges.previousDate, newDate: lineEtaChanges.newDate, reason: lineEtaChanges.reason, changedAt: lineEtaChanges.changedAt, changedByName: users.name })
    .from(lineEtaChanges)
    .leftJoin(users, eq(lineEtaChanges.changedBy, users.id))
    .where(and(eq(lineEtaChanges.studioId, studioId), inArray(lineEtaChanges.lineId, lineIds)))
    .orderBy(desc(lineEtaChanges.changedAt));
}

export type EventRecord = typeof calendarEvents.$inferSelect & { responsibleName: string | null };

export async function listEvents(studioId: string, filter: { projectId?: string; from?: string; to?: string } = {}): Promise<EventRecord[]> {
  const rows = await db
    .select({ event: calendarEvents, responsibleName: users.name })
    .from(calendarEvents)
    .leftJoin(users, eq(calendarEvents.responsibleUserId, users.id))
    .where(and(eq(calendarEvents.studioId, studioId), filter.projectId ? eq(calendarEvents.projectId, filter.projectId) : undefined, filter.from ? gte(calendarEvents.eventDate, filter.from) : undefined, filter.to ? lte(calendarEvents.eventDate, filter.to) : undefined))
    .orderBy(asc(calendarEvents.eventDate), asc(calendarEvents.startTime));
  return rows.map(({ event, responsibleName }) => ({ ...event, responsibleName }));
}

export async function getEvent(studioId: string, eventId: string): Promise<EventRecord | null> {
  const rows = await db.select({ event: calendarEvents, responsibleName: users.name }).from(calendarEvents).leftJoin(users, eq(calendarEvents.responsibleUserId, users.id)).where(and(eq(calendarEvents.studioId, studioId), eq(calendarEvents.id, eventId))).limit(1);
  return rows[0] ? { ...rows[0].event, responsibleName: rows[0].responsibleName } : null;
}

const toEventRow = (e: EventRecord): EventRow => ({ id: e.id, projectId: e.projectId, kind: e.kind, title: e.title, eventDate: e.eventDate, startTime: e.startTime, endTime: e.endTime, location: e.location, status: e.status, responsibleName: e.responsibleName, tradeName: e.tradeName, tradeCompany: e.tradeCompany });
const toLineRow = (l: ReceivingLine): LineRow => ({ lineId: l.lineId, requestId: l.requestId, projectId: l.projectId, productName: l.productName, supplierName: l.supplierName, poNumber: l.poNumber, delivered: l.progress.state === "received" || l.progress.state === "credited", expectedDeliveryDate: l.expectedDeliveryDate, destination: l.destination, destinationAddress: l.destinationAddress, bookedDate: l.bookedDate, bookedFrom: l.bookedFrom, bookedTo: l.bookedTo });

/**
 * Everything dated for the studio or one project: events, booked deliveries and supplier dates, as calendar
 * entries. The calendars and the feed also ask for tasks with a due date. The delivery summaries do not.
 */
export async function calendarData(studioId: string, today: string, projectId?: string, options: { tasks?: boolean } = {}): Promise<{ entries: CalendarEntry[]; events: EventRecord[]; lines: ReceivingLine[]; projects: { id: string; name: string }[] }> {
  const [events, lines, projectRows, taskRows] = await Promise.all([
    listEvents(studioId, { projectId }),
    loadReceiving(studioId, today, projectId),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.studioId, studioId)).orderBy(asc(projects.name)),
    // Tasks are an extra on the calendar: a problem reading them never stops the deliveries showing.
    options.tasks ? datedOpenTasks(studioId, projectId).catch(() => []) : [],
  ]);
  const projectNames = new Map(projectRows.map((p) => [p.id, p.name]));
  const tasks = taskRows.map((t) => ({ id: t.id, projectId: t.projectId, title: t.title, dueDate: t.dueDate!, owner: t.assigneeName ?? t.owner }));
  // Each delivery is checked against its project's installation day. A problem reading it never stops the calendar.
  const waiting = [...new Set(lines.filter((l) => l.expectedDeliveryDate || l.bookedDate).map((l) => l.projectId))];
  const install = await installDays(studioId, waiting).catch(() => new Map<string, { date: string }>());
  const installDates = new Map([...install].map(([id, day]) => [id, day.date]));
  return { entries: buildEntries({ events: events.map(toEventRow), lines: lines.map(toLineRow), tasks, projectNames, today, installDates }), events, lines, projects: projectRows };
}

/** The studio's own people, for choosing who is responsible for an event. Clients are never listed. */
export function studioPeople(studioId: string) {
  return db
    .select({ id: users.id, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), inArray(memberships.role, ["studio_admin", "designer"])))
    .orderBy(asc(users.name));
}

export async function getClaim(studioId: string, claimId: string) {
  const rows = await db
    .select({ claim: claims, line: supplierRequestLines, request: supplierRequests, supplier: suppliers })
    .from(claims)
    .innerJoin(supplierRequestLines, eq(claims.lineId, supplierRequestLines.id))
    .innerJoin(supplierRequests, eq(claims.requestId, supplierRequests.id))
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .where(and(eq(claims.studioId, studioId), eq(claims.id, claimId)))
    .limit(1);
  if (!rows[0]) return null;
  const photos = await db.select().from(receiptPhotos).where(and(eq(receiptPhotos.studioId, studioId), eq(receiptPhotos.claimId, claimId))).orderBy(asc(receiptPhotos.createdAt));
  return { ...rows[0], photos };
}

export function listClaims(studioId: string, projectId: string) {
  return db
    .select({ claim: claims, productName: supplierRequestLines.productName, supplierName: suppliers.name, poNumber: supplierRequests.poNumber })
    .from(claims)
    .innerJoin(supplierRequestLines, eq(claims.lineId, supplierRequestLines.id))
    .innerJoin(supplierRequests, eq(claims.requestId, supplierRequests.id))
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .where(and(eq(claims.studioId, studioId), eq(claims.projectId, projectId)))
    .orderBy(desc(claims.createdAt));
}

export async function getPhoto(studioId: string, photoId: string) {
  const rows = await db.select().from(receiptPhotos).where(and(eq(receiptPhotos.studioId, studioId), eq(receiptPhotos.id, photoId))).limit(1);
  return rows[0] ?? null;
}

/** What the client owes against what was agreed, and whether a final invoice exists. Client prices only, never trade cost. */
export async function projectBalance(studioId: string, projectId: string) {
  const [schedule, rows] = await Promise.all([
    projectSchedule(studioId, projectId),
    db.select({ kind: invoices.kind, status: invoices.status, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId))),
  ]);
  return { ...clientBalance({ plannedSellCents: schedule.totals.sellCents, invoices: rows }), hasFinalInvoice: rows.some((i) => i.kind === "final" && i.status !== "voided") };
}

/** Deliveries and installs at the client's site from today on, that have not been cancelled or finished. */
export function upcomingSiteDeliveries(entries: CalendarEntry[], lines: ReceivingLine[], today: string) {
  const siteRequests = new Set(lines.filter((l) => l.destination === "site" && l.bookedDate).map((l) => `${l.requestId}:${l.bookedDate}`));
  return entries.filter((e) => e.date >= today && e.status !== "cancelled" && e.status !== "done" && ((e.eventId && (e.type === "delivery" || e.type === "install")) || (!e.eventId && e.type === "delivery" && siteRequests.has(`${e.requestId}:${e.date}`))));
}

export async function getFeedToken(studioId: string, userId: string) {
  const rows = await db.select({ token: calendarFeedTokens.token }).from(calendarFeedTokens).where(and(eq(calendarFeedTokens.studioId, studioId), eq(calendarFeedTokens.userId, userId))).limit(1);
  return rows[0]?.token ?? null;
}

/** Who a feed address belongs to, with their role in the studio now. Null when the address is unknown or they have left. */
export async function feedOwner(token: string) {
  const rows = await db
    .select({ studioId: calendarFeedTokens.studioId, userId: calendarFeedTokens.userId, role: memberships.role })
    .from(calendarFeedTokens)
    .innerJoin(memberships, and(eq(memberships.studioId, calendarFeedTokens.studioId), eq(memberships.userId, calendarFeedTokens.userId)))
    .where(eq(calendarFeedTokens.token, token))
    .limit(1);
  return rows[0] ?? null;
}
