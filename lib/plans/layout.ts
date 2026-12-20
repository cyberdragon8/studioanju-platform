import { z } from "zod";
import type { Wall } from "./geometry";
import { colourWord } from "./materials";

// Laying out real products on a floor plan. Pure, so it runs the same in the editor, the 3D view and tests.
//
// Plan space is whole millimetres with x running right and y running down, so one plan unit is one millimetre
// and a product's footprint is drawn at exactly its catalogue size. Rotation is in whole degrees, clockwise as
// seen on the plan. A piece's front faces down the page at 0 degrees.

export const PLAN_UNITS_PER_MM = 1;
export const WALKWAY_MM = 600;
// Overlaps smaller than this are treated as touching, so a piece pushed up against a wall is not flagged.
export const OVERLAP_TOLERANCE_MM = 5;

export const mmToPlanUnits = (mm: number, unitsPerMm = PLAN_UNITS_PER_MM) => mm * unitsPerMm;
export const planUnitsToMm = (units: number, unitsPerMm = PLAN_UNITS_PER_MM) => units / unitsPerMm;

// Any angle brought into 0 to 359 whole degrees.
export function normaliseRotation(degrees: number) {
  if (!Number.isFinite(degrees)) return 0;
  return ((Math.round(degrees) % 360) + 360) % 360;
}

// A quarter turn clockwise, landing on the next square angle.
export const quarterTurn = (degrees: number) => normaliseRotation(Math.floor(normaliseRotation(degrees) / 90) * 90 + 90);

export const placementSchema = z.object({
  id: z.uuid(),
  slotOptionId: z.uuid().nullable(),
  variantId: z.uuid(),
  roomId: z.uuid().nullable(),
  x: z.number().int().min(-500_000).max(500_000),
  y: z.number().int().min(-500_000).max(500_000),
  rotation: z.number().int().min(0).max(359),
});
export const placementsSchema = z.array(placementSchema).max(400);
export type PlacementInput = z.infer<typeof placementSchema>;

export type Size = { widthMm: number; depthMm: number; heightMm: number };
// The size used for a piece, and whether it came from the catalogue or is a stand in.
export type PieceSize = Size & { sized: boolean };

// Stand in sizes for products with no size on file, matched on words in the item or product name.
const defaults: [RegExp, Size][] = [
  [/coffee table/i, { widthMm: 1200, depthMm: 600, heightMm: 400 }],
  [/side table|bedside|nightstand/i, { widthMm: 500, depthMm: 450, heightMm: 550 }],
  [/dining table|table/i, { widthMm: 1800, depthMm: 900, heightMm: 750 }],
  [/sofa|couch|lounge|settee/i, { widthMm: 2100, depthMm: 950, heightMm: 800 }],
  [/bed\b|bed frame|bedhead/i, { widthMm: 1530, depthMm: 2030, heightMm: 1000 }],
  [/armchair|accent chair|occasional chair/i, { widthMm: 800, depthMm: 850, heightMm: 800 }],
  [/stool/i, { widthMm: 400, depthMm: 400, heightMm: 650 }],
  [/chair/i, { widthMm: 500, depthMm: 550, heightMm: 850 }],
  [/rug/i, { widthMm: 2400, depthMm: 1700, heightMm: 10 }],
  [/desk/i, { widthMm: 1400, depthMm: 700, heightMm: 750 }],
  [/sideboard|buffet|credenza|cabinet|dresser|tallboy|console/i, { widthMm: 1800, depthMm: 450, heightMm: 800 }],
  [/lamp|light/i, { widthMm: 400, depthMm: 400, heightMm: 1500 }],
  [/ottoman|pouf/i, { widthMm: 600, depthMm: 600, heightMm: 420 }],
];
export const FALLBACK_SIZE: Size = { widthMm: 600, depthMm: 600, heightMm: 750 };

