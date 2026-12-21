"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { bills, calendarEvents, calendarFeedTokens, claims, deliverySettings, lineDeliveries, lineEtaChanges, lineReceipts, memberships, orderDeposits, orderPaymentOverrides, receiptPhotos, supplierRequestLines, supplierRequests, suppliers } from "@/lib/db/schema";
import { clientDeliveryEmail, eventAttachment, tradeBookingEmail } from "@/lib/deliveries/email";
import { getClaim, getEvent } from "@/lib/deliveries/queries";
import { claimDraft, claimHolds, isReceivable, lineProgress, nextLineStatus } from "@/lib/deliveries/receiving";
import { sendEmail } from "@/lib/email";
import { formatDate } from "@/lib/format";
import { sniffImage } from "@/lib/inspiration/image-type";
import { removeStoredFile } from "@/lib/inspiration/store";
import { sendSupplierRequestEmail } from "@/lib/mail/supplier";
import { getRequest } from "@/lib/orders/queries";
import { orderClientShare } from "@/lib/orders/supplier-payments";
import { getProject } from "@/lib/projects/queries";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { claimEmailSchema, claimUpdateSchema, deliverySettingsSchema, depositSchema, eventEmailSchema, eventSchema, lineDatesSchema, moneyOrZero, overrideSchema, percentToBps, receiptSchema } from "@/lib/validation/deliveries";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That no longer exists. Refresh the page and try again.");
const isUuid = (value: unknown): value is string => z.uuid().safeParse(value).success;
const orNull = (value: string) => (value === "" ? null : value);
const log = (ctx: StudioContext, action: string, targetType: string, targetId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType, targetId, meta });

const manage = () => requirePermission("projects.manage");
// Deposits and client payment checks show trade cost, so they need the right to see costs too.
async function costs() {
  const ctx = await manage();
  return can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs") ? ctx : null;
}

// An order line in this studio, on a purchase order that has been sent.
async function findLine(studioId: string, lineId: string) {
  if (!isUuid(lineId)) return null;
  const rows = await db
    .select({ line: supplierRequestLines, request: supplierRequests, supplier: suppliers })
    .from(supplierRequestLines)
    .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
    .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
    .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.studioId, studioId), eq(supplierRequestLines.id, lineId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft")))
    .limit(1);
  return rows[0] ?? null;
}

// Brings an order line's status into step with what has been received and what a claim is holding.
async function syncLine(studioId: string, lineId: string) {
  const [[line], receipts, lineClaims] = await Promise.all([
    db.select({ id: supplierRequestLines.id, requestId: supplierRequestLines.requestId, quantity: supplierRequestLines.quantity, status: supplierRequestLines.status }).from(supplierRequestLines).where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequestLines.id, lineId))).limit(1),
    db.select({ quantity: lineReceipts.quantity, condition: lineReceipts.condition }).from(lineReceipts).where(and(eq(lineReceipts.studioId, studioId), eq(lineReceipts.lineId, lineId))),
    db.select({ quantity: claims.quantity, status: claims.status }).from(claims).where(and(eq(claims.studioId, studioId), eq(claims.lineId, lineId))),
  ]);
  if (!line) return;
  // With nothing ticked off and no claim, a status set by hand on the order is left alone.
  if (!receipts.length && !lineClaims.length) return;
  const next = nextLineStatus(line.status, lineProgress(line, receipts, lineClaims));
  if (next !== line.status) await db.update(supplierRequestLines).set({ status: next as typeof line.status }).where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequestLines.id, lineId)));
  await db.update(supplierRequests).set({ updatedAt: new Date() }).where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.id, line.requestId)));
}

// ----- Dates on order lines -----

