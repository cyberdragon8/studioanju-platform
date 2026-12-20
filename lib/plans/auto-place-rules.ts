import type { Opening, PlanGeometry, PlanRoom, Wall } from "./geometry";
import { boxesOverlap, corners, normaliseRotation, pieceFromTray, type Box, type Piece, type TrayItem } from "./layout";

// Placing a room's chosen products on the plan the way a designer would: a sofa facing the focal wall with the rug
// under its front legs, a bed centred on the longest solid wall with a bedside table each side, a dining table in
// the middle with its chairs around it. Real sizes, sensible clearances, and nothing in front of a door.
//
// Pure, so it runs the same on the server and in tests. Plan space is millimetres, x right and y down. A piece's
// front faces down the page at rotation 0, and rotation turns clockwise as seen on the plan (see layout.ts).

export const WALL_GAP_MM = 20;
export const DOOR_CLEAR_MM = 900;
export const WALKWAY_MIN_MM = 600;
export const SOFA_TO_COFFEE_MM = 450;
export const RUG_UNDER_SOFA_MM = 200;
export const BESIDE_GAP_MM = 50;

export type FurnitureKind =
  | "sofa"
  | "armchair"
  | "coffee"
  | "side"
  | "rug"
  | "media"
  | "bed"
  | "bedside"
  | "dining"
  | "diningChair"
  | "desk"
  | "deskChair"
  | "storage"
  | "dresser"
  | "ottoman"
  | "lamp"
  | "stool"
  | "plant"
  | "table"
  | "chair"
  | "other"
  | "skip";

// Things that are not free standing furniture on the floor: lights, soft furnishings, wall items, finishes and fittings.
const skipPattern =
  /pendant|chandelier|downlight|wall light|sconce|light fitting|ceiling|cushion|\bthrows?\b|artwork|\bart\b|\bprints?\b|mirror|curtain|\bblinds?\b|sheers?\b|tapware|\btaps?\b|mixer|\bpaint\b|\btiles?\b|flooring|carpet|benchtop|bench top|splashback|towel|quilt|duvet|\bsheets?\b|pillow|bedding|\bvases?\b|decor|basin|toilet|vanity|shower|bathtub|\bbath\b|hardware|handle|\bknobs?\b|wallpaper|joinery|cabinetry|appliance|\boven\b|cooktop|rangehood|fridge|dishwasher|\bbulbs?\b|\bhooks?\b|\bfan\b/;

function kindOf(text: string): FurnitureKind {
  const h = text.toLowerCase();
  if (/table lamp|desk lamp|bedside lamp/.test(h)) return "skip";
  if (/floor lamp|standing lamp|arc lamp|\blamp\b/.test(h)) return "lamp";
  if (/\brugs?\b/.test(h)) return "rug";
  if (skipPattern.test(h)) return "skip";
  if (/bedside|nightstand|night stand|bed side/.test(h)) return "bedside";
  if (/coffee table|cocktail table/.test(h)) return "coffee";
  if (/side table|end table|lamp table|occasional table/.test(h)) return "side";
  if (/dining chair|dining seat/.test(h)) return "diningChair";
  if (/desk chair|office chair|task chair|study chair/.test(h)) return "deskChair";
  if (/stool/.test(h)) return "stool";
  if (/armchair|arm chair|accent chair|occasional chair|lounge chair|reading chair|tub chair|swivel chair/.test(h)) return "armchair";
  if (/sofa|couch|settee|modular|chaise|\blounge\b|sectional/.test(h)) return "sofa";
  if (/tv unit|entertainment unit|media unit|media console|tv cabinet|tv console|lowline|low line/.test(h)) return "media";
  if (/bedhead|headboard|bed frame|bed base|\bbed\b|ensemble/.test(h)) return "bed";
  if (/dining table|\bdining\b/.test(h)) return "dining";
  if (/\bdesk\b|workstation|writing table/.test(h)) return "desk";
  if (/dresser|tallboy|chest of drawers|drawers|lowboy|wardrobe|armoire/.test(h)) return "dresser";
  if (/sideboard|buffet|credenza|console|bookcase|bookshelf|shelf|shelving|cabinet|hutch|display/.test(h)) return "storage";
  if (/bench|ottoman|pouf|footstool|blanket box/.test(h)) return "ottoman";
  if (/plant|planter|\bpots?\b|\btree\b/.test(h)) return "plant";
  if (/table/.test(h)) return "table";
  if (/chair|seat/.test(h)) return "chair";
  return "other";
}

/** What kind of piece an item is, read from its item name first (the most reliable) and then its product words. */
export function furnitureKind(name: string, hint = ""): FurnitureKind {
  const first = kindOf(name);
  return first !== "other" ? first : kindOf(hint);
}

export type RoomFunction = "living" | "bedroom" | "dining" | "study" | "kitchen" | "open" | "other";

/** What a room is for, from its name, or from what is chosen for it when the name does not say. */
export function roomFunction(name: string, kinds: FurnitureKind[] = []): RoomFunction {
  const n = name.toLowerCase();
  if (/\bbed|master|guest|nursery|\bkids\b/.test(n)) return "bedroom";
  if (/dining|meals/.test(n) && /living|lounge|family|kitchen/.test(n)) return "open";
  if (/living|lounge|family|rumpus|media|theatre|sitting|retreat/.test(n)) return "living";
  if (/dining|meals/.test(n)) return "dining";
  if (/study|office|library|\bden\b/.test(n)) return "study";
  if (/kitchen/.test(n)) return "kitchen";
  if (kinds.includes("bed")) return "bedroom";
  if (kinds.includes("sofa") || kinds.includes("media")) return kinds.includes("dining") ? "open" : "living";
  if (kinds.includes("dining")) return "dining";
  if (kinds.includes("desk")) return "study";
  return "other";
}

