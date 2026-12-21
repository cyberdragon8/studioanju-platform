"use server";

import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { products, productVariants, slotOptions, sourcingAlerts } from "@/lib/db/schema";
import { findSubstitutes } from "@/lib/sourcing/find-similar";
import { toSimilarView } from "@/lib/sourcing/similar-view";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const gone = fail("That alert has already been dealt with.");
const log = (ctx: StudioContext, action: string, projectId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "project", targetId: projectId, meta });

async function openAlert(alertId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(alertId).success) return null;
  const [alert] = await db.select().from(sourcingAlerts).where(and(eq(sourcingAlerts.studioId, ctx.studio.id), eq(sourcingAlerts.id, alertId), eq(sourcingAlerts.status, "open"))).limit(1);
  return alert ? { ctx, alert } : null;
}

const settle = (ctx: StudioContext, alertId: string, status: "accepted" | "swapped" | "dismissed", swappedToVariantId: string | null = null) =>
  db
    .update(sourcingAlerts)
    .set({ status, swappedToVariantId, resolvedBy: ctx.user.id, resolvedAt: new Date() })
    .where(and(eq(sourcingAlerts.studioId, ctx.studio.id), eq(sourcingAlerts.id, alertId), eq(sourcingAlerts.status, "open")));

// The schedule always reads live prices, so the new price is already in the figures. Accepting records that
// someone has seen it and is happy to carry on with the product.
export async function acceptAlertPrice(alertId: string) {
  const s = await openAlert(alertId);
  if (!s) return gone;
  if (s.alert.kind !== "price") return fail("Only a price change can be accepted. Swap the product or dismiss the alert.");
  await settle(s.ctx, alertId, "accepted");
  await log(s.ctx, "alert.price_accepted", s.alert.projectId, { alertId, oldRetailCents: s.alert.oldRetailCents, newRetailCents: s.alert.newRetailCents });
  return { ok: true as const };
}

export async function dismissAlert(alertId: string) {
  const s = await openAlert(alertId);
  if (!s) return gone;
  await settle(s.ctx, alertId, "dismissed");
  await log(s.ctx, "alert.dismissed", s.alert.projectId, { alertId, kind: s.alert.kind });
  return { ok: true as const };
}

// Selects a substitute for the item in place of the product the alert is about. The old product stays as an option.
export async function swapAlertProduct(alertId: string, variantId: string) {
  const s = await openAlert(alertId);
  if (!s) return gone;
  const { ctx, alert } = s;
  if (!uuid.safeParse(variantId).success || variantId === alert.variantId) return fail("Choose a different product to swap to.");
  const [variant] = await db
    .select({ id: productVariants.id, name: products.name, discontinuedAt: products.discontinuedAt, available: productVariants.available })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(productVariants.studioId, ctx.studio.id), eq(productVariants.id, variantId)))
    .limit(1);
  if (!variant) return fail("That product is no longer in the catalogue.");
  if (variant.discontinuedAt || !variant.available) return fail("That product can no longer be bought. Choose another.");

  const [option] = await db
    .insert(slotOptions)
    .values({ studioId: ctx.studio.id, slotId: alert.slotId, variantId, fitScore: 85, source: "substitute", reason: "Swapped in from a price and stock alert." })
    .onConflictDoUpdate({ target: [slotOptions.slotId, slotOptions.variantId], set: { reason: "Swapped in from a price and stock alert." } })
    .returning({ id: slotOptions.id });
  await db.update(slotOptions).set({ selected: false, locked: false }).where(and(eq(slotOptions.studioId, ctx.studio.id), eq(slotOptions.slotId, alert.slotId), ne(slotOptions.id, option.id)));
  await db.update(slotOptions).set({ selected: true }).where(and(eq(slotOptions.studioId, ctx.studio.id), eq(slotOptions.id, option.id)));
  await settle(ctx, alertId, "swapped", variantId);
  // Any other open alert about the product that was just replaced on this item has nothing left to decide.
  await db
    .update(sourcingAlerts)
    .set({ status: "swapped", swappedToVariantId: variantId, resolvedBy: ctx.user.id, resolvedAt: new Date() })
    .where(and(eq(sourcingAlerts.studioId, ctx.studio.id), eq(sourcingAlerts.slotId, alert.slotId), eq(sourcingAlerts.variantId, alert.variantId), eq(sourcingAlerts.status, "open")));
  await log(ctx, "alert.swapped", alert.projectId, { alertId, to: variant.name });
  return { ok: true as const, name: variant.name };
}

// Up to three substitutes for the product an alert is about: in stock, within 15 percent of its price and of a similar size.
export async function loadAlertSubstitutes(alertId: string) {
  const s = await openAlert(alertId);
  if (!s) return gone;
  const [row] = await db
    .select({ productId: products.id, retailCents: productVariants.retailCents, widthMm: products.widthMm, depthMm: products.depthMm, heightMm: products.heightMm })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(productVariants.studioId, s.ctx.studio.id), eq(productVariants.id, s.alert.variantId)))
    .limit(1);
  if (!row) return gone;
  try {
    // A price alert is matched against the old price, which is what the room was budgeted on.
    const found = await findSubstitutes(s.ctx.studio.id, { productId: row.productId, priceCents: s.alert.oldRetailCents ?? row.retailCents, widthMm: row.widthMm, depthMm: row.depthMm, heightMm: row.heightMm });
    return { ok: true as const, substitutes: found.map(toSimilarView) };
  } catch (error) {
    console.error("Finding substitutes failed", safeError(error));
    return fail("Substitutes could not be found just now. Try again in a moment.");
  }
}
