import { roomAreaM2, snap, tidyPlan, wallLength, type Opening, type PlanGeometry, type PlanRoom, type ScaleInfo, type Wall } from "./geometry";
import { roomConfidence, scaleFromSamples } from "./scale";

// Turns what the model saw on a plan into editable geometry.
//
// The model traces each room as a list of corner points on a grid where the drawing is 1000 units wide.
// From rooms with printed dimensions we work out the scale, lay the rooms out in millimetres and draw a
// wall along every room edge, at whatever angle it runs. A stretch of edge shared by two rooms becomes one
// internal wall. This is a starting point for the designer to correct, not a survey.

type Point = { x: number; y: number };
export type ExtractedRoom = { name: string; lengthM: number | null; widthM: number | null; confidence?: number | null } & ({ points: Point[] } | { x: number; y: number; width: number; height: number });
export type ExtractedPlan = {
  rooms: ExtractedRoom[];
  openings: { type: "door" | "window"; x: number; y: number; widthM: number | null }[];
  ceilingHeightM: number | null;
  // Real width of the whole drawing in metres, if the plan states an overall dimension.
  overallWidthM: number | null;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

const corners = (room: ExtractedRoom): Point[] =>
  "points" in room
    ? room.points
    : [
        { x: room.x, y: room.y },
        { x: room.x + room.width, y: room.y },
        { x: room.x + room.width, y: room.y + room.height },
        { x: room.x, y: room.y + room.height },
      ];

export function geometryFromExtraction(extracted: ExtractedPlan): { plan: PlanGeometry; scaleKnown: boolean } {
  const traced = extracted.rooms
    .map((room) => ({ room, points: corners(room).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) }))
    .filter(({ room, points }) => room.name.trim() && points.length >= 3)
    .map(({ room, points }) => {
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      return { room, points, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    })
    .filter((r) => r.maxX - r.minX > 5 && r.maxY - r.minY > 5)
    .slice(0, 80);

  // Millimetres per grid unit, from every room that has printed dimensions. The longer printed
  // dimension is matched to the longer side of the room as drawn.
  const samples: number[] = [];
  for (const r of traced) {
    const { lengthM, widthM } = r.room;
    if (lengthM && widthM && lengthM > 0.5 && widthM > 0.5) {
      const w = r.maxX - r.minX;
      const h = r.maxY - r.minY;
      samples.push((Math.max(lengthM, widthM) * 1000) / Math.max(w, h), (Math.min(lengthM, widthM) * 1000) / Math.min(w, h));
    }
  }
  const originX = traced.length ? Math.min(...traced.map((r) => r.minX)) : 0;
  const originY = traced.length ? Math.min(...traced.map((r) => r.minY)) : 0;
  const drawnWidth = traced.length ? Math.max(...traced.map((r) => r.maxX)) - originX : 0;
  const fromOverall = !samples.length && Boolean(extracted.overallWidthM && drawnWidth > 0);
  const roomSamples = fromOverall ? 0 : samples.length / 2;
  if (fromOverall) samples.push((extracted.overallWidthM! * 1000) / drawnWidth);
  const measured = median(samples);
  const agreement = scaleFromSamples(samples);
  const scaleInfo: ScaleInfo = measured === null ? { source: "guess", samples: 0, spread: 0 } : fromOverall ? { source: "overall", samples: 1, spread: 0 } : { source: "printed", samples: Math.round(roomSamples), spread: Math.min(10, agreement?.spread ?? 0) };
  // With nothing printed on the plan, assume a typical house so the designer has something to rescale.
  const scale = measured ?? (drawnWidth > 0 ? 15_000 / drawnWidth : 15);
  const mmX = (v: number) => snap((v - originX) * scale, 50);
  const mmY = (v: number) => snap((v - originY) * scale, 50);

  const rooms: (PlanRoom & { outline: [number, number][] })[] = traced.map((r, i) => {
    const outline = r.points.map((p) => [mmX(p.x), mmY(p.y)] as [number, number]).filter((p, j, all) => j === 0 || p[0] !== all[j - 1][0] || p[1] !== all[j - 1][1]);
    const xs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const width = Math.max(300, Math.max(...xs) - x);
    const depth = Math.max(300, Math.max(...ys) - y);
    const name = r.room.name.trim().slice(0, 80);
    const { lengthM, widthM } = r.room;
    const printed = lengthM && widthM && lengthM > 0.5 && widthM > 0.5 && lengthM <= 100 && widthM <= 100 ? { lengthMm: Math.round(Math.max(lengthM, widthM) * 1000), widthMm: Math.round(Math.min(lengthM, widthM) * 1000) } : null;
    const judged = roomConfidence({ name, widthMm: width, depthMm: depth, areaM2: roomAreaM2({ width, depth, outline }), printed, reported: r.room.confidence ?? null, scaleSource: scaleInfo.source });
    return { id: `r${i + 1}`, name, roomId: null, x, y, width, depth, outline, read: { confidence: judged.confidence, reasons: judged.reasons, printed } };
  });

  // Every room edge lies on a line. Edges on the same line (same direction, within 150 mm) are laid end to
  // end along it and split at each other's ends. A stretch used by two rooms is internal, by one is external.
  type Edge = { angle: number; offset: number; from: number; to: number };
  const edges: Edge[] = [];
  for (const room of rooms) {
    for (let i = 0; i < room.outline.length; i++) {
      const [x1, y1] = room.outline[i];
      const [x2, y2] = room.outline[(i + 1) % room.outline.length];
      if (Math.hypot(x2 - x1, y2 - y1) < 100) continue;
      // Direction of the line as an angle from 0 up to 180 degrees, so both ways along it count as the same.
      let angle = Math.atan2(y2 - y1, x2 - x1);
      if (angle < 0) angle += Math.PI;
      if (angle >= Math.PI - 1e-9) angle = 0;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      // How far the line sits from the origin, and where the edge's ends fall along it.
      const offset = -x1 * dy + y1 * dx;
      const a = x1 * dx + y1 * dy;
      const b = x2 * dx + y2 * dy;
      edges.push({ angle, offset, from: Math.min(a, b), to: Math.max(a, b) });
    }
  }
  const groups: Edge[][] = [];
  for (const edge of edges) {
    const match = groups.find((g) => Math.abs(g[0].angle - edge.angle) < 0.05 && Math.abs(g[0].offset - edge.offset) <= 150);
    if (match) match.push(edge);
    else groups.push([edge]);
  }

  const walls: Wall[] = [];
  for (const group of groups) {
    const angle = group[0].angle;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const offset = median(group.map((e) => e.offset))!;
    const at = (along: number) => ({ x: snap(along * dx - offset * dy, 50), y: snap(along * dy + offset * dx, 50) });
    const cuts = [...new Set(group.flatMap((e) => [e.from, e.to]))].sort((a, b) => a - b);
    let run: { from: number; to: number; external: boolean } | null = null;
    const flush = () => {
      if (run && run.to - run.from >= 100) {
        const start = at(run.from);
        const end = at(run.to);
        walls.push({ id: `w${walls.length + 1}`, x1: start.x, y1: start.y, x2: end.x, y2: end.y, thickness: run.external ? 230 : 90, external: run.external });
      }
      run = null;
    };
    for (let i = 0; i < cuts.length - 1; i++) {
      const from = cuts[i];
      const to = cuts[i + 1];
      if (to - from < 1) continue;
      const users = group.filter((e) => e.from <= from + 0.5 && e.to >= to - 0.5).length;
      if (!users) {
        flush();
        continue;
      }
      const external = users === 1;
      if (run && run.external === external && Math.abs(run.to - from) < 1) run.to = to;
      else {
        flush();
        run = { from, to, external };
      }
    }
    flush();
  }

  // Each door or window is attached to the nearest wall.
  const openings: Opening[] = [];
  for (const o of extracted.openings.slice(0, 200)) {
    const px = (o.x - originX) * scale;
    const py = (o.y - originY) * scale;
    let best: { wall: Wall; distance: number; along: number } | null = null;
    for (const wall of walls) {
      const length = wallLength(wall);
      if (!length) continue;
      const t = Math.max(0, Math.min(1, ((px - wall.x1) * (wall.x2 - wall.x1) + (py - wall.y1) * (wall.y2 - wall.y1)) / (length * length)));
      const distance = Math.hypot(px - (wall.x1 + t * (wall.x2 - wall.x1)), py - (wall.y1 + t * (wall.y2 - wall.y1)));
      if (!best || distance < best.distance) best = { wall, distance, along: t * length };
    }
    if (!best || best.distance > 1500) continue;
    const width = Math.max(600, Math.min(4000, snap((o.widthM ?? (o.type === "door" ? 0.82 : 1.5)) * 1000, 10)));
    openings.push({ id: `o${openings.length + 1}`, wallId: best.wall.id, type: o.type, offset: Math.max(0, snap(best.along - width / 2, 10)), width, head: o.type === "door" ? 2040 : 2100, sill: o.type === "door" ? 0 : 900 });
  }

  const ceiling = extracted.ceilingHeightM && extracted.ceilingHeightM >= 1.8 && extracted.ceilingHeightM <= 8 ? Math.round(extracted.ceilingHeightM * 1000) : 2700;
  // A plain rectangle does not need its outline kept. Only rooms with another shape carry one.
  const isRectangle = (r: (typeof rooms)[number]) => r.outline.length === 4 && r.outline.every(([x, y]) => (x === r.x || x === r.x + r.width) && (y === r.y || y === r.y + r.depth));
  const finalRooms: PlanRoom[] = rooms.map((r) => (isRectangle(r) ? { id: r.id, name: r.name, roomId: r.roomId, x: r.x, y: r.y, width: r.width, depth: r.depth, read: r.read } : r));
  // The uploaded image spans the grid from 0 to 1000 across, so this is where it sits behind the drawing.
  const underlay = traced.length ? { x: Math.round(-originX * scale) || 0, y: Math.round(-originY * scale) || 0, width: Math.max(500, Math.round(1000 * scale)) } : undefined;
  return { plan: tidyPlan({ ceilingHeight: ceiling, walls, openings, rooms: finalRooms, ...(underlay ? { underlay } : {}), scale: scaleInfo }), scaleKnown: measured !== null };
}