/** Saves the ship, delivery and booking dates for one order line, or for every line on its order. A changed delivery date is kept in the history. */
export async function saveLineDates(lineId: string, input: unknown, wholeOrder = false) {
  reindexSoon({ orderLineId: lineId });
  const parsed = lineDatesSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const found = await findLine(ctx.studio.id, lineId);
  if (!found) return missing;
  const d = parsed.data;
  const targets = wholeOrder
    ? (await db.select({ id: supplierRequestLines.id, status: supplierRequestLines.status }).from(supplierRequestLines).where(and(eq(supplierRequestLines.studioId, ctx.studio.id), eq(supplierRequestLines.requestId, found.request.id)))).filter(isReceivable).map((l) => l.id)
    : [found.line.id];
  const existing = await db.select().from(lineDeliveries).where(and(eq(lineDeliveries.studioId, ctx.studio.id), inArray(lineDeliveries.lineId, targets)));
  const values = { expectedShipDate: orNull(d.expectedShipDate), expectedDeliveryDate: orNull(d.expectedDeliveryDate), destination: d.destination, destinationAddress: orNull(d.destinationAddress), bookedDate: orNull(d.bookedDate), bookedFrom: orNull(d.bookedFrom), bookedTo: orNull(d.bookedTo), updatedBy: ctx.user.id, updatedAt: new Date() };
  for (const id of targets) {
    const before = existing.find((e) => e.lineId === id);
    await db
      .insert(lineDeliveries)
      .values({ lineId: id, studioId: ctx.studio.id, projectId: found.request.projectId, ...values })
      .onConflictDoUpdate({ target: lineDeliveries.lineId, set: values, setWhere: eq(lineDeliveries.studioId, ctx.studio.id) });
    if ((before?.expectedDeliveryDate ?? null) !== values.expectedDeliveryDate) {
      await db.insert(lineEtaChanges).values({ studioId: ctx.studio.id, lineId: id, previousDate: before?.expectedDeliveryDate ?? null, newDate: values.expectedDeliveryDate, reason: orNull(d.etaReason), changedBy: ctx.user.id });
    }
  }
  await log(ctx, "delivery.dates_saved", "supplier_request", found.request.id, { lines: targets.length, eta: values.expectedDeliveryDate, booked: values.bookedDate });
  return { ok: true as const, lines: targets.length };
}

// ----- Events -----

export async function saveEvent(projectId: string, eventId: string | null, input: unknown) {
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const project = isUuid(projectId) ? await getProject(ctx.studio.id, projectId) : null;
  if (!project) return fail("Choose a project.");
  const d = parsed.data;
  if (d.responsibleUserId) {
    // Whoever is responsible must be one of the studio's own people.
    const [member] = await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.studioId, ctx.studio.id), eq(memberships.userId, d.responsibleUserId), inArray(memberships.role, ["studio_admin", "designer"]))).limit(1);
    if (!member) return { ok: false as const, fieldErrors: { responsibleUserId: ["Choose someone from your studio"] } as Record<string, string[] | undefined> };
  }
  const trade = d.kind === "trade";
  const values = {
    kind: d.kind,
    title: d.title,
    eventDate: d.eventDate,
    startTime: orNull(d.startTime),
    endTime: orNull(d.endTime),
    location: orNull(d.location),
    notes: orNull(d.notes),
    responsibleUserId: orNull(d.responsibleUserId),
    status: d.status,
    tradeName: trade ? orNull(d.tradeName) : null,
    tradeCompany: trade ? orNull(d.tradeCompany) : null,
    tradeEmail: trade ? orNull(d.tradeEmail.toLowerCase()) : null,
    tradePhone: trade ? orNull(d.tradePhone) : null,
    updatedAt: new Date(),
  };
  if (eventId) {
    if (!isUuid(eventId)) return missing;
    const updated = await db.update(calendarEvents).set(values).where(and(eq(calendarEvents.studioId, ctx.studio.id), eq(calendarEvents.projectId, projectId), eq(calendarEvents.id, eventId))).returning({ id: calendarEvents.id });
    if (!updated.length) return missing;
    await log(ctx, "calendar.event_updated", "calendar_event", eventId, { kind: d.kind, date: d.eventDate, status: d.status });
    return { ok: true as const, eventId };
  }
  const [created] = await db.insert(calendarEvents).values({ studioId: ctx.studio.id, projectId, createdBy: ctx.user.id, ...values }).returning({ id: calendarEvents.id });
  await log(ctx, "calendar.event_created", "calendar_event", created.id, { kind: d.kind, date: d.eventDate });
  return { ok: true as const, eventId: created.id };
}

export async function deleteEvent(eventId: string) {
  const ctx = await manage();
  if (!isUuid(eventId)) return missing;
  const removed = await db.delete(calendarEvents).where(and(eq(calendarEvents.studioId, ctx.studio.id), eq(calendarEvents.id, eventId))).returning({ id: calendarEvents.id });
  if (!removed.length) return missing;
  await log(ctx, "calendar.event_deleted", "calendar_event", eventId);
  return { ok: true as const };
}