export type AutoItem = { key: string; name: string; hint: string; widthMm: number; depthMm: number; heightMm: number };
export type AutoRoom = Pick<PlanRoom, "id" | "name" | "x" | "y" | "width" | "depth" | "outline">;
export type AutoSpot = { key: string; kind: FurnitureKind; x: number; y: number; rotation: number; rule: string; fits: boolean };
export type AutoResult = { spots: AutoSpot[]; skipped: { key: string; name: string }[]; fn: RoomFunction };

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Gap = { from: number; to: number; type: "door" | "window" };
export type Side = { id: "top" | "bottom" | "left" | "right"; axis: "x" | "y"; face: number; from: number; to: number; normal: [number, number]; gaps: Gap[]; virtual: boolean };

// ----- Reading the room -----

const along = (axis: "x" | "y", p: { x: number; y: number }) => (axis === "x" ? p.x : p.y);

/** The four sides of a room, each at the inside face of its wall, with the doors and windows along it. */
export function roomSides(room: AutoRoom, walls: Wall[], openings: Opening[]): { sides: Side[]; inner: Rect } {
  const x0 = room.x;
  const y0 = room.y;
  const x1 = room.x + room.width;
  const y1 = room.y + room.depth;
  const raw: { id: Side["id"]; axis: "x" | "y"; line: number; from: number; to: number; normal: [number, number] }[] = [
    { id: "top", axis: "x", line: y0, from: x0, to: x1, normal: [0, 1] },
    { id: "bottom", axis: "x", line: y1, from: x0, to: x1, normal: [0, -1] },
    { id: "left", axis: "y", line: x0, from: y0, to: y1, normal: [1, 0] },
    { id: "right", axis: "y", line: x1, from: y0, to: y1, normal: [-1, 0] },
  ];
  const found = raw.map((s) => {
    const mine = walls.filter((w) => {
      const straight = s.axis === "x" ? Math.abs(w.y1 - w.y2) <= 30 : Math.abs(w.x1 - w.x2) <= 30;
      if (!straight) return false;
      const at = s.axis === "x" ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2;
      const a = s.axis === "x" ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2);
      const b = s.axis === "x" ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2);
      return Math.abs(at - s.line) <= 200 && Math.min(b, s.to) - Math.max(a, s.from) > 100;
    });
    const inset = mine.length ? Math.max(...mine.map((w) => w.thickness)) / 2 : 0;
    const gaps: Gap[] = [];
    for (const w of mine) {
      const length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
      const start = { x: w.x1, y: w.y1 };
      const dir = { x: (w.x2 - w.x1) / length, y: (w.y2 - w.y1) / length };
      for (const o of openings.filter((o) => o.wallId === w.id)) {
        const a = along(s.axis, { x: start.x + dir.x * o.offset, y: start.y + dir.y * o.offset });
        const b = along(s.axis, { x: start.x + dir.x * (o.offset + o.width), y: start.y + dir.y * (o.offset + o.width) });
        gaps.push({ from: Math.min(a, b), to: Math.max(a, b), type: o.type });
      }
    }
    // A wall can run past the room, so only the doors and windows along this room's side count.
    const along_ = gaps.filter((g) => g.to > s.from && g.from < s.to).sort((a, b) => a.from - b.from);
    return { ...s, inset, gaps: along_, virtual: mine.length === 0 };
  });
  const by = Object.fromEntries(found.map((s) => [s.id, s])) as Record<Side["id"], (typeof found)[number]>;
  const inner: Rect = { x0: x0 + by.left.inset, x1: x1 - by.right.inset, y0: y0 + by.top.inset, y1: y1 - by.bottom.inset };
  const sides: Side[] = found.map((s) => ({
    id: s.id,
    axis: s.axis,
    face: s.line + (s.axis === "x" ? s.normal[1] : s.normal[0]) * s.inset,
    from: s.axis === "x" ? inner.x0 : inner.y0,
    to: s.axis === "x" ? inner.x1 : inner.y1,
    normal: s.normal,
    gaps: s.gaps,
    virtual: s.virtual,
  }));
  return { sides, inner };
}

/** The stretches of a side with no door or window, longest first. */
export function solidRuns(side: Side): { from: number; to: number }[] {
  if (side.virtual) return [];
  const runs: { from: number; to: number }[] = [];
  let cursor = side.from;
  for (const g of side.gaps) {
    if (g.to <= side.from || g.from >= side.to) continue;
    const margin = g.type === "door" ? 100 : 50;
    if (g.from - margin > cursor) runs.push({ from: cursor, to: Math.min(side.to, g.from - margin) });
    cursor = Math.max(cursor, g.to + margin);
  }
  if (side.to > cursor) runs.push({ from: cursor, to: side.to });
  return runs.filter((r) => r.to - r.from >= 300).sort((a, b) => b.to - b.from - (a.to - a.from));
}

const longestRun = (side: Side) => solidRuns(side)[0] ?? null;
const runLength = (side: Side) => {
  const r = longestRun(side);
  return r ? r.to - r.from : 0;
};
const sideLength = (side: Side) => side.to - side.from;
const hasDoor = (side: Side) => side.gaps.some((g) => g.type === "door");
const windows = (side: Side) => side.gaps.filter((g) => g.type === "window").length;

// The rotation that makes a piece's front face the given square direction.
export function facing(dir: [number, number]): number {
  if (dir[1] > 0.5) return 0;
  if (dir[0] < -0.5) return 90;
  if (dir[1] < -0.5) return 180;
  return 270;
}

const flip = (d: [number, number]): [number, number] => [-d[0] || 0, -d[1] || 0];

