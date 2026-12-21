"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { variationLines, variations } from "@/lib/db/schema";
import { marginGate } from "@/lib/finance/margin-guard";
import { getFinanceSettings } from "@/lib/finance/queries";
import { getProject } from "@/lib/projects/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { getFeeSettings } from "@/lib/time/queries";
import { decisionNoteSchema, lineFromInput, variationSchema, type VariationLineInput } from "@/lib/validation/variations";
import { costFor } from "@/lib/variations/choices";
import { getVariation, nextVariationNumber } from "@/lib/variations/queries";
import { billingState, variationTotals } from "@/lib/variations/totals";
import { applyVariation, cancelOpenRequests, draftVariationInvoice, variationApproved, variationDeclined } from "@/lib/variations/workflow";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined>, formError: "Check the lines marked below." });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or variation no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, projectId: string, variationId: string, meta: Record<string, unknown> = {}) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "project", targetId: projectId, meta: { variationId, ...meta } });

async function projectScope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function variationScope(projectId: string, variationId: string) {
  const s = await projectScope(projectId);
  const found = s && uuid.safeParse(variationId).success ? await getVariation(s.ctx.studio.id, projectId, variationId) : null;
  return s && found ? { ...s, ...found } : null;
}

// Saves a new draft, or changes one that is still a draft. Trade cost is never taken from the form: it is looked
// up from the schedule here, and the hourly rate comes from the project's fee settings.
export async function saveVariation(projectId: string, variationId: string | null, input: unknown, marginAck?: unknown) {
  const parsed = variationSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const { ctx } = s;
  const studioId = ctx.studio.id;
  const [schedule, fee, finance] = await Promise.all([loadSchedule(studioId, projectId), getFeeSettings(studioId, projectId), getFinanceSettings(studioId)]);
  const slotRooms = new Map(schedule.rooms.flatMap((room) => room.slots.map((slot) => [slot.id, room.id] as const)));

  const rows = parsed.data.lines.map((line: VariationLineInput, i) => {
    const item = line.kind === "item_removed" || line.kind === "item_added";
    // A line stays tied to the schedule only while its item is still on this project.
    const slotId = item && line.slotId && slotRooms.has(line.slotId) ? line.slotId : null;
    const variantId = slotId && line.variantId ? line.variantId : null;
    return {
      ...lineFromInput(line, fee.hourlyRateCents),
      unitCostCents: item ? costFor(schedule.rooms, slotId, variantId) : null,
      slotId,
      roomId: slotId ? (slotRooms.get(slotId) ?? null) : null,
      variantId,
      sortOrder: i,
    };
  });

  // A variation that adds items commits new prices, so the margin is checked as the project would stand with it.
  const added = rows.filter((row) => row.kind === "item_added");
  if (added.length) {
    const touched = rows.flatMap((row) => ((row.kind === "item_removed" || row.kind === "item_added") && row.slotId ? [row.slotId] : []));
    const stop = await marginGate(ctx, s.project, "raise_variation", marginAck, { removeSlotIds: touched, addLines: added.map((row, i) => ({ id: `added-${i}`, label: row.description, quantity: row.quantity, sellCents: row.unitCents, costCents: row.unitCostCents })) });
    if (stop) return stop;
  }

  let gstRegistered = finance.gstRegistered;
  let id = variationId;
  if (id) {
    const found = uuid.safeParse(id).success ? await getVariation(studioId, projectId, id) : null;
    if (!found) return missing;
    if (found.variation.status !== "draft") return fail("Only a draft can be changed. Cancel the request to the client first, or raise a new variation.");
    gstRegistered = found.variation.gstRegistered;
  }
  const totals = variationTotals(rows, gstRegistered);
  const values = { title: parsed.data.title, reason: parsed.data.reason, subtotalExGstCents: totals.subtotalExGstCents, gstCents: totals.gstCents, totalCents: totals.totalCents, updatedAt: new Date() };

  if (id) {
    const updated = await db
      .update(variations)
      .set(values)
      .where(and(eq(variations.studioId, studioId), eq(variations.projectId, projectId), eq(variations.id, id), eq(variations.status, "draft")))
      .returning({ id: variations.id });
    if (!updated.length) return fail("This variation was sent or decided a moment ago. Refresh to see.");
    await db.delete(variationLines).where(and(eq(variationLines.studioId, studioId), eq(variationLines.variationId, id)));
  } else {
    // Numbers count up within the project. If two are raised at once the second try takes the next number.
    for (let attempt = 0; attempt < 3 && !id; attempt++) {
      const number = await nextVariationNumber(studioId, projectId);
      const created = await db.insert(variations).values({ studioId, projectId, number, gstRegistered, createdBy: ctx.user.id, ...values }).onConflictDoNothing().returning({ id: variations.id });
      id = created[0]?.id ?? null;
    }
    if (!id) return fail("The variation could not be saved just now. Try again.");
  }
  await db.insert(variationLines).values(rows.map((row) => ({ studioId, variationId: id!, ...row })));
  await log(ctx, variationId ? "variation.changed" : "variation.raised", projectId, id, { totalCents: totals.totalCents });
  return { ok: true as const, id };
}

export async function deleteVariation(projectId: string, variationId: string) {
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  const removed = await db
    .delete(variations)
    .where(and(eq(variations.studioId, s.ctx.studio.id), eq(variations.projectId, projectId), eq(variations.id, variationId), eq(variations.status, "draft")))
    .returning({ id: variations.id });
  if (!removed.length) return fail("Only a draft can be deleted. Cancel a variation that has been sent instead.");
  await log(s.ctx, "variation.deleted", projectId, variationId);
  return { ok: true as const };
}