/** Emails a booking to the trade, or a delivery or install notice to the client, with a calendar file attached. */
export async function sendEventEmail(eventId: string, input: unknown) {
  const parsed = eventEmailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const event = isUuid(eventId) ? await getEvent(ctx.studio.id, eventId) : null;
  if (!event) return missing;
  const { audience, message } = parsed.data;
  const toEmail = parsed.data.toEmail.toLowerCase();
  if (event.status === "cancelled") return fail("This event is cancelled. Change its status before emailing it.");
  if (audience === "trade" && event.kind !== "trade") return fail("Only a trade booking can be emailed to a trade.");
  if (audience === "client" && event.kind !== "delivery" && event.kind !== "install") return fail("Only deliveries and install days are sent to the client.");
  const project = await getProject(ctx.studio.id, event.projectId);
  if (!project) return missing;
  const base = { studioName: ctx.studio.name, senderName: ctx.user.name, event, message };
  const email = audience === "trade" ? tradeBookingEmail({ ...base, senderEmail: ctx.user.email, tradeName: event.tradeName }) : clientDeliveryEmail({ ...base, clientName: project.client?.name ?? null });
  try {
    await sendEmail({ kind: audience === "trade" ? "trade_booking" : "delivery_notice", studioId: ctx.studio.id, triggeredBy: ctx.user.id, related: { type: "calendar_event", id: eventId }, to: toEmail, subject: email.subject, text: email.text, html: email.html, replyTo: ctx.user.email, fromName: ctx.studio.name, project: { studioId: ctx.studio.id, projectId: event.projectId }, attachments: [eventAttachment(event, ctx.studio.name, audience === "trade" ? `Booked by ${ctx.studio.name}.` : `Arranged by ${ctx.studio.name}.`)] });
  } catch (error) {
    console.error("Calendar email failed", safeError(error));
    return fail("The email could not be sent. Nothing has changed. Try again, or contact support if it keeps happening.");
  }
  await db.update(calendarEvents).set(audience === "trade" ? { tradeNotifiedAt: new Date() } : { clientNotifiedAt: new Date() }).where(and(eq(calendarEvents.studioId, ctx.studio.id), eq(calendarEvents.id, eventId)));
  await log(ctx, audience === "trade" ? "calendar.trade_emailed" : "calendar.client_emailed", "calendar_event", eventId, { to: toEmail });
  return { ok: true as const };
}

// ----- Calendar feed -----

/** Makes this person's secret calendar address, or replaces it so the old one stops working. */
export async function resetFeedToken() {
  const ctx = await manage();
  const token = randomBytes(24).toString("hex");
  await db
    .insert(calendarFeedTokens)
    .values({ studioId: ctx.studio.id, userId: ctx.user.id, token })
    .onConflictDoUpdate({ target: [calendarFeedTokens.studioId, calendarFeedTokens.userId], set: { token, createdAt: new Date() } });
  await log(ctx, "calendar.feed_reset", "user", ctx.user.id);
  return { ok: true as const };
}

export async function removeFeedToken() {
  const ctx = await manage();
  await db.delete(calendarFeedTokens).where(and(eq(calendarFeedTokens.studioId, ctx.studio.id), eq(calendarFeedTokens.userId, ctx.user.id)));
  await log(ctx, "calendar.feed_removed", "user", ctx.user.id);
  return { ok: true as const };
}

// ----- Receiving -----

