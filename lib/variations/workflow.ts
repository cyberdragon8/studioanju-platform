import "server-only";
import { and, eq, inArray, isNull, max } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoiceLines, invoices, productVariants, roomSlots, signatureRequests, slotOptions, variations } from "@/lib/db/schema";
import { loadSchedule } from "@/lib/selection/queries";
import { asLine, getVariation, variationsForNextInvoice, type Variation, type VariationLineRow } from "./queries";
import { variationInvoiceLines } from "./totals";
import { safeError } from "@/lib/log/safe-error";

// What happens to a variation as it moves from draft to sent to approved, and how an approved one changes the
// schedule and reaches an invoice. Every step filters on the studio id.

const own = (studioId: string, variationId: string) => and(eq(variations.studioId, studioId), eq(variations.id, variationId));

// Why a variation cannot be sent for signature right now, or null when it can.
export async function variationSendProblem(studioId: string, projectId: string, variationId: string): Promise<string | null> {
  const found = await getVariation(studioId, projectId, variationId);
  if (!found) return "That variation no longer exists.";
  if (found.variation.status !== "draft") return "Only a draft variation can be sent. This one has already been sent or decided.";
  if (!found.lines.length) return "Add at least one line to the variation before sending it.";
  return null;
}

export async function markVariationSent(studioId: string, variationId: string) {
  await db
    .update(variations)
    .set({ status: "sent", sentAt: new Date(), updatedAt: new Date() })
    .where(and(own(studioId, variationId), eq(variations.status, "draft")));
}

// The signature request was cancelled before the client answered, so the variation can be edited again.
export async function variationRequestCancelled(studioId: string, variationId: string) {
  await db
    .update(variations)
    .set({ status: "draft", sentAt: null, updatedAt: new Date() })
    .where(and(own(studioId, variationId), eq(variations.status, "sent")));
}

export async function variationDeclined(studioId: string, variationId: string, note: string | null = null) {
  await db
    .update(variations)
    .set({ status: "declined", decidedAt: new Date(), decisionNote: note, updatedAt: new Date() })
    .where(and(own(studioId, variationId), inArray(variations.status, ["draft", "sent"])));
}

// Marks a variation approved and changes the schedule to match. Returns false when it was not waiting for an
// answer, so the same approval is never applied twice.
export async function variationApproved(studioId: string, variationId: string, note: string | null = null): Promise<boolean> {
  const claimed = await db
    .update(variations)
    .set({ status: "approved", decidedAt: new Date(), decisionNote: note, updatedAt: new Date() })
    .where(and(own(studioId, variationId), inArray(variations.status, ["draft", "sent"])))
    .returning({ id: variations.id, projectId: variations.projectId });
  if (!claimed.length) return false;
  try {
    await applyVariation(studioId, claimed[0].projectId, variationId);
  } catch (error) {
    // The approval stands. The designer sees that the schedule still needs changing and can apply it again.
    console.error("Applying a variation to the schedule failed", safeError(error));
    await db.update(variations).set({ applyNote: "The schedule could not be changed just now. Choose Apply to Schedule to try again." }).where(own(studioId, variationId));
  }
  return true;
}

// Stops any signature request still out for a variation, so its emailed link no longer works.
export async function cancelOpenRequests(studioId: string, variationId: string) {
  await db
    .update(signatureRequests)
    .set({ status: "cancelled", tokenHash: null, respondedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.kind, "variation"), eq(signatureRequests.targetId, variationId), eq(signatureRequests.status, "sent")));
}

async function select(studioId: string, slotId: string, optionId: string | null) {
  await db.update(slotOptions).set({ selected: false, locked: false }).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, slotId)));
  // A choice the client signed for is locked, so the optimiser leaves it alone.
  if (optionId) await db.update(slotOptions).set({ selected: true, locked: true }).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, slotId), eq(slotOptions.id, optionId)));
}