// The point on the plan at a place along a side and a distance into the room from its face.
function at(side: Side, t: number, dist: number) {
  return side.axis === "x" ? { x: t, y: side.face + side.normal[1] * dist } : { x: side.face + side.normal[0] * dist, y: t };
}

// The keep clear area in front of each door, inside the room.
function doorZones(sides: Side[]): Box[] {
  const zones: Box[] = [];
  for (const s of sides) {
    for (const g of s.gaps.filter((g) => g.type === "door")) {
      const mid = (g.from + g.to) / 2;
      const centre = at(s, mid, DOOR_CLEAR_MM / 2);
      const wide = g.to - g.from + 200;
      zones.push({ x: centre.x, y: centre.y, widthMm: wide, depthMm: DOOR_CLEAR_MM, rotation: facing(s.normal) });
    }
  }
  return zones;
}

// ----- Keeping track of what is placed -----

type Zone = { sides: Side[]; inner: Rect };
type State = { room: AutoRoom; inner: Rect; sides: Side[]; placed: (Box & { key: string })[]; clear: Box[]; spots: AutoSpot[] };

const inside = (box: Box, r: Rect, tolerance = 5) => corners(box).every(([x, y]) => x >= r.x0 - tolerance && x <= r.x1 + tolerance && y >= r.y0 - tolerance && y <= r.y1 + tolerance);

function inOutline(box: Box, outline?: [number, number][]) {
  if (!outline) return true;
  const test = (x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, yi] = outline[i];
      const [xj, yj] = outline[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) hit = !hit;
    }
    return hit;
  };
  // Corners are pulled in a little, so a piece touching the outline still counts as inside.
  return corners({ ...box, widthMm: Math.max(1, box.widthMm - 40), depthMm: Math.max(1, box.depthMm - 40) }).every(([x, y]) => test(x, y)) && test(box.x, box.y);
}

function isFree(state: State, box: Box, flat = false) {
  if (!inside(box, state.inner) || !inOutline(box, state.room.outline)) return false;
  if (flat) return true;
  if (state.clear.some((c) => boxesOverlap(box, c))) return false;
  return !state.placed.some((p) => boxesOverlap(box, p));
}

function put(state: State, item: AutoItem, kind: FurnitureKind, box: Box, rule: string, fits: boolean, flat = false) {
  const spot: AutoSpot = { key: item.key, kind, x: Math.round(box.x), y: Math.round(box.y), rotation: normaliseRotation(box.rotation), rule, fits };
  state.spots.push(spot);
  if (!flat) state.placed.push({ ...box, x: spot.x, y: spot.y, key: item.key });
}

const boxFor = (item: AutoItem, p: { x: number; y: number }, rotation: number): Box => ({ x: p.x, y: p.y, widthMm: item.widthMm, depthMm: item.depthMm, rotation });
// How far a piece reaches along a side, and into the room, at a given rotation.
const reach = (item: AutoItem, side: Side, rotation: number) => {
  const square = normaliseRotation(rotation) % 180 === 0;
  const xExtent = square ? item.widthMm : item.depthMm;
  const yExtent = square ? item.depthMm : item.widthMm;
  return side.axis === "x" ? { along: xExtent, into: yExtent } : { along: yExtent, into: xExtent };
};

// Backs a piece onto a wall, facing into the room, as near the middle of its longest solid stretch as it will go.
function againstWall(state: State, item: AutoItem, kind: FurnitureKind, sides: Side[], rule: string): boolean {
  const ordered = sides.filter((s) => !s.virtual).sort((a, b) => runLength(b) - runLength(a));
  for (const side of ordered) {
    const rotation = facing(side.normal);
    const { along: w, into: d } = reach(item, side, rotation);
    for (const run of solidRuns(side)) {
      if (run.to - run.from < w) continue;
      const mid = (run.from + run.to) / 2;
      const span = (run.to - run.from - w) / 2;
      for (let step = 0; step <= span + 1; step += 100) {
        for (const t of step === 0 ? [mid] : [mid - step, mid + step]) {
          const box = boxFor(item, at(side, t, WALL_GAP_MM + d / 2), rotation);
          if (isFree(state, box)) {
            put(state, item, kind, box, rule, true);
            return true;
          }
        }
      }
    }
  }
  return false;
}

// Puts a piece in a free corner, a little off both walls.
function inCorner(state: State, item: AutoItem, kind: FurnitureKind, rule: string): boolean {
  const { x0, y0, x1, y1 } = state.inner;
  const hw = item.widthMm / 2 + 100;
  const hd = item.depthMm / 2 + 100;
  const spots = [
    { x: x0 + hw, y: y0 + hd },
    { x: x1 - hw, y: y0 + hd },
    { x: x1 - hw, y: y1 - hd },
    { x: x0 + hw, y: y1 - hd },
  ];
  for (const p of spots) {
    const box = boxFor(item, p, 0);
    if (isFree(state, box)) {
      put(state, item, kind, box, rule, true);
      return true;
    }
  }
  return false;
}

// Finds open floor for a piece, nearest the middle of the area first.
function openFloor(state: State, item: AutoItem, kind: FurnitureKind, area: Rect, rule: string, flat = false): boolean {
  const cx = (area.x0 + area.x1) / 2;
  const cy = (area.y0 + area.y1) / 2;
  const points: { x: number; y: number; d: number }[] = [];
  for (let x = area.x0; x <= area.x1; x += 150) for (let y = area.y0; y <= area.y1; y += 150) points.push({ x, y, d: Math.hypot(x - cx, y - cy) });
  points.sort((a, b) => a.d - b.d);
  for (const p of points) {
    for (const rotation of [0, 90]) {
      const box = boxFor(item, p, rotation);
      if (isFree(state, box, flat)) {
        put(state, item, kind, box, rule, true, flat);
        return true;
      }
    }
  }
  return false;
}

