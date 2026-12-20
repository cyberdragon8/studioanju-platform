import "server-only";
import { and, count, desc, eq, gte, inArray, lt, ne, notExists, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { priceSnapshots, pricingRules, products, productVariants, projects, rooms, roomSlots, slotOptions, sourcingAlerts, supplierRequestLines, supplierRequests, suppliers } from "@/lib/db/schema";
import { loadSchedule } from "@/lib/selection/queries";
import { againstBudget, type SellPolicy } from "@/lib/selection/figures";
import { alertEffect, alertsForChange, type AlertEffect, type AlertKind, type AlertStatus } from "./alerts";
import { findSubstitutes, type SimilarResult } from "./find-similar";
import { productImageSrc } from "@/lib/catalogue/picture-address";

// Price and stock alerts. An import calls raiseAlerts once it has saved its changes. Every query is limited to the studio.

// An item is ordered once a purchase order naming it has been sent. From then on it is the order's business.
const notOrdered = notExists(
  db
    .select({ one: sql`1` })
    .from(supplierRequestLines)
    .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
    .where(and(eq(supplierRequestLines.slotId, roomSlots.id), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"))),
);

/**
 * Looks at what an import changed for one supplier since it started and raises an alert for each product that is
 * selected on an active project and not yet ordered: a new price, discontinued, or out of stock.
 * Returns how many alerts were raised. Safe to run twice for the same import.
 */
export async function raiseAlerts(studioId: string, supplierId: string, since: Date): Promise<number> {
  const selected = await db
    .select({
      slotId: slotOptions.slotId,
      variantId: slotOptions.variantId,
      projectId: roomSlots.projectId,
      retailCents: productVariants.retailCents,
      tradeCents: productVariants.tradeCents,
      available: productVariants.available,
      variantUpdatedAt: productVariants.updatedAt,
      discontinuedAt: products.discontinuedAt,
    })
    .from(slotOptions)
    .innerJoin(roomSlots, eq(slotOptions.slotId, roomSlots.id))
    .innerJoin(projects, eq(roomSlots.projectId, projects.id))
    .innerJoin(productVariants, eq(slotOptions.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.selected, true), eq(products.supplierId, supplierId), eq(projects.studioId, studioId), ne(projects.stage, "complete"), notOrdered));
  if (!selected.length) return 0;

  const variantIds = [...new Set(selected.map((s) => s.variantId))];
  const [after, before, existing] = await Promise.all([
    // The newest price recorded by this import for each option.
    db.selectDistinctOn([priceSnapshots.variantId], { variantId: priceSnapshots.variantId, retailCents: priceSnapshots.retailCents, tradeCents: priceSnapshots.tradeCents })
      .from(priceSnapshots)
      .where(and(eq(priceSnapshots.studioId, studioId), inArray(priceSnapshots.variantId, variantIds), gte(priceSnapshots.capturedAt, since)))
      .orderBy(priceSnapshots.variantId, desc(priceSnapshots.capturedAt)),
    // And the price it had before the import started.
    db.selectDistinctOn([priceSnapshots.variantId], { variantId: priceSnapshots.variantId, retailCents: priceSnapshots.retailCents, tradeCents: priceSnapshots.tradeCents })
      .from(priceSnapshots)
      .where(and(eq(priceSnapshots.studioId, studioId), inArray(priceSnapshots.variantId, variantIds), lt(priceSnapshots.capturedAt, since)))
      .orderBy(priceSnapshots.variantId, desc(priceSnapshots.capturedAt)),
    db
      .select({ slotId: sourcingAlerts.slotId, variantId: sourcingAlerts.variantId, kind: sourcingAlerts.kind, status: sourcingAlerts.status, createdAt: sourcingAlerts.createdAt, id: sourcingAlerts.id })
      .from(sourcingAlerts)
      .where(and(eq(sourcingAlerts.studioId, studioId), inArray(sourcingAlerts.variantId, variantIds))),
  ]);
  const newPrice = new Map(after.map((r) => [r.variantId, r]));
  const oldPrice = new Map(before.map((r) => [r.variantId, r]));

  let raised = 0;
  for (const row of selected) {
    const was = oldPrice.get(row.variantId);
    const now = newPrice.get(row.variantId);
    const discontinuedNow = row.discontinuedAt != null && row.discontinuedAt >= since;
    const wentOutOfStock = !row.available && row.variantUpdatedAt >= since;
    const kinds = alertsForChange(
      { retailCents: was?.retailCents ?? null, tradeCents: was?.tradeCents ?? null, available: wentOutOfStock ? true : row.available, discontinued: row.discontinuedAt != null && !discontinuedNow },
      { retailCents: now ? now.retailCents : (was?.retailCents ?? null), tradeCents: now ? now.tradeCents : (was?.tradeCents ?? null), available: row.available, discontinued: row.discontinuedAt != null },
    );
    for (const kind of kinds) {
      const same = existing.filter((e) => e.slotId === row.slotId && e.variantId === row.variantId && e.kind === kind);
      // Already raised by this import, or still waiting from an earlier one.
      if (same.some((e) => e.createdAt >= since)) continue;
      const open = same.find((e) => e.status === "open");
      if (open) {
        // A second price change before anyone looked: keep the original old price and show the latest new one.
        if (kind === "price") await db.update(sourcingAlerts).set({ newRetailCents: now?.retailCents ?? null, newTradeCents: now?.tradeCents ?? null }).where(eq(sourcingAlerts.id, open.id));
        continue;
      }
      await db.insert(sourcingAlerts).values({
        studioId,
        projectId: row.projectId,
        slotId: row.slotId,
        variantId: row.variantId,
        kind,
        oldRetailCents: was?.retailCents ?? row.retailCents,
        oldTradeCents: was?.tradeCents ?? row.tradeCents,
        newRetailCents: kind === "price" ? (now?.retailCents ?? null) : row.retailCents,
        newTradeCents: kind === "price" ? (now?.tradeCents ?? null) : row.tradeCents,
      });
      raised++;
    }
  }
  return raised;
}

/** The same, but never throws: an import must finish even if alerting fails. */
export async function raiseAlertsSafely(studioId: string, supplierId: string, since: Date): Promise<number> {
  try {
    return await raiseAlerts(studioId, supplierId, since);
  } catch (error) {
    console.error("Raising price and stock alerts failed", error instanceof Error ? error.message : error);
    return 0;
  }
}

export type AlertView = {
  id: string;
  kind: AlertKind;
  status: AlertStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  projectId: string;
  projectName: string;
  roomId: string;
  roomName: string;
  slotId: string;
  slotName: string;
  quantity: number;
  productId: string;
  productName: string;
  variantName: string;
  supplierName: string;
  image: string | null;
  oldRetailCents: number | null;
  newRetailCents: number | null;
  /** Still the selected product for its item. An alert whose product was changed some other way has nothing left to decide. */
  stillSelected: boolean;
  effect: AlertEffect;
  substitutes: SimilarResult[];
  swappedToName: string | null;
};

/**
 * Alerts for the studio, or one project, newest first, with what each does to the room and project budget.
 * Substitutes are looked up for open discontinued and out of stock alerts.
 */
export async function listAlerts(studioId: string, options: { projectId?: string; status?: "open" | "settled"; limit?: number } = {}): Promise<AlertView[]> {
  const status = options.status ?? "open";
  const rows = await db
    .select({ alert: sourcingAlerts, project: projects, room: rooms, slot: roomSlots, variant: productVariants, product: products, supplier: suppliers })
    .from(sourcingAlerts)
    .innerJoin(projects, and(eq(sourcingAlerts.projectId, projects.id), eq(projects.studioId, studioId)))
    .innerJoin(roomSlots, eq(sourcingAlerts.slotId, roomSlots.id))
    .innerJoin(rooms, eq(roomSlots.roomId, rooms.id))
    .innerJoin(productVariants, eq(sourcingAlerts.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(sourcingAlerts.studioId, studioId), options.projectId ? eq(sourcingAlerts.projectId, options.projectId) : undefined, status === "open" ? eq(sourcingAlerts.status, "open") : ne(sourcingAlerts.status, "open")))
    .orderBy(desc(sourcingAlerts.createdAt))
    .limit(Math.min(options.limit ?? 100, 200));
  if (!rows.length) return [];

  const projectIds = [...new Set(rows.map((r) => r.project.id))];
  const swappedIds = rows.map((r) => r.alert.swappedToVariantId).filter((id): id is string => Boolean(id));
  const [rules, schedules, swapped] = await Promise.all([
    db.select().from(pricingRules).where(eq(pricingRules.studioId, studioId)),
    Promise.all(projectIds.map(async (id) => [id, await loadSchedule(studioId, id)] as const)),
    swappedIds.length
      ? db.select({ id: productVariants.id, name: products.name }).from(productVariants).innerJoin(products, eq(productVariants.productId, products.id)).where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, swappedIds)))
      : Promise.resolve([]),
  ]);
  const scheduleOf = new Map(schedules);
  const swappedName = new Map(swapped.map((s) => [s.id, s.name]));

  const views = rows.map(({ alert, project, room, slot, variant, product, supplier }): AlertView => {
    const schedule = scheduleOf.get(project.id)!;
    const scheduleRoom = schedule.rooms.find((r) => r.id === room.id);
    const scheduleSlot = scheduleRoom?.slots.find((s) => s.id === slot.id);
    const stillSelected = Boolean(scheduleSlot?.options.some((o) => o.selected && o.variantId === variant.id));
    const policy: SellPolicy = schedule.policy;
    const effect = alertEffect({
      oldRetailCents: alert.oldRetailCents,
      newRetailCents: alert.newRetailCents,
      oldTradeCents: alert.oldTradeCents,
      newTradeCents: alert.newTradeCents,
      quantity: slot.quantity,
      pricing: { brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules: rules.filter((r) => r.supplierId === supplier.id), policy, overrideCents: slot.sellOverrideCents },
      gstInclusive: project.gstInclusive,
      roomBudgetCents: room.budgetCents,
      roomSpentCents: scheduleRoom ? againstBudget(scheduleRoom.totals.sellCents, project.gstInclusive) : 0,
      projectBudgetCents: project.budgetCents,
      projectSpentCents: project.gstInclusive ? schedule.totals.sellCents : schedule.totals.sellExGstCents,
      // Live prices already include the change while the product is still the one selected.
      applied: stillSelected,
    });
    return {
      id: alert.id,
      kind: alert.kind,
      status: alert.status,
      createdAt: alert.createdAt,
      resolvedAt: alert.resolvedAt,
      projectId: project.id,
      projectName: project.name,
      roomId: room.id,
      roomName: room.name,
      slotId: slot.id,
      slotName: slot.name,
      quantity: slot.quantity,
      productId: product.id,
      productName: product.name,
      variantName: variant.name,
      supplierName: supplier.name,
      image: productImageSrc(product),
      oldRetailCents: alert.oldRetailCents,
      newRetailCents: alert.newRetailCents,
      stillSelected,
      effect,
      substitutes: [],
      swappedToName: alert.swappedToVariantId ? (swappedName.get(alert.swappedToVariantId) ?? null) : null,
    };
  });

  // Substitutes only where there is a decision to make, and only for the first screenful.
  if (status === "open") {
    const needing = views.filter((v) => v.kind !== "price" && v.stillSelected).slice(0, 20);
    await Promise.all(
      needing.map(async (view) => {
        const row = rows.find((r) => r.alert.id === view.id)!;
        try {
          view.substitutes = await findSubstitutes(studioId, { productId: row.product.id, priceCents: row.alert.oldRetailCents ?? row.variant.retailCents, widthMm: row.product.widthMm, depthMm: row.product.depthMm, heightMm: row.product.heightMm });
        } catch (error) {
          console.error("Finding substitutes failed", error instanceof Error ? error.message : error);
        }
      }),
    );
  }
  return views;
}

