"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { products, productVariants, slotOptions } from "@/lib/db/schema";
import { marginGate } from "@/lib/finance/margin-guard";
import { parseMoney } from "@/lib/pricing/money";
import { getProject } from "@/lib/projects/queries";
import { getSlot } from "@/lib/selection/queries";
import { buildRebalance } from "@/lib/selection/rebalance";
import { applyRebalanceSchema, rebalanceSchema } from "@/lib/validation/assistants";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project no longer exists.");

async function projectScope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = z.uuid().safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project, canSeeCosts: can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs") } : null;
}

// Works out swaps that reach the target saving with the least change in look. Nothing is changed: the designer
// accepts or skips each swap, then applies the accepted ones.
export async function proposeRebalance(projectId: string, input: unknown) {
  const parsed = rebalanceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const d = parsed.data;
  const target = parseMoney(d.targetSaving);
  if (!target || target <= 0) return { ok: false as const, fieldErrors: { targetSaving: ["Enter how much to save, like 1500"] } };
  try {
    const proposal = await buildRebalance(
      s.ctx.studio.id,
      s.project,
      { targetSavingCents: target, roomIds: d.roomIds, minMarginBps: d.minMargin === "" ? null : Math.round(Number(d.minMargin) * 100), includeApproved: d.includeApproved, keepRoomBudgets: d.keepRoomBudgets, keep: d.keep, skipSlotIds: d.skipSlotIds },
      s.canSeeCosts,
    );
    return { ok: true as const, proposal };
  } catch (error) {
    console.error("Budget rebalance failed", safeError(error));
    return fail("Swaps could not be worked out just now. Try again in a moment.");
  }
}

// Applies the swaps the designer accepted. Each one is checked again against current data: the item must be in
// this project and not locked, and the product must still be in the catalogue, in stock and not discontinued.
export async function applyRebalance(projectId: string, input: unknown, marginAck?: unknown) {
  const parsed = applyRebalanceSchema.safeParse(input);
  if (!parsed.success) return fail("Accept at least one swap first.");
  const s = await projectScope(projectId);
  if (!s) return missing;
  const studioId = s.ctx.studio.id;
  // Cheaper products can earn less, so the margin is checked as the project would stand after the swaps.
  const stop = await marginGate(s.ctx, s.project, "rebalance_apply", marginAck, { selectVariants: Object.fromEntries(parsed.data.swaps.map((swap) => [swap.slotId, swap.variantId])) });
  if (stop) return stop;

  let changed = 0;
  const skipped: string[] = [];
  for (const swap of parsed.data.swaps) {
    const found = await getSlot(studioId, projectId, swap.slotId);
    if (!found) continue;
    const options = await db.select().from(slotOptions).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, swap.slotId)));
    if (options.some((o) => o.selected && o.locked)) {
      skipped.push(found.slot.name);
      continue;
    }
    const [variant] = await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(productVariants.studioId, studioId), eq(productVariants.id, swap.variantId), eq(productVariants.available, true), isNull(products.discontinuedAt)))
      .limit(1);
    if (!variant) {
      skipped.push(found.slot.name);
      continue;
    }
    await db
      .insert(slotOptions)
      .values({ studioId, slotId: swap.slotId, variantId: swap.variantId, fitScore: 70, source: "rebalance", reason: "Chosen in a budget rebalance as a close match for less." })
      .onConflictDoNothing();
    await db.update(slotOptions).set({ selected: false, locked: false }).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, swap.slotId)));
    await db.update(slotOptions).set({ selected: true }).where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.slotId, swap.slotId), eq(slotOptions.variantId, swap.variantId)));
    changed++;
  }
  if (changed) await audit({ studioId, userId: s.ctx.user.id, action: "schedule.rebalanced", targetType: "project", targetId: projectId, meta: { swaps: changed } });
  return { ok: true as const, changed, skipped };
}
