import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { floorPlans, photoTourRooms, photoTours, products, rooms } from "@/lib/db/schema";
import { finishesForRender } from "@/lib/finishes/queries";
import { getStyleProfile } from "@/lib/inspiration/queries";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { layoutForPlan } from "@/lib/plans/placements";
import { loadSchedule, type ScheduleSlot } from "@/lib/selection/queries";
import { insidePolygon, roomPolygon } from "./geometry";
import { inputsKey } from "./status";
import { buildPhotoTourView, buildTourView, type RoomProducts, type TourView } from "./view";

// Every query takes the studio id and filters on it.

export type TourRow = typeof photoTours.$inferSelect;
export type TourRoomRow = typeof photoTourRooms.$inferSelect;

export async function getTour(studioId: string, projectId: string): Promise<TourRow | null> {
  const [row] = await db.select().from(photoTours).where(and(eq(photoTours.studioId, studioId), eq(photoTours.projectId, projectId))).limit(1);
  return row ?? null;
}

export async function getTourById(studioId: string, tourId: string): Promise<TourRow | null> {
  const [row] = await db.select().from(photoTours).where(and(eq(photoTours.studioId, studioId), eq(photoTours.id, tourId))).limit(1);
  return row ?? null;
}

export function listTourRooms(studioId: string, tourId: string) {
  return db.select().from(photoTourRooms).where(and(eq(photoTourRooms.studioId, studioId), eq(photoTourRooms.tourId, tourId))).orderBy(asc(photoTourRooms.createdAt));
}

export async function getTourRoom(studioId: string, id: string): Promise<TourRoomRow | null> {
  const [row] = await db.select().from(photoTourRooms).where(and(eq(photoTourRooms.studioId, studioId), eq(photoTourRooms.id, id))).limit(1);
  return row ?? null;
}

// The plans a tour can be built from: those with walls and rooms, newest first. A checked plan is preferred.
export async function tourPlans(studioId: string, projectId: string) {
  const rows = await db
    .select({ id: floorPlans.id, name: floorPlans.name, status: floorPlans.status, geometry: floorPlans.geometry, updatedAt: floorPlans.updatedAt })
    .from(floorPlans)
    .where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.projectId, projectId)))
    .orderBy(desc(floorPlans.updatedAt));
  return rows.filter((p) => p.geometry.walls.length > 0 && p.geometry.rooms.length > 0 && p.status !== "extracting" && p.status !== "failed");
}

export type TourItem = {
  slot: { id: string; name: string; quantity: number };
  option: { productId: string; variantId: string; productName: string; supplierName: string; imageBlobPathname: string | null; imageUrl: string | null; widthMm: number | null; depthMm: number | null; heightMm: number | null; materials: string | null; colour: string | null };
};

// The room's selected products that can still be bought, the same rule renders follow.
function chosenOptions(slots: ScheduleSlot[]) {
  return slots.flatMap((slot) => {
    const option = slot.options.find((o) => o.selected && o.available && !o.discontinued);
    return option ? [{ slot, option }] : [];
  });
}

export type RoomInputs = { items: TourItem[]; finishes: string[]; profile: Awaited<ReturnType<typeof getStyleProfile>>; key: string };

// Everything one room's picture is made from right now, and its fingerprint. A space not linked to a project room
// has no products, finishes or room style, and is shown finished but empty.
export async function roomInputs(studioId: string, projectId: string, roomId: string | null, schedule?: Awaited<ReturnType<typeof loadSchedule>>): Promise<RoomInputs> {
  const [loaded, finishes, roomProfile, projectProfile] = await Promise.all([
    roomId ? (schedule ?? loadSchedule(studioId, projectId)) : null,
    roomId ? finishesForRender(studioId, projectId, roomId).catch(() => [] as string[]) : ([] as string[]),
    roomId ? getStyleProfile(studioId, projectId, roomId) : null,
    getStyleProfile(studioId, projectId, null),
  ]);
  const chosen = roomId ? chosenOptions(loaded?.rooms.find((r) => r.id === roomId)?.slots ?? []) : [];
  const details = chosen.length
    ? await db
        .select({ id: products.id, materials: products.materials, colour: products.colour })
        .from(products)
        .where(and(eq(products.studioId, studioId), inArray(products.id, chosen.map((c) => c.option.productId))))
    : [];
  const items: TourItem[] = chosen.map(({ slot, option }) => {
    const more = details.find((d) => d.id === option.productId);
    return {
      slot: { id: slot.id, name: slot.name, quantity: slot.quantity },
      option: { productId: option.productId, variantId: option.variantId, productName: option.productName, supplierName: option.supplierName, imageBlobPathname: option.imageBlobPathname, imageUrl: option.imageUrl, widthMm: option.widthMm, depthMm: option.depthMm, heightMm: option.heightMm, materials: more?.materials ?? null, colour: more?.colour ?? null },
    };
  });
  const profile = roomProfile ?? projectProfile;
  const key = inputsKey([...items.map((i) => `item:${i.slot.id}:${i.option.variantId}:${i.slot.quantity}`), ...finishes.map((f) => `finish:${f}`), `style:${profile?.id ?? ""}:${profile?.updatedAt?.toISOString() ?? ""}`]);
  return { items, finishes, profile, key };
}

