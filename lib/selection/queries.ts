import "server-only";
import { and, asc, cosineDistance, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { pricingRules, products, productVariants, projects, rooms, roomSlots, slotComponents, slotLocations, slotOptions, suppliers } from "@/lib/db/schema";
import { buildUp } from "@/lib/pricing/components";
import { tradeCost } from "@/lib/pricing/trade";
import { addToTotals, emptyTotals, optionFigures, type OptionFigures, type SellPolicy, type Totals } from "./figures";
import { fitPlacements, quantitiesByRoom, type Placement } from "./locations";
import { productImageSrc } from "@/lib/catalogue/picture-address";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";

export type ScheduleOption = {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  brand: string | null;
  category: string | null;
  variantName: string;
  sku: string | null;
  // Where to show the picture from: our stored copy when there is one, otherwise the supplier's address.
  imageUrl: string | null;
  imageBlobPathname: string | null;
  imageContentType: string | null;
  /** The medium and large WebP copies of the stored picture, for PDFs and presentations. Null until made. */
  imageMediumPathname?: string | null;
  imageLargePathname?: string | null;
  supplierId: string;
  supplierName: string;
  leadTimeDays: number | null;
  discontinued: boolean;
  available: boolean;
  fitScore: number;
  reason: string | null;
  source: string;
  selected: boolean;
  locked: boolean;
  figures: OptionFigures;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
};
// A part a finished item is made from. The unit cost is the linked product's trade cost, unless one was typed.
export type ScheduleComponent = { id: string; name: string; kind: string; variantId: string | null; productName: string | null; supplierName: string | null; quantityMilli: number; unit: string; unitCostCents: number | null; typedCostCents: number | null };
export type ScheduleSlot = {
  id: string;
  name: string;
  searchTerms: string | null;
  // The total across every room the item is in. Orders, invoices and the project's budget use this.
  quantity: number;
  notes: string | null;
  sellOverrideCents: number | null;
  options: ScheduleOption[];
  scheduleType: string;
  category: string | null;
  docCode: string | null;
  revision: string | null;
  customValues: Record<string, string | number | boolean>;
  // How many of the total sit in rooms other than the item's own.
  placements: Placement[];
  components: ScheduleComponent[];
  makingCostCents: number | null;
  // What components and making add to the cost of one finished item, including GST.
  buildUpCents: number;
  // Days a late client approval has moved the item's order by date (see lib/planning).
  orderByShiftDays?: number;
};
export type ScheduleRoom = { id: string; name: string; budgetCents: number | null; lengthMm: number | null; widthMm: number | null; slots: ScheduleSlot[]; totals: Totals };

// Everything on a project's schedule, with live prices. Scoped to the studio.
// policyOverride prices the schedule as it would be under a pricing change that has not been saved yet.
export async function loadSchedule(studioId: string, projectId: string, policyOverride?: SellPolicy) {
  const [projectRow] = await db.select({ sellPolicy: projects.sellPolicy, sellAdjustBps: projects.sellAdjustBps }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1);
  const policy: SellPolicy = policyOverride ?? { policy: projectRow?.sellPolicy === "markup" || projectRow?.sellPolicy === "discount" ? projectRow.sellPolicy : "retail", adjustBps: projectRow?.sellAdjustBps ?? 0 };
  const [roomRows, slotRows, optionRows, rules, locationRows, componentRows] = await Promise.all([
    db.select().from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))).orderBy(asc(rooms.sortOrder), asc(rooms.createdAt)),
    db.select().from(roomSlots).where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId))).orderBy(asc(roomSlots.sortOrder), asc(roomSlots.createdAt)),
    db
      .select({ option: slotOptions, variant: productVariants, product: products, supplier: suppliers })
      .from(slotOptions)
      .innerJoin(roomSlots, eq(slotOptions.slotId, roomSlots.id))
      .innerJoin(productVariants, eq(slotOptions.variantId, productVariants.id))
      .innerJoin(products, eq(productVariants.productId, products.id))
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(eq(slotOptions.studioId, studioId), eq(roomSlots.projectId, projectId)))
      .orderBy(asc(slotOptions.createdAt)),
    db.select().from(pricingRules).where(eq(pricingRules.studioId, studioId)),
    db.select().from(slotLocations).where(and(eq(slotLocations.studioId, studioId), eq(slotLocations.projectId, projectId))).orderBy(asc(slotLocations.createdAt)),
    db
      .select({ component: slotComponents, variant: productVariants, product: products, supplier: suppliers })
      .from(slotComponents)
      .leftJoin(productVariants, eq(slotComponents.variantId, productVariants.id))
      .leftJoin(products, eq(productVariants.productId, products.id))
      .leftJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(eq(slotComponents.studioId, studioId), eq(slotComponents.projectId, projectId)))
      .orderBy(asc(slotComponents.sortOrder), asc(slotComponents.createdAt)),
  ]);

  const roomIds = new Set(roomRows.map((r) => r.id));
  const componentsFor = (slotId: string): ScheduleComponent[] =>
    componentRows
      .filter((c) => c.component.slotId === slotId)
      .map(({ component, variant, product, supplier }) => {
        // A cost typed on the component wins. Otherwise it is what the studio pays for the linked product.
        const linked = variant && product && supplier ? tradeCost({ retailCents: variant.retailCents, tradeCents: variant.tradeCents, brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules: rules.filter((r) => r.supplierId === supplier.id) }).costCents : null;
        return { id: component.id, name: component.name, kind: component.kind, variantId: component.variantId, productName: product?.name ?? null, supplierName: supplier?.name ?? null, quantityMilli: component.quantityMilli, unit: component.unit, unitCostCents: component.unitCostCents ?? linked, typedCostCents: component.unitCostCents };
      });

  const project = emptyTotals();
  const bySupplier = new Map<string, { name: string; totals: Totals }>();
  // An item used in several rooms counts towards each room by how many are in it, and once towards the project.
  const roomTotals = new Map(roomRows.map((r) => [r.id, emptyTotals()]));
  const scheduleRooms: ScheduleRoom[] = roomRows.map((room) => {
    const totals = roomTotals.get(room.id)!;
    const slots = slotRows
      .filter((s) => s.roomId === room.id)
      .map((slot): ScheduleSlot => {
        const placements = fitPlacements(slot.quantity, locationRows.filter((l) => l.slotId === slot.id && l.roomId !== room.id && roomIds.has(l.roomId)).map((l) => ({ roomId: l.roomId, quantity: l.quantity })));
        const components = componentsFor(slot.id);
        const buildUpCents = buildUp({ components, makingCostCents: slot.makingCostCents, finishedQuantity: slot.quantity }).perUnitCents;
        const options = optionRows
          .filter((o) => o.option.slotId === slot.id)
          .map(({ option, variant, product, supplier }): ScheduleOption => {
            const figures = optionFigures({ retailCents: variant.retailCents, tradeCents: variant.tradeCents, brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules: rules.filter((r) => r.supplierId === supplier.id), policy, overrideCents: slot.sellOverrideCents, extraCostCents: buildUpCents });
            if (option.selected) {
              for (const q of quantitiesByRoom(room.id, slot.quantity, placements)) addToTotals(roomTotals.get(q.roomId)!, figures, q.quantity);
              addToTotals(project, figures, slot.quantity);
              const entry = bySupplier.get(supplier.id) ?? { name: supplier.name, totals: emptyTotals() };
              addToTotals(entry.totals, figures, slot.quantity);
              bySupplier.set(supplier.id, entry);
            }
            return {
              id: option.id,
              variantId: variant.id,
              productId: product.id,
              productName: product.name,
              brand: product.brand,
              category: product.category,
              variantName: variant.name,
              sku: variant.sku,
              imageUrl: productImageSrc(product),
              imageBlobPathname: product.imageBlobPathname,
              imageContentType: product.imageContentType,
              imageMediumPathname: product.imageMediumPathname,
              imageLargePathname: product.imageLargePathname,
              supplierId: supplier.id,
              supplierName: supplier.name,
              leadTimeDays: supplier.leadTimeDays,
              discontinued: Boolean(product.discontinuedAt),
              available: variant.available,
              fitScore: option.fitScore,
              reason: option.reason,
              source: option.source,
              selected: option.selected,
              locked: option.locked,
              figures,
              widthMm: product.widthMm,
              depthMm: product.depthMm,
              heightMm: product.heightMm,
            };
          });
        return {
          id: slot.id,
          name: slot.name,
          searchTerms: slot.searchTerms,
          quantity: slot.quantity,
          notes: slot.notes,
          sellOverrideCents: slot.sellOverrideCents,
          options,
          scheduleType: slot.scheduleType,
          category: slot.category,
          docCode: slot.docCode,
          revision: slot.revision,
          customValues: slot.customValues ?? {},
          placements,
          components,
          makingCostCents: slot.makingCostCents,
          buildUpCents,
          orderByShiftDays: slot.orderByShiftDays,
        };
      });
    return { id: room.id, name: room.name, budgetCents: room.budgetCents, lengthMm: room.lengthMm, widthMm: room.widthMm, slots, totals };
  });

  // Pictures not copied yet show a plain placeholder. Ask the pipeline to copy them.
  queuePictureCopies(studioId, scheduleRooms.flatMap((r) => r.slots.flatMap((slot) => slot.options.map((o) => ({ id: o.productId, imageBlobPathname: o.imageBlobPathname })))));
  return { policy, rooms: scheduleRooms, totals: project, bySupplier: [...bySupplier.values()].sort((a, b) => b.totals.marginExGstCents - a.totals.marginExGstCents) };
}