function anywhere(state: State, item: AutoItem, kind: FurnitureKind, zone: Zone) {
  const big = item.widthMm * item.depthMm >= 0.3e6 && kind !== "rug";
  if (kind === "plant" || kind === "lamp") {
    if (inCorner(state, item, kind, "Set in a free corner.")) return;
  }
  if (big || kind === "storage" || kind === "dresser" || kind === "media") {
    if (againstWall(state, item, kind, zone.sides, "Backed onto the longest free stretch of wall.")) return;
  }
  if (openFloor(state, item, kind, zone.inner, "Set on open floor, clear of doors.", kind === "rug")) return;
  if (againstWall(state, item, kind, state.sides, "Backed onto a free stretch of wall.")) return;
  const cx = (zone.inner.x0 + zone.inner.x1) / 2;
  const cy = (zone.inner.y0 + zone.inner.y1) / 2;
  put(state, item, kind, boxFor(item, { x: cx, y: cy }, 0), "There was no clear spot, so it is in the middle. Move it where it suits.", false, kind === "rug");
}

// ----- Room by room -----

type Sorted = Map<FurnitureKind, AutoItem[]>;
const take = (sorted: Sorted, ...kinds: FurnitureKind[]) => {
  const out: AutoItem[] = [];
  for (const k of kinds) {
    out.push(...(sorted.get(k) ?? []));
    sorted.delete(k);
  }
  return out;
};

const axisDir = (side: Side): [number, number] => (side.axis === "x" ? [1, 0] : [0, 1]);

function living(state: State, zone: Zone, sorted: Sorted) {
  const media = take(sorted, "media");
  const sofas = take(sorted, "sofa");
  const coffees = take(sorted, "coffee");
  const rugs = take(sorted, "rug");
  const sides_ = take(sorted, "side");
  const chairs = take(sorted, "armchair", ...(sorted.has("dining") ? [] : (["chair"] as FurnitureKind[])));
  const lamps = take(sorted, "lamp");
  const leftovers: [AutoItem, FurnitureKind][] = [];

  const real = zone.sides.filter((s) => !s.virtual && sideLength(s) >= 1500);
  // The focal wall: a long solid stretch, ideally with no door, and few windows behind a screen.
  const focal = [...(real.length ? real : zone.sides)].sort((a, b) => runLength(b) - (hasDoor(b) ? 2500 : 0) - windows(b) * 600 - (runLength(a) - (hasDoor(a) ? 2500 : 0) - windows(a) * 600))[0];
  const opposite = zone.sides.find((s) => s.normal[0] === -focal.normal[0] && s.normal[1] === -focal.normal[1])!;
  const depth = Math.abs(opposite.face - focal.face);
  const run = longestRun(focal) ?? { from: focal.from, to: focal.to };
  const sofa = sofas[0];
  let t = (run.from + run.to) / 2;
  if (sofa) {
    const half = sofa.widthMm / 2 + 50;
    t = focal.to - focal.from > half * 2 ? Math.max(focal.from + half, Math.min(focal.to - half, t)) : (focal.from + focal.to) / 2;
  }
  const towards = flip(focal.normal);
  const sofaTurn = facing(towards);

  let mediaFront = 0;
  for (const [i, m] of media.entries()) {
    if (i === 0) {
      const box = boxFor(m, at(focal, t, WALL_GAP_MM + m.depthMm / 2), facing(focal.normal));
      put(state, m, "media", box, "Centred on the focal wall, facing the seating.", isFree(state, box));
      mediaFront = WALL_GAP_MM + m.depthMm;
    } else leftovers.push([m, "media"]);
  }

  let sofaFront = Math.min(depth - 50, mediaFront + 3200);
  let sofaCentre = 0;
  if (sofa) {
    const doorBehind = opposite.gaps.some((g) => g.type === "door" && g.to > t - sofa.widthMm / 2 && g.from < t + sofa.widthMm / 2);
    const back = depth - (doorBehind ? DOOR_CLEAR_MM : 50);
    sofaFront = Math.min(back - sofa.depthMm, mediaFront + 3200);
    sofaCentre = sofaFront + sofa.depthMm / 2;
    const box = boxFor(sofa, at(focal, t, sofaCentre), sofaTurn);
    const roomy = sofaFront - mediaFront >= 1500;
    put(state, sofa, "sofa", box, media.length ? "Faces the TV unit on the focal wall." : "Faces the focal wall.", roomy && isFree(state, box));
    for (const extra of sofas.slice(1)) leftovers.push([extra, "sofa"]);
  }

  // The coffee table sits 450 mm in front of the sofa.
  const coffee = coffees[0];
  let coffeeCentre = sofa ? sofaFront - SOFA_TO_COFFEE_MM - (coffee?.depthMm ?? 0) / 2 : depth / 2;
  if (coffee) {
    if (!sofa) coffeeCentre = mediaFront + (depth - mediaFront) / 2;
    const box = boxFor(coffee, at(focal, t, coffeeCentre), sofaTurn);
    const path = coffeeCentre - coffee.depthMm / 2 - mediaFront;
    put(state, coffee, "coffee", box, sofa ? "450 mm in front of the sofa." : "In the middle of the seating area.", path >= WALKWAY_MIN_MM && isFree(state, box));
    for (const extra of coffees.slice(1)) leftovers.push([extra, "coffee"]);
  }

  // The rug runs the same way as the sofa, with the sofa's front legs on it.
  for (const [i, rug] of rugs.entries()) {
    if (i > 0 || !sofa) {
      leftovers.push([rug, "rug"]);
      continue;
    }
    const turned = rug.depthMm > rug.widthMm;
    const extent = turned ? rug.widthMm : rug.depthMm;
    const centre = sofaFront + RUG_UNDER_SOFA_MM - extent / 2;
    const box = boxFor(rug, at(focal, t, centre), sofaTurn + (turned ? 90 : 0));
    put(state, rug, "rug", box, "Under the front legs of the sofa, centred on the coffee table.", isFree(state, box, true), true);
  }

  // Side tables at each end of the sofa.
  for (const [i, s] of sides_.entries()) {
    if (!sofa || i > 1) {
      leftovers.push([s, "side"]);
      continue;
    }
    const sign = i === 0 ? -1 : 1;
    const box = boxFor(s, at(focal, t + sign * (sofa.widthMm / 2 + BESIDE_GAP_MM + s.widthMm / 2), sofaCentre), sofaTurn);
    if (isFree(state, box)) put(state, s, "side", box, "Beside the end of the sofa.", true);
    else leftovers.push([s, "side"]);
  }

  // Armchairs either side of the coffee table, turned to face it.
  const halfTable = coffee ? coffee.widthMm / 2 : sofa ? sofa.widthMm / 2 : 600;
  const dir = axisDir(focal);
  for (const [i, c] of chairs.entries()) {
    if (i > 1) {
      leftovers.push([c, "armchair"]);
      continue;
    }
    const sign = i === 0 ? -1 : 1;
    const face: [number, number] = [-sign * dir[0] || 0, -sign * dir[1] || 0];
    const box = boxFor(c, at(focal, t + sign * (halfTable + 450 + c.depthMm / 2), coffeeCentre), facing(face));
    if (isFree(state, box)) put(state, c, "armchair", box, "Beside the coffee table, turned to face it.", true);
    else leftovers.push([c, "armchair"]);
  }

  // Floor lamps tuck in beside the sofa, behind any side table.
  for (const [i, l] of lamps.entries()) {
    if (!sofa || i > 1) {
      leftovers.push([l, "lamp"]);
      continue;
    }
    const sign = i === 0 ? 1 : -1;
    const sideWidth = sides_[i === 0 ? 1 : 0]?.widthMm ?? 0;
    const box = boxFor(l, at(focal, t + sign * (sofa.widthMm / 2 + BESIDE_GAP_MM + (sideWidth ? sideWidth + BESIDE_GAP_MM : 0) + l.widthMm / 2), sofaFront + sofa.depthMm - l.depthMm / 2), 0);
    if (isFree(state, box)) put(state, l, "lamp", box, "Beside the sofa, for reading light.", true);
    else leftovers.push([l, "lamp"]);
  }

  const keep = zone.sides.filter((s) => s !== focal || !media.length).filter((s) => s !== opposite || !sofa);
  for (const s of take(sorted, "storage")) if (!againstWall(state, s, "storage", keep, "Against a free wall, away from the focal wall.")) leftovers.push([s, "storage"]);
  return leftovers;
}

