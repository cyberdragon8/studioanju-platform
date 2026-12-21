"use server";

import { and, asc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { products, productVariants, roomSlots, roomTemplateItems, roomTemplates, slotOptions } from "@/lib/db/schema";
import { getProject, getRoom } from "@/lib/projects/queries";
import { getScheme } from "@/lib/schemes/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { findSubstitutes } from "@/lib/sourcing/find-similar";
import { getTemplate } from "@/lib/sourcing/queries";
import { toSimilarView, type SimilarView } from "@/lib/sourcing/similar-view";
import { parseStyleTags, planTemplateApply, skipReasonText, summariseApply, templateFromRoom, templateFromScheme, type TemplateItem, type VariantAvailability } from "@/lib/sourcing/templates";
import { blank } from "@/lib/validation/projects";
import { applyTemplateSchema, templateSchema } from "@/lib/validation/sourcing";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const missing = fail("That project, room or template no longer exists.");
const log = (ctx: StudioContext, action: string, targetId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "room_template", targetId, meta });

async function createTemplate(ctx: StudioContext, input: z.infer<typeof templateSchema>, source: "room" | "scheme", items: TemplateItem[]) {
  const [template] = await db
    .insert(roomTemplates)
    .values({ studioId: ctx.studio.id, name: input.name, description: blank(input.description), roomType: blank(input.roomType), styleTags: parseStyleTags(input.styleTags), source, createdBy: ctx.user.id })
    .returning({ id: roomTemplates.id });
  await db.insert(roomTemplateItems).values(items.map((item, i) => ({ studioId: ctx.studio.id, templateId: template.id, sortOrder: i, ...item })));
  await log(ctx, "template.saved", template.id, { name: input.name, source, items: items.length });
  return { ok: true as const, id: template.id, items: items.length };
}

// Saves a room's items, with the product selected for each, as a named template. Options not selected are left behind.
export async function saveRoomAsTemplate(projectId: string, roomId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(roomId).success || !(await getRoom(ctx.studio.id, projectId, roomId))) return missing;
  const schedule = await loadSchedule(ctx.studio.id, projectId);
  const room = schedule.rooms.find((r) => r.id === roomId);
  if (!room?.slots.length) return fail("This room has no items to save yet.");
  const items = templateFromRoom(
    room.slots.map((s) => {
      const chosen = s.options.find((o) => o.selected);
      return { name: s.name, searchTerms: s.searchTerms, quantity: s.quantity, notes: s.notes, selected: chosen ? { variantId: chosen.variantId, productName: chosen.productName } : null };
    }),
  );
  return createTemplate(ctx, parsed.data, "room", items);
}

// Saves a scheme's pieces as a named template.
export async function saveSchemeAsTemplate(projectId: string, schemeId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const scheme = uuid.safeParse(projectId).success && uuid.safeParse(schemeId).success ? await getScheme(ctx.studio.id, projectId, schemeId) : null;
  if (!scheme) return missing;
  const pieces = scheme.pieces.filter((p) => p.product);
  if (!pieces.length) return fail("This scheme has no products to save yet.");
  const items = templateFromScheme(pieces.map((p) => ({ name: p.name, quantity: p.quantity, variantId: p.variantId, productName: p.product?.name ?? null, reason: p.reason })));
  return createTemplate(ctx, parsed.data, "scheme", items);
}

export async function updateTemplate(templateId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!uuid.safeParse(templateId).success) return missing;
  const updated = await db
    .update(roomTemplates)
    .set({ name: parsed.data.name, description: blank(parsed.data.description), roomType: blank(parsed.data.roomType), styleTags: parseStyleTags(parsed.data.styleTags), updatedAt: new Date() })
    .where(and(eq(roomTemplates.studioId, ctx.studio.id), eq(roomTemplates.id, templateId)))
    .returning({ id: roomTemplates.id });
  return updated[0] ? { ok: true as const } : missing;
}

export async function deleteTemplate(templateId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(templateId).success) return missing;
  await db.delete(roomTemplates).where(and(eq(roomTemplates.studioId, ctx.studio.id), eq(roomTemplates.id, templateId)));
  await log(ctx, "template.deleted", templateId);
  return { ok: true as const };
}

export type TemplateSkip = { slotId: string; slotName: string; productName: string | null; reason: string; suggestions: SimilarView[] };