// Cancels a variation that has not been approved. If it is out with the client, their link stops working.
export async function cancelVariation(projectId: string, variationId: string) {
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  const done = await db
    .update(variations)
    .set({ status: "cancelled", decidedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(variations.studioId, s.ctx.studio.id), eq(variations.id, variationId), inArray(variations.status, ["draft", "sent", "declined"])))
    .returning({ id: variations.id });
  if (!done.length) return fail("An approved variation cannot be cancelled. Raise a new variation to reverse it.");
  await cancelOpenRequests(s.ctx.studio.id, variationId);
  await log(s.ctx, "variation.cancelled", projectId, variationId);
  return { ok: true as const };
}

// Puts a declined or cancelled variation back to a draft, so it can be changed and sent again.
export async function reopenVariation(projectId: string, variationId: string) {
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  const done = await db
    .update(variations)
    .set({ status: "draft", decidedAt: null, decisionNote: null, sentAt: null, updatedAt: new Date() })
    .where(and(eq(variations.studioId, s.ctx.studio.id), eq(variations.id, variationId), inArray(variations.status, ["declined", "cancelled"])))
    .returning({ id: variations.id });
  if (!done.length) return fail("Only a declined or cancelled variation can be reopened.");
  await log(s.ctx, "variation.reopened", projectId, variationId);
  return { ok: true as const };
}

// Records an approval the client gave outside the app, such as by phone or email, with a note of how.
// Any request for an online signature is stopped, and the schedule is changed to match.
export async function recordApproval(projectId: string, variationId: string, input: unknown) {
  const parsed = decisionNoteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  if (!s.lines.length) return fail("Add at least one line before recording an approval.");
  const approved = await variationApproved(s.ctx.studio.id, variationId, `${parsed.data.note} Recorded by ${s.ctx.user.name}.`.slice(0, 400));
  if (!approved) return fail("Only a draft or sent variation can be approved.");
  await cancelOpenRequests(s.ctx.studio.id, variationId);
  await log(s.ctx, "variation.approved", projectId, variationId, { how: "recorded" });
  return { ok: true as const };
}

export async function recordDecline(projectId: string, variationId: string) {
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  if (s.variation.status !== "sent" && s.variation.status !== "draft") return fail("Only a draft or sent variation can be declined.");
  await variationDeclined(s.ctx.studio.id, variationId, `Recorded by ${s.ctx.user.name}.`);
  await cancelOpenRequests(s.ctx.studio.id, variationId);
  await log(s.ctx, "variation.declined", projectId, variationId, { how: "recorded" });
  return { ok: true as const };
}

// Changes the schedule to match an approved variation again, for when it could not be done at the time.
export async function applyVariationNow(projectId: string, variationId: string) {
  const s = await variationScope(projectId, variationId);
  if (!s) return missing;
  if (s.variation.status !== "approved") return fail("Only an approved variation changes the schedule.");
  try {
    await applyVariation(s.ctx.studio.id, projectId, variationId);
  } catch (error) {
    console.error("Applying a variation failed", safeError(error));
    return fail("The schedule could not be changed just now. Try again in a moment.");
  }
  return { ok: true as const };
}

// Bills an approved variation: either it waits for the next invoice, or a draft invoice (or credit) is made now.
// Invoices show money, so this needs the right to see costs as well.
export async function billVariation(projectId: string, variationId: string, how: unknown) {
  const mode = z.enum(["next_invoice", "draft", "undo"]).safeParse(how);
  const s = await variationScope(projectId, variationId);
  if (!s || !mode.success) return missing;
  const { ctx, project, variation, lines } = s;
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs")) return fail("You do not have access to invoices on this project.");
  if (variation.status !== "approved") return fail("Only an approved variation can be invoiced.");
  const state = billingState(variation);
  if (state === "invoiced") return fail("This variation is already on an invoice. Open Money to see it.");
  const studioId = ctx.studio.id;
  const notInvoiced = and(eq(variations.studioId, studioId), eq(variations.id, variationId), isNull(variations.invoiceId));

  if (mode.data === "undo") {
    await db.update(variations).set({ billing: null, updatedAt: new Date() }).where(notInvoiced);
    return { ok: true as const, invoiceId: null };
  }
  if (variation.totalCents === 0) return fail("This variation comes to nothing, so there is nothing to invoice.");
  if (mode.data === "next_invoice") {
    await db.update(variations).set({ billing: "next_invoice", updatedAt: new Date() }).where(notInvoiced);
    await log(ctx, "variation.queued_for_invoice", projectId, variationId);
    return { ok: true as const, invoiceId: null };
  }
  if (!project.clientId) return fail("This project has no client. Add one on the project's edit screen before invoicing.");
  const finance = await getFinanceSettings(studioId);
  const today = todayInBrisbane();
  const made = await draftVariationInvoice({ studioId, projectId, clientId: project.clientId, projectName: project.name, variation, lines, issueDate: today, dueDate: addDays(today, finance.paymentTermsDays), createdBy: ctx.user.id });
  if (!made) return fail("This variation was invoiced a moment ago. Refresh to see.");
  await audit({ studioId, userId: ctx.user.id, action: "invoice.created", targetType: "invoice", targetId: made.invoiceId, meta: { kind: "variation", variationId } });
  return { ok: true as const, invoiceId: made.invoiceId, totalCents: made.totalCents };
}
