import { z } from "zod";

// A floor plan as data. All measurements are whole millimetres. The origin is the plan's top left,
// x runs right and y runs down, the way a plan is drawn.

const mm = z.number().int().min(-500_000).max(500_000);
const id = z.string().min(1).max(40);

export const wallSchema = z.object({ id, x1: mm, y1: mm, x2: mm, y2: mm, thickness: z.number().int().min(40).max(600), external: z.boolean() });
export const openingSchema = z.object({
  id,
  wallId: id,
  type: z.enum(["door", "window"]),
  // Distance from the wall's first end to the near edge of the opening.
  offset: z.number().int().min(0).max(100_000),
  width: z.number().int().min(200).max(10_000),
  // Height of the top of the opening above the floor, and of its sill (0 for a door).
  head: z.number().int().min(300).max(6_000),
  sill: z.number().int().min(0).max(4_000),
});
export const planRoomSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  // The project room this space belongs to, if any.
  roomId: z.string().uuid().nullable(),
  // A rectangle in plan space used for the label, area and placing furniture.
  x: mm,
  y: mm,
  width: z.number().int().min(300).max(100_000),
  depth: z.number().int().min(300).max(100_000),
  // The room's true outline as corner points, when it is not a plain rectangle (for example an L shape).
  outline: z.array(z.tuple([mm, mm])).min(3).max(40).optional(),
  // How sure the reading was, for a room redrawn from an upload: a score from 0 to 1, the reasons it may be off and
  // the size printed on the plan, if any. Left out for rooms drawn by hand.
  read: z
    .object({
      confidence: z.number().min(0).max(1),
      reasons: z.array(z.string().max(160)).max(6),
      printed: z.object({ lengthMm: z.number().int().min(300).max(100_000), widthMm: z.number().int().min(300).max(100_000) }).nullable(),
    })
    .optional(),
  // True once the designer has checked this room's name and size against the original.
  checked: z.boolean().optional(),
});

// How the plan's millimetres were worked out: from sizes printed on the plan, from an overall width, a guess, or a
// length the designer measured. Samples is how many printed sizes were used, spread how far apart they were (0.05 is 5%).
export const scaleInfoSchema = z.object({
  source: z.enum(["printed", "overall", "guess", "reference"]),
  samples: z.number().int().min(0).max(400),
  spread: z.number().min(0).max(10),
  referenceMm: z.number().int().min(100).max(100_000).optional(),
});
export type ScaleInfo = z.infer<typeof scaleInfoSchema>;

// Where the designer has placed a piece of furniture. The key ties it to a selected item on the project.
export const placedFurnitureSchema = z.object({ key: z.string().min(1).max(80), x: mm, y: mm, turned: z.boolean() });

export const planGeometrySchema = z.object({
  ceilingHeight: z.number().int().min(1_800).max(8_000),
  walls: z.array(wallSchema).max(400),
  openings: z.array(openingSchema).max(400),
  rooms: z.array(planRoomSchema).max(80),
  furniture: z.array(placedFurnitureSchema).max(400).optional(),
  // Where the uploaded plan image sits behind the drawing, so it can be traced over. Width in millimetres.
  underlay: z.object({ x: mm, y: mm, width: z.number().int().min(500).max(1_000_000) }).optional(),
  scale: scaleInfoSchema.optional(),
});

export type Wall = z.infer<typeof wallSchema>;
export type Opening = z.infer<typeof openingSchema>;
export type PlanRoom = z.infer<typeof planRoomSchema>;
export type PlanGeometry = z.infer<typeof planGeometrySchema>;
export type PlacedFurniture = z.infer<typeof placedFurnitureSchema>;

export const emptyPlan = (): PlanGeometry => ({ ceilingHeight: 2700, walls: [], openings: [], rooms: [] });

export const wallLength = (w: Pick<Wall, "x1" | "y1" | "x2" | "y2">) => Math.round(Math.hypot(w.x2 - w.x1, w.y2 - w.y1));
export const snap = (value: number, grid = 50) => Math.round(value / grid) * grid;
// Floor area in square metres. Uses the true outline when the room has one.
export function roomAreaM2(r: Pick<PlanRoom, "width" | "depth"> & { outline?: [number, number][] }) {
  if (!r.outline) return Math.round((r.width * r.depth) / 10_000) / 100;
  let twice = 0;
  for (let i = 0; i < r.outline.length; i++) {
    const [x1, y1] = r.outline[i];
    const [x2, y2] = r.outline[(i + 1) % r.outline.length];
    twice += x1 * y2 - x2 * y1;
  }
  return Math.round(Math.abs(twice) / 2 / 10_000) / 100;
}