export function pieceSize(dims: { widthMm: number | null; depthMm: number | null; heightMm: number | null }, hint: string): PieceSize {
  if (dims.widthMm && dims.depthMm) return { widthMm: dims.widthMm, depthMm: dims.depthMm, heightMm: dims.heightMm ?? 750, sized: true };
  const guess = defaults.find(([pattern]) => pattern.test(hint))?.[1] ?? FALLBACK_SIZE;
  return { ...guess, sized: false };
}

// Sofas and beds get a walkway shown in front of them.
export const wantsWalkway = (hint: string) => /sofa|couch|lounge|settee|\bbed\b|bed frame/i.test(hint);

export type Box = { x: number; y: number; widthMm: number; depthMm: number; rotation: number };
type Point = [number, number];

function axes(rotation: number) {
  const r = (normaliseRotation(rotation) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  // Along the piece's width, and along its depth towards its front.
  return { u: [cos, sin] as Point, v: [-sin, cos] as Point };
}

export function corners(box: Box): Point[] {
  const { u, v } = axes(box.rotation);
  const hw = mmToPlanUnits(box.widthMm) / 2;
  const hd = mmToPlanUnits(box.depthMm) / 2;
  return [
    [box.x - u[0] * hw - v[0] * hd, box.y - u[1] * hw - v[1] * hd],
    [box.x + u[0] * hw - v[0] * hd, box.y + u[1] * hw - v[1] * hd],
    [box.x + u[0] * hw + v[0] * hd, box.y + u[1] * hw + v[1] * hd],
    [box.x - u[0] * hw + v[0] * hd, box.y - u[1] * hw + v[1] * hd],
  ];
}

// The width and depth of the upright rectangle a turned piece takes up on the plan.
export function footprint(box: Pick<Box, "widthMm" | "depthMm" | "rotation">) {
  const r = (normaliseRotation(box.rotation) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(r));
  const sin = Math.abs(Math.sin(r));
  const w = mmToPlanUnits(box.widthMm);
  const d = mmToPlanUnits(box.depthMm);
  // Rounded to a tenth of a millimetre so square turns give exact numbers.
  const round = (n: number) => Math.round(n * 10) / 10;
  return { width: round(w * cos + d * sin), depth: round(w * sin + d * cos) };
}

function project(points: Point[], axis: Point) {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of points) {
    const p = x * axis[0] + y * axis[1];
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

// Whether two turned rectangles overlap by more than the tolerance, by the separating axis test.
export function boxesOverlap(a: Box, b: Box, tolerance = OVERLAP_TOLERANCE_MM) {
  const ca = corners(a);
  const cb = corners(b);
  const aa = axes(a.rotation);
  const ab = axes(b.rotation);
  for (const axis of [aa.u, aa.v, ab.u, ab.v]) {
    const pa = project(ca, axis);
    const pb = project(cb, axis);
    if (Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min) <= tolerance) return false;
  }
  return true;
}

// A wall as a rectangle of its real thickness.
export function wallBox(wall: Pick<Wall, "x1" | "y1" | "x2" | "y2" | "thickness">): Box {
  const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  return { x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2, widthMm: length, depthMm: wall.thickness, rotation: (Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1) * 180) / Math.PI };
}

// The walkway in front of a piece, as a rectangle the width of the piece.
export function walkwayBox(box: Box, depthMm = WALKWAY_MM): Box {
  const { v } = axes(box.rotation);
  const offset = mmToPlanUnits(box.depthMm) / 2 + mmToPlanUnits(depthMm) / 2;
  return { x: box.x + v[0] * offset, y: box.y + v[1] * offset, widthMm: box.widthMm, depthMm, rotation: box.rotation };
}

export type PlacedBox = Box & { id: string };
export type LayoutWarning = { hitsWall: boolean; overlaps: string[] };

