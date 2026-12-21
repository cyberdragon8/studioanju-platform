"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { draftSupplierEmail } from "@/lib/ai/draft-supplier-email";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { getSupplier } from "@/lib/catalogue/queries";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { emailMessages, supplierRequestLines, supplierRequests } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { recordPastedSupplierReply, sendSupplierRequestEmail } from "@/lib/mail/supplier";
import { nextPoNumber, standardDraft, stripQuotedReply, type DraftLine } from "@/lib/orders/compose";
import { renderPurchaseOrder } from "@/lib/orders/po-pdf";
import { getRequest, selectedBySupplier } from "@/lib/orders/queries";
import { orderPaymentProblem } from "@/lib/orders/supplier-payments";
import { applyDeliveryDate, estimateOrderDeliveries } from "@/lib/planning/server";
import { getProject } from "@/lib/projects/queries";
import { advanceStage } from "@/lib/projects/stage";
import { brisbaneDate } from "@/lib/weekly/week";
import { lineStatusSchema, pastedReplySchema, requestEmailSchema, startRequestSchema } from "@/lib/validation/orders";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or request no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, requestId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "supplier_request", targetId: requestId, meta });

// Ordering shows what the studio pays suppliers, so it needs both permissions.
async function context() {
  const ctx = await requirePermission("projects.manage");
  return can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs") ? ctx : null;
}

async function scope(requestId: string) {
  const ctx = await context();
  const found = ctx && uuid.safeParse(requestId).success ? await getRequest(ctx.studio.id, requestId) : null;
  return ctx && found ? { ctx, ...found } : null;
}

async function newRequest(ctx: StudioContext, input: { projectId: string; projectName: string; supplierId: string; kind: "availability" | "order"; lines: (DraftLine & { slotId: string | null })[]; notes: string; toEmail?: string | null }) {
  const supplier = await getSupplier(ctx.studio.id, input.supplierId);
  if (!supplier) return null;
  let poNumber: string | null = null;
  if (input.kind === "order") {
    const existing = await db.select({ po: supplierRequests.poNumber }).from(supplierRequests).where(eq(supplierRequests.studioId, ctx.studio.id));
    poNumber = nextPoNumber(existing.map((e) => e.po), new Date().getFullYear());
  }
  const standard = standardDraft({ kind: input.kind, studioName: ctx.studio.name, supplierName: supplier.name, contactName: supplier.contactName, projectName: input.projectName, accountNumber: supplier.accountNumber, poNumber, senderName: ctx.user.name, lines: input.lines });
  // AI adapts the wording to the designer's notes. If that fails the standard wording is used, so a request can always be made.
  const draft = await draftSupplierEmail(standard, input.notes).catch((error) => {
    console.error("Supplier email drafting failed", safeError(error));
    return standard;
  });
  const [request] = await db
    .insert(supplierRequests)
    .values({ studioId: ctx.studio.id, projectId: input.projectId, supplierId: supplier.id, kind: input.kind, poNumber, subject: draft.subject, body: draft.body, toEmail: input.toEmail ?? supplier.orderEmail, replyToken: randomBytes(18).toString("hex").slice(0, 24), createdBy: ctx.user.id })
    .returning({ id: supplierRequests.id });
  await db.insert(supplierRequestLines).values(input.lines.map((l) => ({ studioId: ctx.studio.id, requestId: request.id, slotId: l.slotId, roomName: l.roomName, itemName: l.itemName, productName: l.productName, sku: l.sku, quantity: l.quantity, unitCostCents: l.unitCostCents })));
  await log(ctx, "order.request_drafted", request.id, { kind: input.kind, lines: input.lines.length });
  return request.id;
}

// Starts a draft request to one supplier from the project's current selections. Nothing is sent here.
export async function startRequest(projectId: string, input: unknown) {
  reindexSoon({ type: "order", projectId });
  const parsed = startRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await context();
  const found = ctx && uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  if (!ctx || !found) return missing;
  const group = (await selectedBySupplier(ctx.studio.id, projectId)).find((g) => g.supplierId === parsed.data.supplierId);
  const lines = (group?.lines ?? []).filter((l) => !parsed.data.lockedOnly || l.locked);
  if (!lines.length) return fail(parsed.data.lockedOnly ? "None of this supplier's items are locked or approved yet. Untick the box to include every selected item." : "Nothing is selected from this supplier.");
  const id = await newRequest(ctx, { projectId, projectName: found.project.name, supplierId: parsed.data.supplierId, kind: parsed.data.kind, lines, notes: parsed.data.notes });
  return id ? { ok: true as const, requestId: id } : missing;
}

