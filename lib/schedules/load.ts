import "server-only";
import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { presentationDecisions, presentations, products, supplierRequestLines, supplierRequests } from "@/lib/db/schema";
import { mapLimit, productPdfImage, type PdfImage } from "@/lib/documents/pdf-kit";
import { fieldsForCategory, formatFieldValue } from "@/lib/selection/custom-fields";
import { quantitiesByRoom } from "@/lib/selection/locations";
import { loadSchedule } from "@/lib/selection/queries";
import { loadFields } from "@/lib/selection/server";
import { itemStatus, type ScheduleLineInput } from "./build";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";

// Every selected item on a project, with what the schedule PDF needs: details, lead time and where it is up to.
export async function loadScheduleLines(studioId: string, projectId: string): Promise<{ lines: ScheduleLineInput[]; images: Map<string, { imageBlobPathname: string | null; imageContentType: string | null; imageMediumPathname: string | null }> }> {
  const schedule = await loadSchedule(studioId, projectId);
  const fields = await loadFields(studioId);
  const roomsById = new Map(schedule.rooms.map((r) => [r.id, r]));
  // An item used in several rooms has a line in each, with that room's quantity, so every room adds up on its own
  // and the project is still counted once.
  const chosen = schedule.rooms
    .flatMap((home) =>
      home.slots.flatMap((slot) =>
        slot.options
          .filter((o) => o.selected)
          .flatMap((option) => quantitiesByRoom(home.id, slot.quantity, slot.placements).flatMap((q) => (q.quantity > 0 && roomsById.has(q.roomId) ? [{ room: roomsById.get(q.roomId)!, slot, option, quantity: q.quantity, home: q.home }] : []))),
      ),
    )
    // In the order rooms appear on the project, a room's own items before ones it shares.
    .sort((a, b) => schedule.rooms.indexOf(a.room) - schedule.rooms.indexOf(b.room) || Number(b.home) - Number(a.home));
  if (!chosen.length) return { lines: [], images: new Map() };
  const productIds = [...new Set(chosen.map((c) => c.option.productId))];
  const slotIds = [...new Set(chosen.map((c) => c.slot.id))];

  const [details, decisions, ordered] = await Promise.all([
    db.select({ id: products.id, materials: products.materials, colour: products.colour }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, productIds))),
    // Client decisions on single items, oldest first so the latest one wins.
    db
      .select({ slotId: presentationDecisions.slotId, decision: presentationDecisions.decision, variantId: presentationDecisions.variantId })
      .from(presentationDecisions)
      .innerJoin(presentations, eq(presentationDecisions.presentationId, presentations.id))
      .where(and(eq(presentationDecisions.studioId, studioId), eq(presentations.projectId, projectId), isNotNull(presentationDecisions.slotId), inArray(presentationDecisions.slotId, slotIds)))
      .orderBy(asc(presentationDecisions.createdAt)),
    // An item is ordered once a purchase order holding it has gone to the supplier.
    db
      .select({ slotId: supplierRequestLines.slotId })
      .from(supplierRequestLines)
      .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
      .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequests.projectId, projectId), eq(supplierRequests.kind, "order"), ne(supplierRequests.status, "draft"), ne(supplierRequestLines.status, "unavailable"), inArray(supplierRequestLines.slotId, slotIds))),
  ]);
  const latest = new Map<string, { decision: "approved" | "declined"; variantId: string | null }>();
  for (const d of decisions) if (d.slotId) latest.set(d.slotId, { decision: d.decision, variantId: d.variantId });
  const orderedSlots = new Set(ordered.map((o) => o.slotId));
  const more = new Map(details.map((d) => [d.id, d]));

  const lines = chosen.map(({ room, slot, option, quantity, home }): ScheduleLineInput => {
    const extra = more.get(option.productId);
    const applies = fieldsForCategory(fields, slot.category);
    return {
      roomId: room.id,
      roomName: room.name,
      slotId: home ? slot.id : `${slot.id}:${room.id}`,
      docCode: slot.docCode,
      scheduleType: slot.scheduleType,
      specs: applies.flatMap((field) => {
        const value = formatFieldValue(field, slot.customValues[field.key]);
        return value ? [{ label: field.label, value, audiences: field.audiences }] : [];
      }),
      item: slot.name,
      product: option.variantName === "Standard" ? option.productName : `${option.productName}, ${option.variantName}`,
      productId: option.productId,
      supplier: option.supplierName,
      code: option.sku,
      widthMm: option.widthMm,
      depthMm: option.depthMm,
      heightMm: option.heightMm,
      materials: extra?.materials ?? null,
      colour: extra?.colour ?? null,
      quantity,
      unitSellCents: option.figures.sellCents,
      unitCostCents: option.figures.costCents,
      unitMarginExGstCents: option.figures.marginExGstCents,
      leadTimeDays: option.leadTimeDays,
      status: itemStatus({ ordered: orderedSlots.has(slot.id), approval: latest.get(slot.id) ?? null, variantId: option.variantId }),
    };
  });
  const images = new Map(chosen.map(({ option }) => [option.productId, { imageBlobPathname: option.imageBlobPathname, imageContentType: option.imageContentType, imageMediumPathname: option.imageMediumPathname ?? null }]));
  // Products whose picture has not been copied yet show a plain block, and their pictures are queued for copying.
  queuePictureCopies(studioId, chosen.map(({ option }) => ({ id: option.productId, imageBlobPathname: option.imageBlobPathname })));
  return { lines, images };
}

// The product pictures for the lines that made it into a copy. A few at a time, each giving up quickly.
export async function loadLineImages(productIds: string[], sources: Awaited<ReturnType<typeof loadScheduleLines>>["images"]): Promise<Record<string, PdfImage | null>> {
  const out: Record<string, PdfImage | null> = {};
  await mapLimit([...new Set(productIds)], 6, async (id) => {
    const source = sources.get(id);
    out[id] = source ? await productPdfImage(source) : null;
  });
  return out;
}