// The project room a tour room belongs to: its linked room, or for a tour made from site photos, the room in its key.
export const PHOTO_ROOM_PREFIX = "room:";
export function projectRoomOf(row: Pick<TourRoomRow, "planRoomId" | "roomId">): string | null {
  return row.roomId ?? (row.planRoomId.startsWith(PHOTO_ROOM_PREFIX) ? row.planRoomId.slice(PHOTO_ROOM_PREFIX.length) : null);
}

// Each tour room's chosen products with the client's price: pieces placed on the plan inside the room get a label
// in the picture, the rest are listed. The same products the pictures are made from (see chosenOptions).
async function tourProducts(studioId: string, projectId: string, plan: { id: string; geometry: PlanGeometry } | null, rows: TourRoomRow[]): Promise<Map<string, RoomProducts>> {
  const schedule = await loadSchedule(studioId, projectId);
  const pieces = plan ? (await layoutForPlan(studioId, projectId, plan.id, plan.geometry, schedule)).pieces : [];
  const out = new Map<string, RoomProducts>();
  for (const row of rows) {
    const space = plan?.geometry.rooms.find((r) => r.id === row.planRoomId);
    const roomId = projectRoomOf(row) ?? space?.roomId ?? null;
    const slots = schedule.rooms.find((r) => r.id === roomId)?.slots ?? [];
    const polygon = space ? roomPolygon(space) : null;
    const products: RoomProducts = { placed: [], listed: [] };
    for (const { slot, option } of chosenOptions(slots)) {
      const price = option.figures.sellCents ?? null;
      const mine = polygon ? pieces.filter((p) => p.slotOptionId === option.id && insidePolygon({ x: p.x, y: p.y }, polygon)).slice(0, slot.quantity) : [];
      for (const p of mine) products.placed.push({ key: p.id, name: option.productName, priceCents: price, x: p.x, y: p.y, heightMm: p.size.heightMm });
      if (mine.length < slot.quantity) products.listed.push({ key: slot.id, name: option.productName, priceCents: price, quantity: slot.quantity - mine.length });
    }
    out.set(row.planRoomId, products);
  }
  return out;
}

// The finished tour for a viewer, or null when no room has a picture yet. `src` gives the address each picture is
// served from, which differs between the studio's preview and a presentation. With `products`, each room carries its
// chosen products and their client prices.
export async function loadTourView(studioId: string, projectId: string, src: (row: TourRoomRow) => string, options: { products?: boolean } = {}): Promise<TourView | null> {
  const tour = await getTour(studioId, projectId);
  if (!tour) return null;
  const [[plan], rows] = await Promise.all([
    tour.planId ? db.select({ id: floorPlans.id, geometry: floorPlans.geometry }).from(floorPlans).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, tour.planId))).limit(1) : Promise.resolve([]),
    listTourRooms(studioId, tour.id),
  ]);
  const ready = rows.filter((r) => r.resultPathname && (r.status === "ready" || r.status === "generating" || r.status === "failed"));
  if (!ready.length || (tour.planId && !plan)) return null;
  const geometry = plan ? (plan.geometry as PlanGeometry) : null;
  const products = options.products ? await tourProducts(studioId, projectId, plan && geometry ? { id: plan.id, geometry } : null, ready) : undefined;
  if (geometry) {
    return buildTourView(
      geometry,
      ready.map((r) => ({ planRoomId: r.planRoomId, src: src(r), standX: r.shotX, standY: r.shotY, fromPhotos: r.source === "photos" })),
      tour.startPlanRoomId,
      products,
    );
  }
  // A tour made from site photos: rooms in the project's own order.
  const projectRooms = await db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))).orderBy(asc(rooms.sortOrder), asc(rooms.createdAt));
  const ordered = projectRooms.flatMap((room) => {
    const row = ready.find((r) => projectRoomOf(r) === room.id);
    return row ? [{ planRoomId: row.planRoomId, name: room.name, src: src(row) }] : [];
  });
  return buildPhotoTourView(ordered, tour.startPlanRoomId, products);
}
