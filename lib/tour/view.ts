import type { PlanGeometry } from "@/lib/plans/geometry";
import { EYE_HEIGHT_MM, hotspotsFor, planYaw, roomPolygon, standingPointFor, type Hotspot, type Point } from "./geometry";

// What a tour viewer is given: each finished room's picture, where it was taken from, its way-through markers, a
// small floor plan, and the room's chosen products with the client's price. Pure, and free of anything a client must
// not see: no suppliers, costs, margins or product ids.
//
// A tour made from site photos has no plan, so it has no small floor plan, standing points or doorway markers. Its
// rooms are stepped through with Next and Previous.

// A product label placed in the picture, in the direction of where the piece stands on the plan.
export type TourProductSpot = { key: string; name: string; priceCents: number | null; yaw: number; pitch: number };
// A chosen product with no place on the plan, listed beside the picture.
export type TourProductItem = { key: string; name: string; priceCents: number | null; quantity: number };
export type TourRoomView = { id: string; name: string; src: string; at: Point | null; hotspots: Hotspot[]; products?: TourProductSpot[]; items?: TourProductItem[] };
export type TourMap = { walls: [number, number, number, number, number][]; rooms: { id: string; name: string; points: Point[] }[]; bounds: { minX: number; minY: number; maxX: number; maxY: number } };
export type TourView = { rooms: TourRoomView[]; startId: string; map: TourMap | null };

// Products for one room: placed pieces get a label in the picture, the rest are listed.
export type RoomProducts = { placed: { key: string; name: string; priceCents: number | null; x: number; y: number; heightMm: number }[]; listed: TourProductItem[] };

// Where each placed piece's label sits in the picture: towards the piece, at about its top (no higher than a
// tabletop for tall pieces, so labels stay near eye level). Pieces under the camera's feet are left to the list.
export function productSpots(at: Point, pieces: RoomProducts["placed"]): { spots: TourProductSpot[]; tooClose: RoomProducts["placed"] } {
  const spots: TourProductSpot[] = [];
  const tooClose: RoomProducts["placed"] = [];
  for (const p of pieces) {
    const distance = Math.hypot(p.x - at.x, p.y - at.y);
    if (distance < 350) {
      tooClose.push(p);
      continue;
    }
    spots.push({ key: p.key, name: p.name, priceCents: p.priceCents, yaw: planYaw(at, p), pitch: Math.atan2(Math.min(Math.max(p.heightMm, 300), 900) - EYE_HEIGHT_MM, distance) });
  }
  return { spots, tooClose };
}

function withProducts(room: Omit<TourRoomView, "products" | "items">, products: RoomProducts | undefined, lined = true): TourRoomView {
  if (!products) return room;
  if (!room.at || !lined) return { ...room, products: [], items: [...products.placed.map((p) => ({ key: p.key, name: p.name, priceCents: p.priceCents, quantity: 1 })), ...products.listed] };
  const { spots, tooClose } = productSpots(room.at, products.placed);
  return { ...room, products: spots, items: [...tooClose.map((p) => ({ key: p.key, name: p.name, priceCents: p.priceCents, quantity: 1 })), ...products.listed] };
}

// A tour made from site photos: the rooms in the order given, with no plan.
export function buildPhotoTourView(ready: { planRoomId: string; name: string; src: string }[], startPlanRoomId: string | null, products?: Map<string, RoomProducts>): TourView | null {
  if (!ready.length) return null;
  const rooms = ready.map((r) => withProducts({ id: r.planRoomId, name: r.name, src: r.src, at: null, hotspots: [] }, products?.get(r.planRoomId)));
  return { rooms, startId: rooms.some((r) => r.id === startPlanRoomId) ? startPlanRoomId! : rooms[0].id, map: null };
}

// fromPhotos: made from site photos, so the picture does not line up with the plan and gets no doorway markers or
// placed labels, only the list of products.
export type ReadyPanorama = { planRoomId: string; src: string; standX: number | null; standY: number | null; fromPhotos?: boolean };

export function tourMap(plan: Pick<PlanGeometry, "walls" | "rooms">): TourMap {
  const rooms = plan.rooms.map((r) => ({ id: r.id, name: r.name, points: roomPolygon(r) }));
  const xs = [...plan.walls.flatMap((w) => [w.x1, w.x2]), ...rooms.flatMap((r) => r.points.map((p) => p.x))];
  const ys = [...plan.walls.flatMap((w) => [w.y1, w.y2]), ...rooms.flatMap((r) => r.points.map((p) => p.y))];
  const bounds = xs.length ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) } : { minX: 0, minY: 0, maxX: 8000, maxY: 6000 };
  return { walls: plan.walls.map((w) => [w.x1, w.y1, w.x2, w.y2, w.thickness]), rooms, bounds };
}

// Where each space's camera stands: the designer's point when it is still inside the room, otherwise the middle.
export function standingPoints(plan: Pick<PlanGeometry, "rooms">, chosen: Map<string, Point | null>): Map<string, Point> {
  return new Map(plan.rooms.map((r) => [r.id, standingPointFor(r, chosen.get(r.id) ?? null)]));
}

// A tour of the rooms that have a finished picture. Markers only lead to rooms that are in the tour.
export function buildTourView(plan: PlanGeometry, ready: ReadyPanorama[], startPlanRoomId: string | null, products?: Map<string, RoomProducts>): TourView | null {
  const present = ready.filter((p) => plan.rooms.some((r) => r.id === p.planRoomId));
  if (!present.length) return null;
  const standing = standingPoints(plan, new Map(present.map((p) => [p.planRoomId, p.standX != null && p.standY != null ? { x: p.standX, y: p.standY } : null])));
  const inTour = new Set(present.map((p) => p.planRoomId));
  // Rooms in the order they are drawn on the plan, so the list reads the same every time.
  const rooms: TourRoomView[] = plan.rooms.flatMap((room) => {
    const panorama = present.find((p) => p.planRoomId === room.id);
    if (!panorama) return [];
    return [withProducts({ id: room.id, name: room.name, src: panorama.src, at: standing.get(room.id)!, hotspots: panorama.fromPhotos ? [] : hotspotsFor(plan, room.id, standing, inTour) }, products?.get(room.id), !panorama.fromPhotos)];
  });
  const startId = rooms.some((r) => r.id === startPlanRoomId) ? startPlanRoomId! : rooms[0].id;
  return { rooms, startId, map: tourMap(plan) };
}