/** Ticks goods off as received. Anything not in good condition opens a claim with a drafted email to the supplier. */
export async function recordReceipt(lineId: string, input: unknown) {
  reindexSoon({ orderLineId: lineId });
  const parsed = receiptSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const found = await findLine(ctx.studio.id, lineId);
  if (!found || !isReceivable(found.line)) return missing;
  const { line, request, supplier } = found;
  const d = parsed.data;
  const quantity = Number(d.quantity);
  const [receipts, lineClaims] = await Promise.all([
    db.select({ quantity: lineReceipts.quantity, condition: lineReceipts.condition }).from(lineReceipts).where(and(eq(lineReceipts.studioId, ctx.studio.id), eq(lineReceipts.lineId, line.id))),
    db.select({ quantity: claims.quantity, status: claims.status }).from(claims).where(and(eq(claims.studioId, ctx.studio.id), eq(claims.lineId, line.id))),
  ]);
  // A line marked Delivered by hand has nothing ticked off yet, so its whole quantity can still be recorded.
  const outstanding = receipts.length ? lineProgress(line, receipts, lineClaims).outstandingQty : line.quantity;
  const quantityError = (message: string) => ({ ok: false as const, fieldErrors: { quantity: [message] } as Record<string, string[] | undefined> });
  if (d.condition === "good" && quantity > outstanding) return quantityError(outstanding === 0 ? "Everything on this line has already been received" : `Only ${outstanding} still to arrive on this line`);
  if (quantity > line.quantity) return quantityError(`Only ${line.quantity} were ordered`);

  // Photos were sent straight to the private store by the browser. Each is checked before it is kept.
  const prefix = `${projectPrefix(ctx.studio.id, request.projectId)}receiving/${line.id}/`;
  const photos: { pathname: string; contentType: string; sizeBytes: number }[] = [];
  for (const pathname of d.photos) {
    if (!pathname.startsWith(prefix) || pathname.includes("..")) return fail("A photo could not be saved. Remove it and add it again.");
    const bytes = await readPrivateFile(pathname).catch(() => null);
    const type = bytes ? sniffImage(bytes) : null;
    if (!bytes || !type) {
      await removeStoredFile(pathname).catch(() => undefined);
      return fail("One of those files is not a photo. Remove it and try again.");
    }
    photos.push({ pathname, contentType: type.contentType, sizeBytes: bytes.byteLength });
  }

  const [receipt] = await db
    .insert(lineReceipts)
    .values({ studioId: ctx.studio.id, projectId: request.projectId, lineId: line.id, quantity, receivedOn: d.receivedOn, location: d.location, condition: d.condition, notes: orNull(d.notes), receivedBy: ctx.user.id })
    .returning({ id: lineReceipts.id });

  let claimId: string | null = null;
  if (d.condition !== "good") {
    const draft = claimDraft({ kind: d.condition, studioName: ctx.studio.name, supplierName: supplier.name, contactName: supplier.contactName, poNumber: request.poNumber, productName: line.productName, sku: line.sku, quantity, receivedOnText: formatDate(d.receivedOn), description: d.notes, senderName: ctx.user.name, photoCount: photos.length });
    const [claim] = await db
      .insert(claims)
      .values({ studioId: ctx.studio.id, projectId: request.projectId, requestId: request.id, lineId: line.id, receiptId: receipt.id, kind: d.condition, quantity, description: d.notes, emailTo: request.toEmail ?? supplier.orderEmail, emailSubject: draft.subject, emailBody: draft.body, createdBy: ctx.user.id })
      .returning({ id: claims.id });
    claimId = claim.id;
  }
  if (photos.length) await db.insert(receiptPhotos).values(photos.map((p) => ({ studioId: ctx.studio.id, projectId: request.projectId, receiptId: receipt.id, claimId, blobPathname: p.pathname, contentType: p.contentType, sizeBytes: p.sizeBytes })));
  await syncLine(ctx.studio.id, line.id);
  await log(ctx, "receiving.received", "supplier_request", request.id, { lineId: line.id, quantity, condition: d.condition, location: d.location, photos: photos.length, claimId });
  return { ok: true as const, claimId };
}

/** Takes back a receipt recorded by mistake. One that opened a claim stays, as the claim is the record. */
export async function removeReceipt(receiptId: string) {
  const ctx = await manage();
  if (!isUuid(receiptId)) return missing;
  const [receipt] = await db.select().from(lineReceipts).where(and(eq(lineReceipts.studioId, ctx.studio.id), eq(lineReceipts.id, receiptId))).limit(1);
  if (!receipt) return missing;
  const [claim] = await db.select({ id: claims.id }).from(claims).where(and(eq(claims.studioId, ctx.studio.id), eq(claims.receiptId, receiptId))).limit(1);
  if (claim) return fail("This receipt opened a claim, so it is kept as a record. Close the claim instead.");
  const photos = await db.select({ pathname: receiptPhotos.blobPathname }).from(receiptPhotos).where(and(eq(receiptPhotos.studioId, ctx.studio.id), eq(receiptPhotos.receiptId, receiptId)));
  await db.delete(lineReceipts).where(and(eq(lineReceipts.studioId, ctx.studio.id), eq(lineReceipts.id, receiptId)));
  await Promise.all(photos.map((p) => removeStoredFile(p.pathname).catch(() => undefined)));
  // With nothing left ticked off, a line this receipt had marked Delivered goes back to Ordered.
  const [left] = await db.select({ id: lineReceipts.id }).from(lineReceipts).where(and(eq(lineReceipts.studioId, ctx.studio.id), eq(lineReceipts.lineId, receipt.lineId))).limit(1);
  if (left) await syncLine(ctx.studio.id, receipt.lineId);
  else await db.update(supplierRequestLines).set({ status: "ordered" }).where(and(eq(supplierRequestLines.studioId, ctx.studio.id), eq(supplierRequestLines.id, receipt.lineId), eq(supplierRequestLines.status, "delivered")));
  await log(ctx, "receiving.receipt_removed", "line_receipt", receiptId, { lineId: receipt.lineId, quantity: receipt.quantity });
  return { ok: true as const };
}

