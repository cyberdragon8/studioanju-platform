import { wallLength, type PlanGeometry } from "@/lib/plans/geometry";
import { EYE_HEIGHT_MM, type Pixels, type Point } from "./geometry";

// The plain 360 degree view of a room, drawn straight from the floor plan on the server, so a photo tour can be made
// by a background job with no browser open. Pure, so it is tested. It follows the same picture layout as the capture
// in the 3D view (lib/tour/geometry.ts): the middle column looks up the page, moving right turns clockwise, the top
// row looks straight up and the bottom row straight down.
//
// Walls are vertical, so each column is worked out once: every wall and furniture block the column's direction meets,
// nearest first. Each row then only asks which of those it reaches at its own tilt, or whether it meets the floor or
// ceiling first. Doorways and windows let the view through to whatever is beyond.

export type BaseBlock = { x: number; y: number; rotation: number; widthMm: number; depthMm: number; heightMm: number; colour?: string };
export type Rgb = [number, number, number];
export type BasePalette = { wall: Rgb; floor: Rgb; ceiling: Rgb; outside: Rgb; frame: Rgb; block: Rgb; planks?: boolean };

// Plain and untextured, the way the image model is told the view looks.
export const PLAIN_PALETTE: BasePalette = { wall: [226, 224, 219], floor: [176, 168, 156], ceiling: [244, 243, 240], outside: [236, 242, 247], frame: [150, 146, 140], block: [128, 126, 122] };

type Hit = { t: number; kind: "wall"; along: number; wallIndex: number; shade: number } | { t: number; exit: number; kind: "block"; block: number; shade: number };

function hexColour(value: string | undefined): Rgb | null {
  const m = value?.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Where a ray from `o` along `d` meets the segment a to b: its distance along the ray and how far along the segment.
function raySegment(o: Point, d: Point, a: Point, b: Point): { t: number; s: number } | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const denominator = d.x * ey - d.y * ex;
  if (Math.abs(denominator) < 1e-9) return null;
  const ax = a.x - o.x;
  const ay = a.y - o.y;
  const t = (ax * ey - ay * ex) / denominator;
  const s = (ax * d.y - ay * d.x) / denominator;
  return t > 1 && s >= 0 && s <= 1 ? { t, s } : null;
}

// The four corners of a block's footprint. Rotation is clockwise on the plan, in degrees.
export function blockCorners(b: Pick<BaseBlock, "x" | "y" | "rotation" | "widthMm" | "depthMm">): Point[] {
  const r = (b.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const hw = b.widthMm / 2;
  const hd = b.depthMm / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([x, y]) => ({ x: b.x + x * c - y * s, y: b.y + x * s + y * c }));
}