function bedroom(state: State, zone: Zone, sorted: Sorted) {
  const beds = take(sorted, "bed");
  const tables = take(sorted, "bedside");
  const rugs = take(sorted, "rug");
  const benches = take(sorted, "ottoman");
  const leftovers: [AutoItem, FurnitureKind][] = [];
  const bed = beds[0];
  for (const extra of beds.slice(1)) leftovers.push([extra, "bed"]);
  if (!bed) {
    for (const t of tables) leftovers.push([t, "bedside"]);
    for (const r of rugs) leftovers.push([r, "rug"]);
    for (const b of benches) leftovers.push([b, "ottoman"]);
    return leftovers;
  }
  // The bed's head goes on the longest solid wall, centred on it.
  const candidates = zone.sides.filter((s) => !s.virtual);
  const half = bed.widthMm / 2;
  const centreOn = (side: Side) => {
    const run = longestRun(side) ?? { from: side.from, to: side.to };
    return Math.max(side.from + half, Math.min(side.to - half, (run.from + run.to) / 2));
  };
  // How many of the bed and its bedside tables would stand in front of a door, with the head on this side.
  const blocking = (side: Side) => {
    const t = centreOn(side);
    const turn = facing(side.normal);
    const boxes = [boxFor(bed, at(side, t, WALL_GAP_MM + bed.depthMm / 2), turn), ...tables.slice(0, 2).map((n, i) => boxFor(n, at(side, t + (i === 0 ? -1 : 1) * (half + BESIDE_GAP_MM + n.widthMm / 2), WALL_GAP_MM + n.depthMm / 2), turn))];
    return boxes.filter((b) => state.clear.some((c) => boxesOverlap(b, c))).length;
  };
  const head = [...(candidates.length ? candidates : zone.sides)].sort((a, b) => blocking(a) - blocking(b) || runLength(b) - runLength(a) || sideLength(b) - sideLength(a))[0];
  const opposite = zone.sides.find((s) => s.normal[0] === -head.normal[0] && s.normal[1] === -head.normal[1])!;
  const t = centreOn(head);
  const turn = facing(head.normal);
  const across = Math.abs(opposite.face - head.face);
  const bedBox = boxFor(bed, at(head, t, WALL_GAP_MM + bed.depthMm / 2), turn);
  put(state, bed, "bed", bedBox, "Centred on the longest solid wall.", across - bed.depthMm - WALL_GAP_MM >= WALKWAY_MIN_MM && isFree(state, bedBox));

  for (const [i, n] of tables.entries()) {
    if (i > 1) {
      leftovers.push([n, "bedside"]);
      continue;
    }
    const sign = i === 0 ? -1 : 1;
    const box = boxFor(n, at(head, t + sign * (half + BESIDE_GAP_MM + n.widthMm / 2), WALL_GAP_MM + n.depthMm / 2), turn);
    put(state, n, "bedside", box, i === 0 ? "On one side of the bed, against the bedhead wall." : "On the other side of the bed, to match.", isFree(state, box));
  }

  // The rug runs across the bed, from just in front of the bedside tables to past the foot.
  for (const [i, rug] of rugs.entries()) {
    if (i > 0) {
      leftovers.push([rug, "rug"]);
      continue;
    }
    const turned = rug.depthMm > rug.widthMm;
    const extent = turned ? rug.widthMm : rug.depthMm;
    const start = WALL_GAP_MM + (tables[0]?.depthMm ?? 450) + 100;
    const foot = WALL_GAP_MM + bed.depthMm;
    let centre = start + extent / 2;
    if (start + extent < foot + 300) centre = Math.max(WALL_GAP_MM + 300 + extent / 2, foot + 450 - extent / 2);
    const box = boxFor(rug, at(head, t, centre), turn + (turned ? 90 : 0));
    put(state, rug, "rug", box, "Under the lower part of the bed, running across it.", isFree(state, box, true), true);
  }

  for (const [i, b] of benches.entries()) {
    const box = boxFor(b, at(head, t, WALL_GAP_MM + bed.depthMm + BESIDE_GAP_MM + b.depthMm / 2), turn);
    if (i === 0 && isFree(state, box)) put(state, b, "ottoman", box, "At the foot of the bed.", true);
    else leftovers.push([b, "ottoman"]);
  }

  // A dresser or tallboy goes opposite the bed when there is room to walk between, else on another wall.
  const order = [opposite, ...zone.sides.filter((s) => s !== opposite && s !== head), head];
  for (const d of take(sorted, "dresser", "storage")) if (!againstWall(state, d, "dresser", order, "Against a free wall, with room to open the drawers.")) leftovers.push([d, "dresser"]);
  return leftovers;
}