// ----- Claims -----

export async function saveClaimEmail(claimId: string, input: unknown) {
  const parsed = claimEmailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const found = isUuid(claimId) ? await getClaim(ctx.studio.id, claimId) : null;
  if (!found) return missing;
  await db.update(claims).set({ emailTo: parsed.data.toEmail.toLowerCase(), emailSubject: parsed.data.subject, emailBody: parsed.data.body, updatedAt: new Date() }).where(and(eq(claims.studioId, ctx.studio.id), eq(claims.id, claimId)));
  return { ok: true as const };
}

const MAX_ATTACHED_PHOTOS = 5;
const MAX_ATTACHED_BYTES = 12 * 1024 * 1024;

/** Sends the claim to the supplier exactly as the designer has reviewed it, with the photos attached. */
export async function sendClaimEmail(claimId: string, input: unknown) {
  const parsed = claimEmailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const found = isUuid(claimId) ? await getClaim(ctx.studio.id, claimId) : null;
  if (!found) return missing;
  const { claim, request, photos } = found;
  if (!claimHolds(claim.status)) return fail("This claim is finished. Change its status to send another email.");
  const email = { toEmail: parsed.data.toEmail.toLowerCase(), subject: parsed.data.subject, body: parsed.data.body };

  const attachments: { filename: string; content: Buffer; contentType: string; blobPath: string }[] = [];
  let size = 0;
  for (const [i, photo] of photos.slice(0, MAX_ATTACHED_PHOTOS).entries()) {
    const bytes = await readPrivateFile(photo.blobPathname).catch(() => null);
    if (!bytes || size + bytes.byteLength > MAX_ATTACHED_BYTES) continue;
    size += bytes.byteLength;
    attachments.push({ filename: `photo-${i + 1}.${photo.contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`, content: bytes, contentType: photo.contentType, blobPath: photo.blobPathname });
  }
  // Sent like every email about a supplier request: from the studio's sending identity, with the project code in
  // the subject, and with replies coming back to the order. It is kept with the order's messages, so the claim
  // and the supplier's reply read as one conversation, and on the order's mail thread on the project.
  try {
    await sendSupplierRequestEmail({ studio: ctx.studio, user: ctx.user, request: { id: request.id, projectId: request.projectId, replyToken: request.replyToken }, to: email.toEmail, subject: email.subject, body: email.body, attachments });
  } catch (error) {
    console.error("Claim email failed", safeError(error));
    return fail("The email could not be sent. Nothing has changed. Try again, or contact support if it keeps happening.");
  }
  await db.update(claims).set({ emailTo: email.toEmail, emailSubject: email.subject, emailBody: email.body, emailedAt: new Date(), status: claim.status === "open" ? "supplier_contacted" : claim.status, updatedAt: new Date() }).where(and(eq(claims.studioId, ctx.studio.id), eq(claims.id, claimId)));
  await db.update(supplierRequests).set({ updatedAt: new Date() }).where(and(eq(supplierRequests.studioId, ctx.studio.id), eq(supplierRequests.id, request.id)));
  await log(ctx, "claim.emailed", "claim", claimId, { to: email.toEmail, photos: attachments.length });
  return { ok: true as const, attached: attachments.length };
}

export async function updateClaim(claimId: string, input: unknown) {
  const parsed = claimUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await manage();
  const found = isUuid(claimId) ? await getClaim(ctx.studio.id, claimId) : null;
  if (!found) return missing;
  await db.update(claims).set({ status: parsed.data.status, description: parsed.data.description, updatedAt: new Date() }).where(and(eq(claims.studioId, ctx.studio.id), eq(claims.id, claimId)));
  await syncLine(ctx.studio.id, found.claim.lineId);
  if (parsed.data.status !== found.claim.status) await log(ctx, "claim.status_changed", "claim", claimId, { from: found.claim.status, to: parsed.data.status });
  return { ok: true as const };
}

