import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { planPlacements, products, productVariants } from "@/lib/db/schema";
import { loadSchedule } from "@/lib/selection/queries";
import type { PlanGeometry } from "./geometry";
import { colourFor, isFlat, pieceSize, wantsWalkway, type Piece, type TrayItem } from "./layout";

export type { Piece, TrayItem };
type Schedule = Awaited<ReturnType<typeof loadSchedule>>;

// Only pictures served by our own site are used on 3D blocks, since a picture from another site would stop
// the view being captured for a render.
const ownImage = (p: { id: string; imageBlobPathname: string | null }) => (p.imageBlobPathname ? `/api/products/${p.id}/image` : null);

// A schedule already loaded for the project can be passed in, so a page showing several plans loads it once.
export async function layoutForPlan(studioId: string, projectId: string, planId: string, geometry: PlanGeometry, loaded?: Schedule): Promise<{ tray: TrayItem[]; pieces: Piece[] }> {
  const [schedule, rows] = await Promise.all([
    loaded ?? loadSchedule(studioId, projectId),
    db
      .select({ placement: planPlacements, product: { id: products.id, name: products.name, widthMm: products.widthMm, depthMm: products.depthMm, heightMm: products.heightMm, colour: products.colour, materials: products.materials, productType: products.productType, imageBlobPathname: products.imageBlobPathname } })
      .from(planPlacements)
      .innerJoin(productVariants, eq(planPlacements.variantId, productVariants.id))
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(planPlacements.studioId, studioId), eq(planPlacements.planId, planId)))
      .orderBy(asc(planPlacements.createdAt)),
  ]);

  const selected = schedule.rooms.flatMap((room) =>
    room.slots.flatMap((slot) => {
      const option = slot.options.find((o) => o.selected);
      return option ? [{ room, slot, option }] : [];
    }),
  );
  const productIds = [...new Set(selected.map((s) => s.option.productId))];
  const looks = productIds.length
    ? await db.select({ id: products.id, colour: products.colour, productType: products.productType }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, productIds)))
    : [];
  const lookById = new Map(looks.map((l) => [l.id, l]));
  const slotByOption = new Map(selected.map((s) => [s.option.id, s.slot]));
  const allOptions = new Map(schedule.rooms.flatMap((r) => r.slots.flatMap((slot) => slot.options.map((o) => [o.id, slot] as const))));

  const tray: TrayItem[] = selected.map(({ room, slot, option }) => {
    const look = lookById.get(option.productId);
    const hint = [slot.name, option.productName, look?.productType].filter(Boolean).join(" ");
    return {
      slotOptionId: option.id,
      variantId: option.variantId,
      roomId: room.id,
      roomName: room.name,
      planRoomId: geometry.rooms.find((r) => r.roomId === room.id)?.id ?? null,
      name: slot.name,
      productName: option.productName,
      quantity: slot.quantity,
      size: pieceSize(option, hint),
      colour: colourFor(look?.colour),
      imageUrl: ownImage({ id: option.productId, imageBlobPathname: option.imageBlobPathname }),
      walkway: wantsWalkway(hint),
      flat: isFlat(hint),
      hint,
    };
  });

  const pieces: Piece[] = rows.map(({ placement, product }) => {
    const slot = placement.slotOptionId ? (slotByOption.get(placement.slotOptionId) ?? allOptions.get(placement.slotOptionId)) : undefined;
    const hint = [slot?.name, product.name, product.productType].filter(Boolean).join(" ");
    return {
      id: placement.id,
      slotOptionId: placement.slotOptionId,
      variantId: placement.variantId,
      roomId: placement.roomId,
      x: placement.x,
      y: placement.y,
      rotation: placement.rotation,
      name: slot?.name ?? product.name,
      productName: product.name,
      size: pieceSize(product, hint),
      colour: colourFor(product.colour),
      imageUrl: ownImage(product),
      walkway: wantsWalkway(hint),
      flat: isFlat(hint),
      look: { hint, colour: product.colour, materials: product.materials },
    };
  });

  return { tray, pieces };
}