export async function getSlot(studioId: string, projectId: string, slotId: string) {
  const rows = await db
    .select({ slot: roomSlots, room: rooms })
    .from(roomSlots)
    .innerJoin(rooms, eq(roomSlots.roomId, rooms.id))
    .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId), eq(roomSlots.id, slotId)))
    .limit(1);
  return rows[0] ?? null;
}

const escapeLike = (term: string) => term.replace(/[%_\\]/g, "\\$&");

export type Candidate = {
  variantId: string;
  productId: string;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  materials: string | null;
  colour: string | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  retailCents: number;
  similarity: number;
};

// Finds current, priced products that match the words and sit closest to a style vector.
// Each product is represented by its lowest priced option that is in stock.
export async function findCandidates(studioId: string, input: { words: string[]; embedding: number[] | null; maxSizeMm: number | null; limit: number }): Promise<Candidate[]> {
  const words = input.words.map((w) => w.trim()).filter((w) => w.length >= 3).slice(0, 8);
  const text = words.length ? or(...words.flatMap((w) => [ilike(products.name, `%${escapeLike(w)}%`), ilike(products.category, `%${escapeLike(w)}%`)])) : undefined;
  // How many of the words a product's name or category contains, so a search for three words puts the product
  // that has all three ahead of the many that share only one.
  const matched = words.length
    ? sql<number>`(${sql.join(words.map((w) => sql`(case when ${products.name} ilike ${`%${escapeLike(w)}%`} or ${products.category} ilike ${`%${escapeLike(w)}%`} then 1 else 0 end)`), sql` + `)})`
    : sql<number>`0`;
  // With no style vector to compare against, products are listed by how well the words match, then by name.
  const distance = input.embedding ? cosineDistance(products.embedding, input.embedding) : sql<number | null>`null::float8`;

  const rows = await db
    .select({
      productId: products.id,
      name: products.name,
      brand: products.brand,
      category: products.category,
      description: products.description,
      materials: products.materials,
      colour: products.colour,
      widthMm: products.widthMm,
      depthMm: products.depthMm,
      heightMm: products.heightMm,
      distance,
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(
      and(
        eq(products.studioId, studioId),
        eq(suppliers.active, true),
        isNull(products.discontinuedAt),
        text,
        // A piece wider or deeper than the room's longest wall cannot fit. Unknown sizes are kept.
        input.maxSizeMm ? sql`coalesce(${products.widthMm}, 0) <= ${input.maxSizeMm} and coalesce(${products.depthMm}, 0) <= ${input.maxSizeMm}` : undefined,
        sql`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.retail_cents is not null and v.available)`,
      ),
    )
    // Products without a style vector yet sort last.
    .orderBy(...(input.embedding ? [sql`${distance} asc nulls last`] : [sql`${matched} desc`]), asc(products.name))
    .limit(input.limit);
  if (!rows.length) return [];

  const variants = await db
    .select({ id: productVariants.id, productId: productVariants.productId, retailCents: productVariants.retailCents })
    .from(productVariants)
    .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.productId, rows.map((r) => r.productId)), isNotNull(productVariants.retailCents), eq(productVariants.available, true)))
    .orderBy(asc(productVariants.retailCents));
  const cheapest = new Map<string, { id: string; retailCents: number }>();
  for (const v of variants) if (!cheapest.has(v.productId)) cheapest.set(v.productId, { id: v.id, retailCents: v.retailCents! });

  return rows.flatMap((r) => {
    const variant = cheapest.get(r.productId);
    if (!variant) return [];
    return [{ ...r, variantId: variant.id, retailCents: variant.retailCents, similarity: r.distance == null ? 0 : Math.max(0, Math.min(1, 1 - Number(r.distance))) }];
  });
}