// ----- Supplier deposits and the client's share -----

export async function saveDeposit(requestId: string, input: unknown) {
  const parsed = depositSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await costs();
  const found = ctx && isUuid(requestId) ? await getRequest(ctx.studio.id, requestId) : null;
  if (!ctx || !found || found.request.kind !== "order") return missing;
  const d = parsed.data;
  if (d.depositBillId) {
    // The linked bill must be one of this project's bills from the same supplier.
    const [bill] = await db.select({ id: bills.id }).from(bills).where(and(eq(bills.studioId, ctx.studio.id), eq(bills.id, d.depositBillId), eq(bills.projectId, found.request.projectId), eq(bills.supplierId, found.request.supplierId))).limit(1);
    if (!bill) return { ok: false as const, fieldErrors: { depositBillId: ["Choose one of this supplier's bills on this project"] } as Record<string, string[] | undefined> };
  }
  const values = {
    customOrder: d.customOrder,
    depositKind: d.depositKind,
    depositBps: d.depositKind === "percent" ? percentToBps(d.depositPercent) : 0,
    depositAmountCents: d.depositKind === "amount" ? moneyOrZero(d.depositAmount) : 0,
    depositPaidCents: moneyOrZero(d.depositPaid),
    depositPaidOn: moneyOrZero(d.depositPaid) > 0 ? orNull(d.depositPaidOn) : null,
    depositReference: orNull(d.depositReference),
    depositBillId: orNull(d.depositBillId),
    balanceDueWhen: d.balanceDueWhen,
    balanceDueDate: orNull(d.balanceDueDate),
    balancePaidCents: moneyOrZero(d.balancePaid),
    balancePaidOn: moneyOrZero(d.balancePaid) > 0 ? orNull(d.balancePaidOn) : null,
    balanceReference: orNull(d.balanceReference),
    updatedBy: ctx.user.id,
    updatedAt: new Date(),
  };
  await db
    .insert(orderDeposits)
    .values({ requestId, studioId: ctx.studio.id, projectId: found.request.projectId, ...values })
    .onConflictDoUpdate({ target: orderDeposits.requestId, set: values, setWhere: eq(orderDeposits.studioId, ctx.studio.id) });
  await log(ctx, "order.deposit_saved", "supplier_request", requestId, { depositPaidCents: values.depositPaidCents, balancePaidCents: values.balancePaidCents });
  return { ok: true as const };
}

/** Records who allowed an order to be placed before the client had paid their share, and why. */
export async function recordPaymentOverride(requestId: string, input: unknown) {
  const parsed = overrideSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await costs();
  const found = ctx && isUuid(requestId) ? await getRequest(ctx.studio.id, requestId) : null;
  if (!ctx || !found || found.request.kind !== "order") return missing;
  const { share } = await orderClientShare(ctx.studio.id, found.request, found.lines);
  if (share.ok) return fail("The client has paid their share, so no override is needed.");
  await db.insert(orderPaymentOverrides).values({ studioId: ctx.studio.id, projectId: found.request.projectId, requestId, requiredCents: share.requiredCents, receivedCents: share.receivedCents, reason: parsed.data.reason, overriddenBy: ctx.user.id });
  await log(ctx, "order.payment_override", "supplier_request", requestId, { requiredCents: share.requiredCents, receivedCents: share.receivedCents, reason: parsed.data.reason });
  return { ok: true as const };
}

export async function saveDeliverySettings(input: unknown) {
  const parsed = deliverySettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await requirePermission("studio.manage_accounting");
  const values = { customDepositBps: percentToBps(parsed.data.customDepositPercent), standardDepositBps: percentToBps(parsed.data.standardDepositPercent), clientShareBps: percentToBps(parsed.data.clientSharePercent), updatedBy: ctx.user.id, updatedAt: new Date() };
  await db.insert(deliverySettings).values({ studioId: ctx.studio.id, ...values }).onConflictDoUpdate({ target: deliverySettings.studioId, set: values });
  await log(ctx, "studio.delivery_settings_saved", "studio", ctx.studio.id, values);
  return { ok: true as const };
}