// Turns the items a supplier has confirmed in stock into a draft purchase order, addressed to wherever the stock check went.
export async function startOrderFromRequest(requestId: string) {
  reindexSoon({ type: "order", id: requestId });
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.kind !== "availability") return fail("An order can only be started from a stock check.");
  const lines = s.lines.filter((l) => l.status === "available");
  if (!lines.length) return fail("Mark at least one item as In Stock first.");
  const project = await getProject(s.ctx.studio.id, s.request.projectId);
  if (!project) return missing;
  const id = await newRequest(s.ctx, { projectId: s.request.projectId, projectName: project.project.name, supplierId: s.request.supplierId, kind: "order", lines, notes: "", toEmail: s.request.toEmail });
  return id ? { ok: true as const, requestId: id } : missing;
}

export async function saveRequestEmail(requestId: string, input: unknown) {
  reindexSoon({ type: "order", id: requestId });
  const parsed = requestEmailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.status !== "draft") return fail("This request has already been sent and can no longer be edited.");
  await db.update(supplierRequests).set({ ...parsed.data, toEmail: parsed.data.toEmail.toLowerCase(), updatedAt: new Date() }).where(eq(supplierRequests.id, requestId));
  return { ok: true as const };
}

// Sends the request to the supplier exactly as the designer has reviewed it.
export async function sendRequest(requestId: string, input: unknown) {
  reindexSoon({ type: "order", id: requestId });
  const parsed = requestEmailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(requestId);
  if (!s) return missing;
  const { ctx, request, supplier, lines } = s;
  if (request.status !== "draft") return fail("This request has already been sent.");
  // The client pays their share before their items are ordered, unless someone has recorded why this order can go ahead.
  const unpaid = await orderPaymentProblem(ctx.studio.id, request, lines);
  if (unpaid) return fail(unpaid);
  const email = { ...parsed.data, toEmail: parsed.data.toEmail.toLowerCase() };

  const attachments = [];
  if (request.kind === "order" && request.poNumber) {
    const project = await getProject(ctx.studio.id, request.projectId);
    attachments.push({ filename: `${request.poNumber}.pdf`, contentType: "application/pdf", content: await renderPurchaseOrder({ poNumber: request.poNumber, dateText: formatTimestamp(new Date()), studioName: ctx.studio.name, supplierName: supplier.name, accountNumber: supplier.accountNumber, projectName: project?.project.name ?? "", deliverTo: project?.project.siteAddress ?? null, lines }) });
  }
  // Sent like all project mail, and kept on the project's mail thread as well as with the request.
  let repliesTracked = false;
  try {
    ({ repliesTracked } = await sendSupplierRequestEmail({ studio: ctx.studio, user: ctx.user, request, to: email.toEmail, subject: email.subject, body: email.body, attachments }));
  } catch (error) {
    console.error("Supplier request email failed", safeError(error));
    return fail("The email could not be sent. Nothing has changed. Try again, or contact support if it keeps happening.");
  }

  await db.update(supplierRequests).set({ ...email, status: "sent", sentAt: new Date(), updatedAt: new Date() }).where(eq(supplierRequests.id, requestId));
  if (request.kind === "order") await db.update(supplierRequestLines).set({ status: "ordered" }).where(and(eq(supplierRequestLines.studioId, ctx.studio.id), eq(supplierRequestLines.requestId, requestId)));
  await log(ctx, "order.request_sent", requestId, { kind: request.kind, to: email.toEmail });
  // Each line expects delivery a lead time after today, so it shows on the Calendar and Arriving and is checked
  // against installation. A problem here never undoes the order.
  if (request.kind === "order") await estimateOrderDeliveries(ctx.studio.id, requestId, ctx.user.id, brisbaneDate(new Date())).catch((error) => console.error("Estimating deliveries failed", safeError(error)));
  if (request.kind === "order") await advanceStage(ctx.studio.id, request.projectId, "ordering", { userId: ctx.user.id, reason: "order_sent" });
  return { ok: true as const, repliesTracked };
}