function dining(state: State, zone: Zone, sorted: Sorted) {
  const tables = take(sorted, "dining", "table");
  const chairs = take(sorted, "diningChair", "chair");
  const leftovers: [AutoItem, FurnitureKind][] = [];
  const table = tables[0];
  for (const extra of tables.slice(1)) leftovers.push([extra, "table"]);
  if (!table) {
    for (const c of chairs) leftovers.push([c, "chair"]);
    return leftovers;
  }
  const { inner } = zone;
  const cx = (inner.x0 + inner.x1) / 2;
  const cy = (inner.y0 + inner.y1) / 2;
  const wide = inner.x1 - inner.x0 >= inner.y1 - inner.y0;
  const longer = Math.max(table.widthMm, table.depthMm);
  const shorter = Math.min(table.widthMm, table.depthMm);
  // The table's long side runs the same way as the room's long side.
  const rotation = wide === table.widthMm >= table.depthMm ? 0 : 90;
  const tableBox = boxFor(table, { x: cx, y: cy }, rotation);
  put(state, table, "dining", tableBox, "Centred in the dining area, running the long way.", isFree(state, tableBox));

  // Chairs along the long sides, with one at each end when there are six or more.
  const n = chairs.length;
  let ends = n >= 6 && n % 2 === 0 && longer >= 1800 ? 2 : n >= 3 && n % 2 === 1 ? 1 : 0;
  const capacity = Math.max(1, Math.floor(longer / 550));
  let sideA = Math.ceil((n - ends) / 2);
  let sideB = n - ends - sideA;
  while (sideA > capacity && ends < 2) {
    ends++;
    sideA = Math.ceil((n - ends) / 2);
    sideB = n - ends - sideA;
  }
  const longAxis: [number, number] = wide ? [1, 0] : [0, 1];
  const crossAxis: [number, number] = wide ? [0, 1] : [1, 0];
  const seats: { p: { x: number; y: number }; face: [number, number] }[] = [];
  for (const [count, sign] of [
    [Math.min(sideA, capacity), -1],
    [Math.min(sideB, capacity), 1],
  ] as const) {
    const spacing = longer / Math.max(1, count);
    for (let i = 0; i < count; i++) {
      const off = -longer / 2 + spacing * (i + 0.5);
      seats.push({ p: { x: cx + longAxis[0] * off, y: cy + longAxis[1] * off }, face: [-sign * crossAxis[0] || 0, -sign * crossAxis[1] || 0] });
      const last = seats[seats.length - 1];
      last.p = { x: last.p.x + crossAxis[0] * sign * shorter * 0.5, y: last.p.y + crossAxis[1] * sign * shorter * 0.5 };
    }
  }
  for (let i = 0; i < ends; i++) {
    const sign = i === 0 ? -1 : 1;
    seats.push({ p: { x: cx + longAxis[0] * sign * (longer / 2), y: cy + longAxis[1] * sign * (longer / 2) }, face: [-sign * longAxis[0] || 0, -sign * longAxis[1] || 0] });
  }
  for (const [i, chair] of chairs.entries()) {
    const seat = seats[i];
    if (!seat) {
      leftovers.push([chair, "diningChair"]);
      continue;
    }
    // Pushed in so the front of the seat meets the table edge, facing the table.
    const out: [number, number] = [-seat.face[0], -seat.face[1]];
    const centre = { x: seat.p.x + out[0] * (chair.depthMm / 2), y: seat.p.y + out[1] * (chair.depthMm / 2) };
    const box = boxFor(chair, centre, facing(seat.face));
    // There should be room behind each chair to pull it out and walk past.
    const backEdge = { x: centre.x + out[0] * (chair.depthMm / 2), y: centre.y + out[1] * (chair.depthMm / 2) };
    const room = out[0] > 0 ? state.inner.x1 - backEdge.x : out[0] < 0 ? backEdge.x - state.inner.x0 : out[1] > 0 ? state.inner.y1 - backEdge.y : backEdge.y - state.inner.y0;
    put(state, chair, "diningChair", box, room >= WALKWAY_MIN_MM ? "At the table, facing it, with room behind to pull it out." : "At the table, but there is less than 600 mm behind it.", room >= WALKWAY_MIN_MM && isFree(state, box));
  }
  for (const s of take(sorted, "storage")) if (!againstWall(state, s, "storage", zone.sides, "Against the longest free wall, as a buffet.")) leftovers.push([s, "storage"]);
  return leftovers;
}