// For each piece, whether it runs into a wall and which other pieces it overlaps.
// Rugs lie under furniture, so pieces whose names say rug are left out of the overlap check.
export function layoutWarnings(pieces: (PlacedBox & { flat?: boolean })[], walls: Pick<Wall, "x1" | "y1" | "x2" | "y2" | "thickness">[]) {
  const boxes = walls.map(wallBox);
  const out = new Map<string, LayoutWarning>();
  for (const p of pieces) out.set(p.id, { hitsWall: !p.flat && boxes.some((w) => boxesOverlap(p, w)), overlaps: [] });
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i];
      const b = pieces[j];
      if (a.flat || b.flat) continue;
      if (boxesOverlap(a, b)) {
        out.get(a.id)!.overlaps.push(b.id);
        out.get(b.id)!.overlaps.push(a.id);
      }
    }
  }
  return out;
}

export const isFlat = (hint: string) => /\brugs?\b/i.test(hint);

// Moves placements with the plan when the whole plan is rescaled. Pieces keep their real size.
export function scalePlacements<T extends { x: number; y: number }>(list: T[], factor: number): T[] {
  if (!Number.isFinite(factor) || factor <= 0) return list;
  return list.map((p) => ({ ...p, x: Math.round(p.x * factor), y: Math.round(p.y * factor) }));
}

// A plain colour for a piece in 3D, read from the colour words recorded for the product.
export const DEFAULT_PIECE_COLOUR = "#9a8c78";

export function colourFor(text: string | null | undefined) {
  return colourWord(text)?.hex ?? DEFAULT_PIECE_COLOUR;
}

// A product that can be put on the plan: the selected option for an item in one of the project's rooms.
export type TrayItem = {
  slotOptionId: string;
  variantId: string;
  roomId: string;
  roomName: string;
  // The space on this plan linked to the room, where the piece is dropped when placed with a button.
  planRoomId: string | null;
  name: string;
  productName: string;
  quantity: number;
  size: PieceSize;
  colour: string;
  imageUrl: string | null;
  walkway: boolean;
  flat: boolean;
  // The item, product and type words together, used to tell what kind of piece it is when placing automatically.
  hint?: string;
};

// A piece on the plan, ready to draw.
export type Piece = {
  id: string;
  slotOptionId: string | null;
  variantId: string;
  roomId: string | null;
  x: number;
  y: number;
  rotation: number;
  name: string;
  productName: string;
  size: PieceSize;
  colour: string;
  imageUrl: string | null;
  walkway: boolean;
  flat: boolean;
  // What the product is and is made of, for drawing it in 3D. Set when the piece is loaded for a 3D view.
  look?: PieceLook;
};

// Words that describe a product: its item and product names and type, its colour words and its materials.
export type PieceLook = { hint: string; colour: string | null; materials: string | null };

export const pieceBox = (p: Pick<Piece, "id" | "x" | "y" | "rotation" | "size" | "flat">) => ({ id: p.id, x: p.x, y: p.y, rotation: p.rotation, widthMm: p.size.widthMm, depthMm: p.size.depthMm, flat: p.flat });

export function pieceFromTray(item: TrayItem, id: string, at: { x: number; y: number }): Piece {
  return { id, slotOptionId: item.slotOptionId, variantId: item.variantId, roomId: item.roomId, x: Math.round(at.x), y: Math.round(at.y), rotation: 0, name: item.name, productName: item.productName, size: item.size, colour: item.colour, imageUrl: item.imageUrl, walkway: item.walkway, flat: item.flat };
}

export const toPlacementInput = (p: Piece): PlacementInput => ({ id: p.id, slotOptionId: p.slotOptionId, variantId: p.variantId, roomId: p.roomId, x: Math.round(p.x), y: Math.round(p.y), rotation: normaliseRotation(p.rotation) });

// Whether the walkway in front of a piece is blocked by a wall or another piece.
export function walkwayBlocked(piece: Piece, others: Piece[], walls: Pick<Wall, "x1" | "y1" | "x2" | "y2" | "thickness">[]) {
  const zone = walkwayBox(pieceBox(piece));
  return walls.some((w) => boxesOverlap(zone, wallBox(w))) || others.some((o) => o.id !== piece.id && !o.flat && boxesOverlap(zone, pieceBox(o)));
}