/** How many alerts are waiting on a project, for its tab. */
export async function countOpenAlerts(studioId: string, projectId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(sourcingAlerts).where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.projectId, projectId), eq(sourcingAlerts.status, "open")));
  return Number(row?.n ?? 0);
}

/** How many alerts are waiting across the studio, for the Price and Stock Alerts tab in the Catalogue. */
export async function countOpenAlertsForStudio(studioId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(sourcingAlerts)
    .innerJoin(projects, and(eq(sourcingAlerts.projectId, projects.id), eq(projects.studioId, studioId)))
    .where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.status, "open")));
  return Number(row?.n ?? 0);
}

/** How many price changes on a project's chosen products are waiting to be checked, for the Selections status line. */
export async function countOpenPriceChanges(studioId: string, projectId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(sourcingAlerts)
    .where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.projectId, projectId), eq(sourcingAlerts.status, "open"), eq(sourcingAlerts.kind, "price")));
  return Number(row?.n ?? 0);
}

/** Open alerts as inbox rows, newest first. */
export function openAlertsForInbox(studioId: string, limit: number) {
  return db
    .select({ id: sourcingAlerts.id, kind: sourcingAlerts.kind, at: sourcingAlerts.createdAt, oldRetailCents: sourcingAlerts.oldRetailCents, newRetailCents: sourcingAlerts.newRetailCents, productName: products.name, slotName: roomSlots.name, projectId: projects.id, projectName: projects.name })
    .from(sourcingAlerts)
    .innerJoin(projects, and(eq(sourcingAlerts.projectId, projects.id), eq(projects.studioId, studioId)))
    .innerJoin(roomSlots, eq(sourcingAlerts.slotId, roomSlots.id))
    .innerJoin(productVariants, eq(sourcingAlerts.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.status, "open")))
    .orderBy(desc(sourcingAlerts.createdAt))
    .limit(limit);
}