function study(state: State, zone: Zone, sorted: Sorted) {
  const desks = take(sorted, "desk");
  const chairs = take(sorted, "deskChair", ...(sorted.has("dining") ? [] : (["chair"] as FurnitureKind[])));
  const leftovers: [AutoItem, FurnitureKind][] = [];
  const desk = desks[0];
  for (const extra of desks.slice(1)) leftovers.push([extra, "desk"]);
  if (!desk) {
    for (const c of chairs) leftovers.push([c, "chair"]);
    return leftovers;
  }
  // A desk faces a window when it can, for daylight, otherwise the longest solid wall.
  const real = zone.sides.filter((s) => !s.virtual && sideLength(s) >= desk.widthMm);
  const withWindow = real.filter((s) => windows(s) > 0 && !hasDoor(s));
  const wall = (withWindow.length ? withWindow : real.length ? real : zone.sides).sort((a, b) => runLength(b) - runLength(a))[0];
  const win = wall.gaps.find((g) => g.type === "window");
  const t = Math.max(wall.from + desk.widthMm / 2, Math.min(wall.to - desk.widthMm / 2, win ? (win.from + win.to) / 2 : ((longestRun(wall) ?? wall).from + (longestRun(wall) ?? wall).to) / 2));
  const deskBox = boxFor(desk, at(wall, t, WALL_GAP_MM + desk.depthMm / 2), facing(wall.normal));
  put(state, desk, "desk", deskBox, win ? "Against the window wall, for daylight." : "Against the longest solid wall.", isFree(state, deskBox));
  for (const [i, c] of chairs.entries()) {
    if (i > 0) {
      leftovers.push([c, "chair"]);
      continue;
    }
    const box = boxFor(c, at(wall, t, WALL_GAP_MM + desk.depthMm + c.depthMm / 2), facing(flip(wall.normal)));
    put(state, c, "deskChair", box, "At the desk, facing it.", isFree(state, box));
  }
  for (const s of take(sorted, "storage")) if (!againstWall(state, s, "storage", zone.sides.filter((x) => x !== wall), "Against a free wall.")) leftovers.push([s, "storage"]);
  return leftovers;
}

function kitchen(state: State, zone: Zone, sorted: Sorted) {
  const stools = take(sorted, "stool");
  const leftovers: [AutoItem, FurnitureKind][] = [];
  if (!stools.length) return leftovers;
  // With no island drawn, stools line up along the longest bench wall, facing it, ready to move to an island.
  const wall = zone.sides.filter((s) => !s.virtual).sort((a, b) => runLength(b) - runLength(a))[0] ?? zone.sides[0];
  const run = longestRun(wall) ?? { from: wall.from, to: wall.to };
  const spacing = Math.max(...stools.map((s) => s.widthMm)) + 200;
  const start = (run.from + run.to) / 2 - (spacing * (stools.length - 1)) / 2;
  for (const [i, s] of stools.entries()) {
    const box = boxFor(s, at(wall, start + i * spacing, 600 + 300 + s.depthMm / 2), facing(flip(wall.normal)));
    if (isFree(state, box)) put(state, s, "stool", box, "In a row facing the bench. Move them to the island if there is one.", true);
    else leftovers.push([s, "stool"]);
  }
  return leftovers;
}

// Splits an open plan room into a living end and a dining end along its long side, with the shared edge left open.
function splitZones(state: State): { living: Zone; dining: Zone } {
  const { inner, sides } = state;
  const wide = inner.x1 - inner.x0 >= inner.y1 - inner.y0;
  const cut = wide ? inner.x0 + (inner.x1 - inner.x0) * 0.55 : inner.y0 + (inner.y1 - inner.y0) * 0.55;
  const clip = (s: Side, lo: number, hi: number): Side => ({ ...s, from: Math.max(s.from, lo), to: Math.min(s.to, hi), gaps: s.gaps.filter((g) => g.to > lo && g.from < hi) });
  const open = (id: Side["id"], face: number, normal: [number, number], from: number, to: number): Side => ({ id, axis: wide ? "y" : "x", face, from, to, normal, gaps: [], virtual: true });
  if (wide) {
    const living: Zone = { inner: { ...inner, x1: cut }, sides: sides.filter((s) => s.id !== "right").map((s) => (s.axis === "x" ? clip(s, inner.x0, cut) : s)).concat(open("right", cut, [-1, 0], inner.y0, inner.y1)) };
    const dining: Zone = { inner: { ...inner, x0: cut }, sides: sides.filter((s) => s.id !== "left").map((s) => (s.axis === "x" ? clip(s, cut, inner.x1) : s)).concat(open("left", cut, [1, 0], inner.y0, inner.y1)) };
    return { living, dining };
  }
  const living: Zone = { inner: { ...inner, y1: cut }, sides: sides.filter((s) => s.id !== "bottom").map((s) => (s.axis === "y" ? clip(s, inner.y0, cut) : s)).concat(open("bottom", cut, [0, -1], inner.x0, inner.x1)) };
  const dining: Zone = { inner: { ...inner, y0: cut }, sides: sides.filter((s) => s.id !== "top").map((s) => (s.axis === "y" ? clip(s, cut, inner.y1) : s)).concat(open("top", cut, [0, 1], inner.x0, inner.x1)) };
  return { living, dining };
}