export async function setLineStatus(requestId: string, lineId: string, input: unknown) {
  reindexSoon({ type: "order", id: requestId });
  const parsed = lineStatusSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(requestId);
  if (!s || !uuid.safeParse(lineId).success) return missing;
  if (s.request.status === "draft") return fail("Send the request before recording the supplier's answer.");
  const updated = await db
    .update(supplierRequestLines)
    .set({ status: parsed.data.status, note: parsed.data.note || null })
    .where(and(eq(supplierRequestLines.studioId, s.ctx.studio.id), eq(supplierRequestLines.requestId, requestId), eq(supplierRequestLines.id, lineId)))
    .returning({ id: supplierRequestLines.id });
  if (!updated.length) return missing;
  // Lines carry no time of their own. Stamping the request lets the inbox show a back order as new.
  await db.update(supplierRequests).set({ updatedAt: new Date() }).where(and(eq(supplierRequests.studioId, s.ctx.studio.id), eq(supplierRequests.id, requestId)));
  return { ok: true as const };
}

// For when a supplier replies somewhere else, such as by phone or to the designer's own inbox.
export async function addPastedReply(requestId: string, input: unknown) {
  reindexSoon({ type: "order", id: requestId });
  const parsed = pastedReplySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.status === "draft") return fail("Send the request first.");
  await db.insert(emailMessages).values({ studioId: s.ctx.studio.id, requestId, direction: "in", fromAddress: s.supplier.name, toAddress: s.ctx.user.email, subject: `Reply recorded by ${s.ctx.user.name}`, bodyText: stripQuotedReply(parsed.data.text) });
  await recordPastedSupplierReply({ studioId: s.ctx.studio.id, projectId: s.request.projectId, requestId, token: s.request.replyToken, userId: s.ctx.user.id, supplierName: s.supplier.name, subject: `Reply recorded by ${s.ctx.user.name}`, text: stripQuotedReply(parsed.data.text) });
  if (s.request.status === "sent") await db.update(supplierRequests).set({ status: "replied", updatedAt: new Date() }).where(eq(supplierRequests.id, requestId));
  return { ok: true as const };
}

export async function setRequestClosed(requestId: string, closed: boolean) {
  reindexSoon({ type: "order", id: requestId });
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.status === "draft") return fail("A draft cannot be closed. Delete it instead.");
  await db.update(supplierRequests).set({ status: closed ? "closed" : s.messages.some((m) => m.direction === "in") ? "replied" : "sent", updatedAt: new Date() }).where(eq(supplierRequests.id, requestId));
  return { ok: true as const };
}

export async function deleteDraftRequest(requestId: string) {
  reindexSoon({ type: "order", id: requestId });
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.status !== "draft") return fail("Only a draft can be deleted. Sent requests are kept as a record.");
  await db.delete(supplierRequests).where(eq(supplierRequests.id, requestId));
  return { ok: true as const, projectId: s.request.projectId };
}

const isoDay = z.iso.date("Choose a date");

/**
 * Sets the expected delivery of every item still to come on an order, from a supplier's reply or by hand, then
 * checks it against installation again. The change is kept in each line's delivery history and the project's activity.
 */
export async function updateDeliveryFromReply(requestId: string, input: { date: unknown; messageId?: unknown }) {
  const date = isoDay.safeParse(input.date);
  if (!date.success) return fail("Choose a date.");
  const s = await scope(requestId);
  if (!s) return missing;
  if (s.request.kind !== "order" || s.request.status === "draft") return fail("Only an order that has been sent has delivery dates.");
  const message = typeof input.messageId === "string" ? s.messages.find((m) => m.id === input.messageId && m.direction === "in") : null;
  const reason = message ? `From the supplier's reply of ${formatTimestamp(message.createdAt)}` : "Updated by hand";
  const result = await applyDeliveryDate({ studioId: s.ctx.studio.id, user: { id: s.ctx.user.id, name: s.ctx.user.name }, requestId, date: date.data, reason, today: brisbaneDate(new Date()) });
  if (!result) return missing;
  if (!result.lines) return fail("Nothing on this order is still to come, or it already has that date.");
  return { ok: true as const, lines: result.lines, risk: result.risks[0]?.text ?? null };
}