export function renderBasePanorama(plan: Pick<PlanGeometry, "walls" | "openings" | "ceilingHeight">, at: Point, blocks: BaseBlock[], width = 2048, palette: BasePalette = PLAIN_PALETTE): Pixels {
  const height = width / 2;
  const data = new Uint8ClampedArray(width * height * 3);
  const ceiling = plan.ceilingHeight;
  const walls = plan.walls.map((w) => {
    const length = Math.max(1, wallLength(w));
    // The wall's facing, for a little light and shade: walls square to the light are brighter.
    const nx = -(w.y2 - w.y1) / length;
    const ny = (w.x2 - w.x1) / length;
    const openings = plan.openings.filter((o) => o.wallId === w.id).map((o) => ({ from: o.offset, to: o.offset + o.width, sill: o.sill, head: o.head, door: o.type === "door" }));
    return { a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 }, length, half: w.thickness / 2, shade: 0.86 + 0.14 * Math.abs(nx * 0.6 + ny * 0.8), openings, external: w.external };
  });
  const boxes = blocks.map((b) => ({ corners: blockCorners(b), height: Math.max(20, b.heightMm), colour: hexColour(b.colour) ?? palette.block }));

  const put = (i: number, [r, g, b]: Rgb, k: number) => {
    data[i] = r * k;
    data[i + 1] = g * k;
    data[i + 2] = b * k;
  };

  for (let u = 0; u < width; u++) {
    const yaw = ((u + 0.5) / width - 0.5) * 2 * Math.PI;
    const d = { x: Math.sin(yaw), y: -Math.cos(yaw) };
    const hits: Hit[] = [];
    for (const [wallIndex, w] of walls.entries()) {
      const hit = raySegment(at, d, w.a, w.b);
      if (!hit) continue;
      // The wall's face, not its centre line: half its thickness nearer, more so when met at a glancing angle.
      const facing = Math.abs((d.x * (w.b.y - w.a.y) - d.y * (w.b.x - w.a.x)) / w.length);
      hits.push({ t: Math.max(1, hit.t - w.half / Math.max(0.25, facing)), kind: "wall", along: hit.s * w.length, wallIndex, shade: w.shade });
    }
    for (const [block, box] of boxes.entries()) {
      let enter = Infinity;
      let exit = -Infinity;
      let shade = 1;
      for (let k = 0; k < 4; k++) {
        const a = box.corners[k];
        const b = box.corners[(k + 1) % 4];
        const hit = raySegment(at, d, a, b);
        if (!hit) continue;
        if (hit.t < enter) {
          enter = hit.t;
          const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          shade = 0.7 + 0.3 * Math.abs((-(b.y - a.y) / length) * 0.6 + ((b.x - a.x) / length) * 0.8);
        }
        exit = Math.max(exit, hit.t);
      }
      if (Number.isFinite(enter) && exit > enter) hits.push({ t: enter, exit, kind: "block", block, shade });
    }
    hits.sort((p, q) => p.t - q.t);

    for (let v = 0; v < height; v++) {
      const pitch = (0.5 - (v + 0.5) / height) * Math.PI;
      const tan = Math.tan(pitch);
      // How far away the floor or ceiling is met, looking this way.
      const reach = tan < -1e-6 ? EYE_HEIGHT_MM / -tan : tan > 1e-6 ? (ceiling - EYE_HEIGHT_MM) / tan : Infinity;
      const i = (v * width + u) * 3;
      let drawn = false;
      // The nearest furniture surface this way: a block's side where the ray meets it within its height, or its top
      // when looking down onto it. Blocks can sit on one another (a table on a rug), so every block is asked.
      let nearest = Infinity;
      let nearestColour: Rgb | null = null;
      let nearestShade = 1;
      for (const hit of hits) {
        if (hit.kind !== "block" || hit.t > reach || hit.t >= nearest) continue;
        const box = boxes[hit.block];
        const h = EYE_HEIGHT_MM + hit.t * tan;
        if (h >= 0 && h <= box.height) {
          nearest = hit.t;
          nearestColour = box.colour;
          nearestShade = hit.shade;
        } else if (tan < 0) {
          const top = (EYE_HEIGHT_MM - box.height) / -tan;
          if (top >= hit.t && top <= hit.exit && top <= reach && top < nearest) {
            nearest = top;
            nearestColour = box.colour;
            nearestShade = 1.06;
          }
        }
      }
      for (const hit of hits) {
        if (hit.kind === "block") continue;
        if (hit.t > reach || hit.t > nearest) break;
        const h = EYE_HEIGHT_MM + hit.t * tan;
        const w = walls[hit.wallIndex];
        const opening = w.openings.find((o) => hit.along >= o.from && hit.along <= o.to && h > o.sill && h < o.head);
        if (opening) {
          // A thin frame round each opening, so doorways and windows read clearly.
          const edge = Math.min(hit.along - opening.from, opening.to - hit.along, h - opening.sill, opening.head - h) < 45;
          if (edge && !(opening.door && h - opening.sill < 45)) {
            put(i, palette.frame, 1);
            drawn = true;
            break;
          }
          if (!opening.door && w.external) {
            put(i, palette.outside, 1);
            drawn = true;
            break;
          }
          continue;
        }
        // A touch darker low down and in the far corners, so the room has some depth.
        put(i, palette.wall, hit.shade * (h < 90 ? 0.9 : 1) * (0.97 + 0.03 * (h / ceiling)) * Math.max(0.9, 1 - hit.t / 60000));
        drawn = true;
        break;
      }
      if (!drawn && nearestColour) {
        put(i, nearestColour, nearestShade);
        drawn = true;
      }
      if (drawn) continue;
      if (reach === Infinity) put(i, palette.outside, 1);
      else if (tan < 0) {
        // Floor, a touch darker further away, with boards when the palette asks for them.
        const fx = at.x + d.x * reach;
        const fy = at.y + d.y * reach;
        const fade = Math.max(0.82, 1 - reach / 40000);
        const board = palette.planks ? (Math.abs(((fx % 180) + 180) % 180) < 6 ? 0.9 : 0.985 + 0.015 * Math.sin(Math.floor(fx / 180) * 12.9898)) - (Math.abs(((fy + Math.floor(fx / 180) * 431) % 1500 + 1500) % 1500) < 8 ? 0.06 : 0) : 1;
        put(i, palette.floor, fade * board);
      } else put(i, palette.ceiling, Math.max(0.9, 1 - reach / 60000));
    }
  }
  return { data, width, height, channels: 3 };
}