/**
 * Places one room's pieces. Returns a spot for every piece that stands on the floor, and the ones left off because
 * they are not floor furniture (lights, cushions, art, finishes). A spot with fits false is placed as well as it can
 * be but breaks a clearance, so the designer should look at it.
 */
export function autoPlaceRoom(room: AutoRoom, plan: Pick<PlanGeometry, "walls" | "openings">, items: AutoItem[]): AutoResult {
  const { sides, inner } = roomSides(room, plan.walls, plan.openings);
  const state: State = { room, inner, sides, placed: [], clear: doorZones(sides), spots: [] };
  const sorted: Sorted = new Map();
  const skipped: AutoResult["skipped"] = [];
  for (const item of items) {
    const kind = furnitureKind(item.name, item.hint);
    if (kind === "skip") {
      skipped.push({ key: item.key, name: item.name });
      continue;
    }
    sorted.set(kind, [...(sorted.get(kind) ?? []), item]);
  }
  const kinds = [...sorted.keys()];
  let fn = roomFunction(room.name, kinds);
  const whole: Zone = { sides, inner };
  const leftovers: [AutoItem, FurnitureKind][] = [];
  const hasLiving = kinds.some((k) => k === "sofa" || k === "media");
  const hasDining = kinds.includes("dining");
  if ((fn === "open" || fn === "living" || fn === "kitchen") && hasLiving && hasDining) {
    fn = "open";
    const zones = splitZones(state);
    leftovers.push(...living(state, zones.living, sorted), ...dining(state, zones.dining, sorted));
  } else if (fn === "open") {
    leftovers.push(...(hasDining ? dining(state, whole, sorted) : living(state, whole, sorted)));
  } else if (fn === "living") leftovers.push(...living(state, whole, sorted));
  else if (fn === "bedroom") leftovers.push(...bedroom(state, whole, sorted), ...study(state, whole, sorted));
  else if (fn === "dining") leftovers.push(...dining(state, whole, sorted));
  else if (fn === "study") leftovers.push(...study(state, whole, sorted));
  else if (fn === "kitchen") leftovers.push(...kitchen(state, whole, sorted), ...dining(state, whole, sorted));

  // Everything else, largest first, wherever it fits best.
  const rest: [AutoItem, FurnitureKind][] = [...leftovers, ...[...sorted.entries()].flatMap(([kind, list]) => list.map((item) => [item, kind] as [AutoItem, FurnitureKind]))];
  rest.sort((a, b) => b[0].widthMm * b[0].depthMm - a[0].widthMm * a[0].depthMm);
  for (const [item, kind] of rest) anywhere(state, item, kind, whole);
  return { spots: state.spots, skipped, fn };
}

// ----- A whole plan -----

export type AutoRoomSummary = { planRoomId: string; roomId: string; name: string; placed: number; needsLook: string[]; skipped: string[] };
export type AutoPlanResult = { pieces: Piece[]; rooms: AutoRoomSummary[]; placed: number };

/**
 * Places the chosen products for every linked room on a plan, or one room when roomId is given. Pieces already on
 * the plan for those rooms are replaced. Pieces in other rooms are kept as they are. Pure: the caller saves the result.
 */
export function autoPlacePlan(input: { plan: Pick<PlanGeometry, "rooms" | "walls" | "openings">; tray: TrayItem[]; pieces: Piece[]; roomId?: string | null; makeId: () => string }): AutoPlanResult {
  const { plan, tray, makeId } = input;
  const targets = plan.rooms.filter((r) => r.roomId && (!input.roomId || r.roomId === input.roomId));
  // A project room linked to more than one space is placed in the first.
  const seen = new Set<string>();
  const rooms = targets.filter((r) => (seen.has(r.roomId!) ? false : (seen.add(r.roomId!), true)));
  const replacing = new Set(rooms.map((r) => r.roomId!));
  const trayIds = new Set(tray.filter((t) => replacing.has(t.roomId)).map((t) => t.slotOptionId));
  const kept = input.pieces.filter((p) => !(p.roomId && replacing.has(p.roomId)) && !(p.slotOptionId && trayIds.has(p.slotOptionId)));
  const made: Piece[] = [];
  const summaries: AutoRoomSummary[] = [];
  for (const room of rooms) {
    const mine = tray.filter((t) => t.roomId === room.roomId);
    const copies: { item: TrayItem; auto: AutoItem }[] = mine.flatMap((item) =>
      Array.from({ length: Math.max(1, Math.min(item.quantity, 12)) }, (_, i) => ({
        item,
        auto: { key: `${item.slotOptionId}:${i}`, name: item.name, hint: `${item.name} ${item.productName} ${item.hint ?? ""}`.trim(), widthMm: item.size.widthMm, depthMm: item.size.depthMm, heightMm: item.size.heightMm },
      })),
    );
    const result = autoPlaceRoom(room, plan, copies.map((c) => c.auto));
    const byKey = new Map(copies.map((c) => [c.auto.key, c.item]));
    const needsLook: string[] = [];
    for (const spot of result.spots) {
      const item = byKey.get(spot.key);
      if (!item) continue;
      const piece = pieceFromTray(item, makeId(), { x: spot.x, y: spot.y });
      made.push({ ...piece, roomId: room.roomId, rotation: spot.rotation });
      if (!spot.fits) needsLook.push(item.name);
    }
    summaries.push({ planRoomId: room.id, roomId: room.roomId!, name: room.name, placed: result.spots.length, needsLook: [...new Set(needsLook)], skipped: [...new Set(result.skipped.map((s) => s.name))] });
  }
  return { pieces: [...kept, ...made], rooms: summaries, placed: made.length };
}