/**
 * Applies a template to a room in another project. Nothing already in the room is replaced. Products that can no
 * longer be bought are flagged and skipped, with similar products suggested for each.
 */
export async function applyTemplate(templateId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = applyTemplateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { projectId, roomId } = parsed.data;
  const studioId = ctx.studio.id;
  const template = uuid.safeParse(templateId).success ? await getTemplate(studioId, templateId) : null;
  if (!template || !(await getProject(studioId, projectId)) || !(await getRoom(studioId, projectId, roomId))) return missing;
  if (!template.items.length) return fail("This template has no items.");

  const variantIds = template.items.map((i) => i.variantId).filter((id): id is string => Boolean(id));
  const [existing, variants] = await Promise.all([
    db.select({ id: roomSlots.id, name: roomSlots.name }).from(roomSlots).where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId), eq(roomSlots.roomId, roomId))).orderBy(asc(roomSlots.sortOrder)),
    variantIds.length
      ? db
          .select({ variantId: productVariants.id, productId: products.id, productName: products.name, discontinuedAt: products.discontinuedAt, available: productVariants.available, retailCents: productVariants.retailCents, widthMm: products.widthMm, depthMm: products.depthMm, heightMm: products.heightMm })
          .from(productVariants)
          .innerJoin(products, eq(productVariants.productId, products.id))
          .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, variantIds)))
      : Promise.resolve([]),
  ]);
  const availability = new Map<string, VariantAvailability>(variants.map((v) => [v.variantId, { variantId: v.variantId, productId: v.productId, productName: v.productName, discontinued: Boolean(v.discontinuedAt), available: v.available, priced: v.retailCents != null }]));
  const items: TemplateItem[] = template.items.map((i) => ({ name: i.name, searchTerms: i.searchTerms, quantity: i.quantity, notes: i.notes, variantId: i.variantId, productName: i.productName }));
  const actions = planTemplateApply(items, existing, availability);

  const [{ last }] = await db.select({ last: max(roomSlots.sortOrder) }).from(roomSlots).where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.roomId, roomId)));
  let order = (last ?? -1) + 1;
  const newSlot = async (item: TemplateItem, name: string) => {
    const [slot] = await db.insert(roomSlots).values({ studioId, projectId, roomId, name, searchTerms: item.searchTerms, quantity: item.quantity, notes: item.notes, sortOrder: order++ }).returning({ id: roomSlots.id });
    return slot.id;
  };
  const reasonFor = `From the ${template.name} template.`;

  const skipped: TemplateSkip[] = [];
  for (const action of actions) {
    if (action.type === "kept") continue;
    if (action.type === "add") {
      const slotId = await newSlot(action.item, action.slotName);
      // A new item starts with the template's product selected, as it was in the room the template came from.
      if (action.variantId) await db.insert(slotOptions).values({ studioId, slotId, variantId: action.variantId, fitScore: 85, source: "template", reason: reasonFor, selected: true }).onConflictDoNothing();
      continue;
    }
    if (action.type === "option") {
      await db.insert(slotOptions).values({ studioId, slotId: action.existingSlotId, variantId: action.variantId, fitScore: 85, source: "template", reason: reasonFor }).onConflictDoNothing();
      continue;
    }
    const slotId = action.existingSlotId ?? (await newSlot(action.item, action.slotName));
    const was = action.item.variantId ? variants.find((v) => v.variantId === action.item.variantId) : null;
    let suggestions: SimilarView[] = [];
    if (was) {
      try {
        suggestions = (await findSubstitutes(studioId, { productId: was.productId, priceCents: was.retailCents, widthMm: was.widthMm, depthMm: was.depthMm, heightMm: was.heightMm })).map(toSimilarView);
      } catch (error) {
        console.error("Finding similar products for a template failed", safeError(error));
      }
    }
    skipped.push({ slotId, slotName: action.slotName, productName: action.item.productName, reason: skipReasonText[action.reason], suggestions });
  }

  const summary = summariseApply(actions);
  await audit({ studioId, userId: ctx.user.id, action: "template.applied", targetType: "project", targetId: projectId, meta: { template: template.name, ...summary } });
  return { ok: true as const, projectId, roomId, ...summary, skippedItems: skipped };
}