// Changes the schedule to match an approved variation. For each item it touches: an added product becomes the
// selection, at the price and quantity the client approved, and a removed item with no replacement is left with
// nothing selected. Lines that are not tied to an item on the schedule are listed for the designer to do by hand.
export async function applyVariation(studioId: string, projectId: string, variationId: string) {
  const found = await getVariation(studioId, projectId, variationId);
  if (!found || found.variation.status !== "approved") return;
  const schedule = await loadSchedule(studioId, projectId);
  const slots = new Map(schedule.rooms.flatMap((room) => room.slots.map((slot) => [slot.id, slot] as const)));
  const items = found.lines.filter((l) => l.kind === "item_removed" || l.kind === "item_added");
  const byHand: string[] = [];
  const touched = new Map<string, VariationLineRow[]>();
  for (const line of items) {
    if (!line.slotId || !slots.has(line.slotId)) byHand.push(line.description);
    else touched.set(line.slotId, [...(touched.get(line.slotId) ?? []), line]);
  }

  for (const [slotId, lines] of touched) {
    const slot = slots.get(slotId)!;
    const added = lines.find((l) => l.kind === "item_added");
    if (!added) {
      await select(studioId, slotId, null);
      continue;
    }
    if (!added.variantId) {
      byHand.push(added.description);
      continue;
    }
    let option = slot.options.find((o) => o.variantId === added.variantId) ?? null;
    let optionId = option?.id ?? null;
    if (!optionId) {
      // The product was taken off the item's options after the variation was written. Put it back if it still exists.
      const [variant] = await db.select({ id: productVariants.id }).from(productVariants).where(and(eq(productVariants.studioId, studioId), eq(productVariants.id, added.variantId))).limit(1);
      if (!variant) {
        byHand.push(added.description);
        continue;
      }
      const [created] = await db.insert(slotOptions).values({ studioId, slotId, variantId: added.variantId, fitScore: 85, source: "manual", reason: "Added by an approved variation." }).onConflictDoNothing().returning({ id: slotOptions.id });
      optionId = created?.id ?? (await db.select({ id: slotOptions.id }).from(slotOptions).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, slotId), eq(slotOptions.variantId, added.variantId))).limit(1))[0]?.id ?? null;
      option = null;
    }
    if (!optionId) {
      byHand.push(added.description);
      continue;
    }
    await select(studioId, slotId, optionId);
    // The client signed for an exact price and quantity. Where the schedule would work out something else, the
    // signed figures are set on the item.
    const priceDiffers = option?.figures.sellCents !== added.unitCents;
    if (priceDiffers || slot.quantity !== added.quantity) {
      await db
        .update(roomSlots)
        .set({ quantity: added.quantity, ...(priceDiffers ? { sellOverrideCents: added.unitCents } : {}) })
        .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId), eq(roomSlots.id, slotId)));
    }
  }

  const applyNote = byHand.length ? `Not changed on the schedule, because ${byHand.length === 1 ? "this line is" : "these lines are"} not tied to an item there: ${byHand.join("; ")}. Make ${byHand.length === 1 ? "this change" : "these changes"} on Selections.`.slice(0, 1000) : null;
  await db.update(variations).set({ appliedAt: new Date(), applyNote, updatedAt: new Date() }).where(own(studioId, variationId));
}

// Adds the design hours and other amounts of variations waiting for the next invoice to a new draft invoice, and
// returns what they came to. Their item changes are already part of the selections the invoice is worked out
// from, so those are not added again.
export async function addWaitingVariations(studioId: string, projectId: string, invoiceId: string): Promise<number> {
  const waiting = await variationsForNextInvoice(studioId, projectId);
  if (!waiting.length) return 0;
  const [{ last }] = await db.select({ last: max(invoiceLines.sortOrder) }).from(invoiceLines).where(and(eq(invoiceLines.studioId, studioId), eq(invoiceLines.invoiceId, invoiceId)));
  let sortOrder = (last ?? -1) + 1;
  let added = 0;
  for (const { variation, lines } of waiting) {
    // Claimed first, so two invoices made at once cannot both carry the same variation.
    const claimed = await db
      .update(variations)
      .set({ billing: "invoiced", invoiceId, updatedAt: new Date() })
      .where(and(own(studioId, variation.id), eq(variations.billing, "next_invoice")))
      .returning({ id: variations.id });
    if (!claimed.length) continue;
    const extra = variationInvoiceLines({ number: variation.number, lines: lines.map(asLine), gstRegistered: variation.gstRegistered, only: "off_schedule" });
    if (!extra.length) continue;
    await db.insert(invoiceLines).values(extra.map((line) => ({ studioId, invoiceId, slotId: null, description: line.description, quantity: line.quantity, unitCents: line.unitCents, offSchedule: true, sortOrder: sortOrder++ })));
    added += extra.reduce((sum, l) => sum + l.quantity * l.unitCents, 0);
  }
  if (added !== 0) {
    const [invoice] = await db.select({ totalCents: invoices.totalCents }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId))).limit(1);
    if (invoice) await db.update(invoices).set({ totalCents: invoice.totalCents + added }).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId)));
  }
  return added;
}

// A draft invoice, or a draft credit when the variation saves the client money, for everything on the variation.
export async function draftVariationInvoice(input: { studioId: string; projectId: string; clientId: string; projectName: string; variation: Variation; lines: VariationLineRow[]; issueDate: string; dueDate: string; createdBy: string }): Promise<{ invoiceId: string; totalCents: number } | null> {
  const { studioId, variation } = input;
  const lines = variationInvoiceLines({ number: variation.number, lines: input.lines.map(asLine), gstRegistered: variation.gstRegistered });
  const totalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitCents, 0);
  if (!lines.length || totalCents === 0) return null;
  const title = `${totalCents < 0 ? "Credit for " : ""}Variation ${variation.number}: ${input.projectName}`.slice(0, 200);
  const [invoice] = await db
    .insert(invoices)
    .values({ studioId, projectId: input.projectId, clientId: input.clientId, kind: "variation", title, issueDate: input.issueDate, dueDate: input.dueDate, totalCents, createdBy: input.createdBy })
    .returning({ id: invoices.id });
  // Only a variation that is not on an invoice is claimed, so pressing the button twice makes one invoice.
  const claimed = await db
    .update(variations)
    .set({ billing: "invoiced", invoiceId: invoice.id, updatedAt: new Date() })
    .where(and(own(studioId, variation.id), eq(variations.status, "approved"), isNull(variations.invoiceId)))
    .returning({ id: variations.id });
  if (!claimed.length) {
    await db.delete(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoice.id)));
    return null;
  }
  await db.insert(invoiceLines).values(lines.map((line, i) => ({ studioId, invoiceId: invoice.id, slotId: null, description: line.description, quantity: line.quantity, unitCents: line.unitCents, offSchedule: line.offSchedule, sortOrder: i })));
  return { invoiceId: invoice.id, totalCents };
}