export function planBounds(plan: PlanGeometry) {
  const xs = [...plan.walls.flatMap((w) => [w.x1, w.x2]), ...plan.rooms.flatMap((r) => [r.x, r.x + r.width])];
  const ys = [...plan.walls.flatMap((w) => [w.y1, w.y2]), ...plan.rooms.flatMap((r) => [r.y, r.y + r.depth])];
  if (!xs.length) return { minX: 0, minY: 0, maxX: 8000, maxY: 6000 };
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// Scales the whole plan so that a wall drawn at one length becomes its true measured length.
export function rescalePlan(plan: PlanGeometry, factor: number): PlanGeometry {
  if (!Number.isFinite(factor) || factor <= 0) return plan;
  const s = (v: number) => Math.round(v * factor);
  return {
    ceilingHeight: plan.ceilingHeight,
    walls: plan.walls.map((w) => ({ ...w, x1: s(w.x1), y1: s(w.y1), x2: s(w.x2), y2: s(w.y2) })),
    // Doors and windows keep their real size. Only their position along the wall moves.
    openings: plan.openings.map((o) => ({ ...o, offset: s(o.offset) })),
    rooms: plan.rooms.map((r) => ({ ...r, x: s(r.x), y: s(r.y), width: Math.max(300, s(r.width)), depth: Math.max(300, s(r.depth)), ...(r.outline ? { outline: r.outline.map(([x, y]) => [s(x), s(y)] as [number, number]) } : {}) })),
    ...(plan.furniture ? { furniture: plan.furniture.map((f) => ({ ...f, x: s(f.x), y: s(f.y) })) } : {}),
    ...(plan.underlay ? { underlay: { x: s(plan.underlay.x), y: s(plan.underlay.y), width: Math.max(500, s(plan.underlay.width)) } } : {}),
    ...(plan.scale ? { scale: plan.scale } : {}),
  };
}

// Removes openings whose wall is gone and pulls each opening back inside its wall.
export function tidyPlan(plan: PlanGeometry): PlanGeometry {
  const walls = plan.walls.filter((w) => wallLength(w) >= 100);
  const byId = new Map(walls.map((w) => [w.id, w]));
  const openings = plan.openings.flatMap((o) => {
    const wall = byId.get(o.wallId);
    if (!wall) return [];
    const length = wallLength(wall);
    const width = Math.min(o.width, length);
    if (width < 200) return [];
    return [{ ...o, width, offset: Math.max(0, Math.min(o.offset, length - width)), sill: Math.min(o.sill, o.head - 100) }];
  });
  return { ...plan, walls, openings };
}

export type WallPiece = { start: number; end: number; bottom: number; top: number };

// Breaks a wall into solid blocks around its doors and windows, for drawing in 3D.
// Each piece runs from start to end along the wall and from bottom to top in height.
export function wallPieces(wall: Wall, openings: Opening[], ceilingHeight: number): WallPiece[] {
  const length = wallLength(wall);
  const mine = openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({ ...o, offset: Math.max(0, Math.min(o.offset, length)), end: Math.max(0, Math.min(o.offset + o.width, length)) }))
    .filter((o) => o.end - o.offset >= 50)
    .sort((a, b) => a.offset - b.offset);

  const pieces: WallPiece[] = [];
  let cursor = 0;
  for (const o of mine) {
    const start = Math.max(o.offset, cursor);
    if (start > cursor) pieces.push({ start: cursor, end: start, bottom: 0, top: ceilingHeight });
    if (o.end <= start) continue;
    if (o.sill > 0) pieces.push({ start, end: o.end, bottom: 0, top: Math.min(o.sill, ceilingHeight) });
    if (o.head < ceilingHeight) pieces.push({ start, end: o.end, bottom: o.head, top: ceilingHeight });
    cursor = o.end;
  }
  if (cursor < length) pieces.push({ start: cursor, end: length, bottom: 0, top: ceilingHeight });
  return pieces;
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export type FurnitureItem = {
  key: string;
  planRoomId: string;
  name: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  // How the piece looks in 3D, when known: its colour and the words that describe it.
  colour?: string;
  look?: { hint: string; colour: string | null; materials: string | null };
};
export type FurnitureSpot = FurnitureItem & { x: number; y: number; turned: boolean };

// Where each piece of furniture sits on the plan, as the centre point of its footprint.
// A piece the designer has placed stays where they put it. The rest are set out in rows inside their room.
export function placeFurniture(plan: PlanGeometry, items: FurnitureItem[]): FurnitureSpot[] {
  const saved = new Map((plan.furniture ?? []).map((f) => [f.key, f]));
  const spots: FurnitureSpot[] = [];
  for (const room of plan.rooms) {
    const gap = 350;
    let x = room.x + gap;
    let y = room.y + gap;
    let rowDepth = 0;
    for (const item of items.filter((i) => i.planRoomId === room.id)) {
      const placed = saved.get(item.key);
      if (placed) {
        spots.push({ ...item, x: placed.x, y: placed.y, turned: placed.turned });
        continue;
      }
      if (x + item.widthMm > room.x + room.width - gap / 2 && x > room.x + gap) {
        x = room.x + gap;
        y += rowDepth + gap;
        rowDepth = 0;
      }
      spots.push({ ...item, x: x + item.widthMm / 2, y: y + item.depthMm / 2, turned: false });
      x += item.widthMm + gap;
      rowDepth = Math.max(rowDepth, item.depthMm);
    }
  }
  return spots;
}
