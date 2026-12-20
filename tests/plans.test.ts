import { describe, expect, it } from "vitest";
import { geometryFromExtraction } from "@/lib/plans/from-extraction";
import { planGeometrySchema, rescalePlan, roomAreaM2, tidyPlan, wallLength, wallPieces, type Opening, type PlanGeometry, type Wall } from "@/lib/plans/geometry";

const wall: Wall = { id: "w1", x1: 0, y1: 0, x2: 5000, y2: 0, thickness: 90, external: false };
const door: Opening = { id: "d", wallId: "w1", type: "door", offset: 1000, width: 820, head: 2040, sill: 0 };
const window: Opening = { id: "n", wallId: "w1", type: "window", offset: 3000, width: 1200, head: 2100, sill: 900 };

describe("wallPieces", () => {
  it("is one block for a plain wall", () => {
    expect(wallPieces(wall, [], 2700)).toEqual([{ start: 0, end: 5000, bottom: 0, top: 2700 }]);
  });
  it("leaves a door open to the floor and a window open between sill and head", () => {
    expect(wallPieces(wall, [window, door], 2700)).toEqual([
      { start: 0, end: 1000, bottom: 0, top: 2700 },
      { start: 1000, end: 1820, bottom: 2040, top: 2700 },
      { start: 1820, end: 3000, bottom: 0, top: 2700 },
      { start: 3000, end: 4200, bottom: 0, top: 900 },
      { start: 3000, end: 4200, bottom: 2100, top: 2700 },
      { start: 4200, end: 5000, bottom: 0, top: 2700 },
    ]);
  });
  it("copes with openings that overlap or run past the end of the wall", () => {
    const pieces = wallPieces(wall, [door, { ...door, id: "d2", offset: 1500 }, { ...window, id: "n2", offset: 4500, width: 2000 }], 2700);
    expect(pieces.every((p) => p.start >= 0 && p.end <= 5000 && p.end > p.start && p.top > p.bottom)).toBe(true);
    expect(pieces.filter((p) => p.bottom === 0 && p.top === 2700 && p.start < 2320 && p.end > 1000)).toEqual([]);
  });
});

describe("plan helpers", () => {
  const plan: PlanGeometry = { ceilingHeight: 2700, walls: [wall, { ...wall, id: "tiny", x2: 40 }], openings: [door, { ...door, id: "orphan", wallId: "gone" }, { ...window, id: "late", offset: 4800 }], rooms: [{ id: "r1", name: "Living", roomId: null, x: 0, y: 0, width: 5000, depth: 4000 }] };

  it("measures walls and rooms", () => {
    expect(wallLength({ x1: 0, y1: 0, x2: 3000, y2: 4000 })).toBe(5000);
    expect(roomAreaM2({ width: 5000, depth: 4000 })).toBe(20);
  });
  it("tidies away stray openings and tiny walls, and keeps openings inside their wall", () => {
    const tidy = tidyPlan(plan);
    expect(tidy.walls.map((w) => w.id)).toEqual(["w1"]);
    expect(tidy.openings.map((o) => [o.id, o.offset])).toEqual([["d", 1000], ["late", 3800]]);
  });
  it("rescales positions but keeps doors and windows their real size", () => {
    const scaled = rescalePlan(plan, 2);
    expect(wallLength(scaled.walls[0])).toBe(10_000);
    expect(scaled.openings[0]).toMatchObject({ offset: 2000, width: 820 });
    expect(scaled.rooms[0]).toMatchObject({ width: 10_000, depth: 8000 });
    expect(rescalePlan(plan, 0)).toBe(plan);
  });
});

describe("geometryFromExtraction", () => {
  // Two rooms side by side sharing a wall. Living is printed as 5.0 by 4.0, drawn 500 by 400 units.
  const { plan, scaleKnown } = geometryFromExtraction({
    rooms: [
      { name: "Living", x: 100, y: 100, width: 500, height: 400, lengthM: 5, widthM: 4 },
      { name: "Kitchen", x: 600, y: 100, width: 300, height: 400, lengthM: null, widthM: null },
    ],
    openings: [
      { type: "door", x: 600, y: 300, widthM: 0.82 },
      { type: "window", x: 350, y: 100, widthM: 1.8 },
      { type: "window", x: 5000, y: 5000, widthM: 1 },
    ],
    ceilingHeightM: 2.4,
    overallWidthM: null,
  });

  it("works out the scale from printed room dimensions", () => {
    expect(scaleKnown).toBe(true);
    expect(plan.rooms.map((r) => ({ id: r.id, name: r.name, roomId: r.roomId, x: r.x, y: r.y, width: r.width, depth: r.depth }))).toEqual([
      { id: "r1", name: "Living", roomId: null, x: 0, y: 0, width: 5000, depth: 4000 },
      { id: "r2", name: "Kitchen", roomId: null, x: 5000, y: 0, width: 3000, depth: 4000 },
    ]);
    expect(plan.scale).toEqual({ source: "printed", samples: 1, spread: 0 });
    // The printed room matches its drawing. The other has no printed size, so it is flagged as measured from the drawing.
    expect(plan.rooms[0].read).toMatchObject({ printed: { lengthMm: 5000, widthMm: 4000 }, reasons: [] });
    expect(plan.rooms[1].read?.reasons[0]).toMatch(/No size is printed/);
    expect(plan.ceilingHeight).toBe(2400);
  });
  it("draws the shared edge once as an internal wall and the outside as external walls", () => {
    const internal = plan.walls.filter((w) => !w.external);
    expect(internal).toHaveLength(1);
    expect(internal[0]).toMatchObject({ x1: 5000, y1: 0, x2: 5000, y2: 4000, thickness: 90 });
    const external = plan.walls.filter((w) => w.external);
    expect(external.reduce((sum, w) => sum + wallLength(w), 0)).toBe(2 * (8000 + 4000));
    expect(external.every((w) => w.thickness === 230)).toBe(true);
  });
  it("puts each door and window on the nearest wall and drops ones nowhere near a wall", () => {
    expect(plan.openings).toHaveLength(2);
    const doorOpening = plan.openings.find((o) => o.type === "door")!;
    expect(plan.walls.find((w) => w.id === doorOpening.wallId)!.external).toBe(false);
    expect(doorOpening).toMatchObject({ width: 820, sill: 0, offset: 1590 });
    const windowOpening = plan.openings.find((o) => o.type === "window")!;
    expect(windowOpening).toMatchObject({ width: 1800, sill: 900 });
    expect(plan.walls.find((w) => w.id === windowOpening.wallId)).toMatchObject({ external: true, y1: 0, y2: 0 });
  });
  it("produces geometry that passes validation, and says when the scale is a guess", () => {
    expect(planGeometrySchema.safeParse(plan).success).toBe(true);
    const guess = geometryFromExtraction({ rooms: [{ name: "Room", x: 0, y: 0, width: 1000, height: 600, lengthM: null, widthM: null }], openings: [], ceilingHeightM: null, overallWidthM: null });
    expect(guess.scaleKnown).toBe(false);
    expect(guess.plan.rooms[0].width).toBe(15_000);
    expect(geometryFromExtraction({ rooms: [], openings: [], ceilingHeightM: null, overallWidthM: null }).plan.walls).toEqual([]);
  });
});

describe("rooms that are not rectangles", () => {
  // An L shaped living room wrapped around a square study, plus a room with one wall at 45 degrees.
  //   Living: (0,0) (800,0) (800,600) (400,600) (400,300) (0,300)   printed 8.0 x 6.0
  //   Study:  (0,300) (400,300) (400,600) (0,600)
  const { plan } = geometryFromExtraction({
    rooms: [
      { name: "Living", points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 600 }, { x: 400, y: 600 }, { x: 400, y: 300 }, { x: 0, y: 300 }], lengthM: 8, widthM: 6 },
      { name: "Study", points: [{ x: 0, y: 300 }, { x: 400, y: 300 }, { x: 400, y: 600 }, { x: 0, y: 600 }], lengthM: null, widthM: null },
    ],
    openings: [],
    ceilingHeightM: null,
    overallWidthM: null,
  });
  const living = plan.rooms.find((r) => r.name === "Living")!;
  const study = plan.rooms.find((r) => r.name === "Study")!;

  it("keeps the L shape as an outline and measures its true floor area", () => {
    expect(living.outline).toEqual([[0, 0], [8000, 0], [8000, 6000], [4000, 6000], [4000, 3000], [0, 3000]]);
    expect(living).toMatchObject({ x: 0, y: 0, width: 8000, depth: 6000 });
    // 8 by 6 less the 4 by 3 corner taken by the study.
    expect(roomAreaM2(living)).toBe(36);
    expect(study.outline).toBeUndefined();
    expect(roomAreaM2(study)).toBe(12);
  });
  it("makes the two edges shared with the study internal walls and the rest external", () => {
    const internal = plan.walls.filter((w) => !w.external).map((w) => [w.x1, w.y1, w.x2, w.y2]);
    expect(internal).toHaveLength(2);
    expect(internal).toContainEqual([0, 3000, 4000, 3000]);
    expect(internal).toContainEqual([4000, 3000, 4000, 6000]);
    // The outside of the pair is a plain 8 by 6 rectangle.
    expect(plan.walls.filter((w) => w.external).reduce((sum, w) => sum + wallLength(w), 0)).toBe(28_000);
    expect(planGeometrySchema.safeParse(plan).success).toBe(true);
  });
  it("draws a wall at an angle where a room has one", () => {
    const angled = geometryFromExtraction({ rooms: [{ name: "Nook", points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 400 }, { x: 0, y: 400 }], lengthM: 4, widthM: 4 }], openings: [], ceilingHeightM: null, overallWidthM: null }).plan;
    const diagonal = angled.walls.find((w) => w.x1 !== w.x2 && w.y1 !== w.y2)!;
    expect([[diagonal.x1, diagonal.y1], [diagonal.x2, diagonal.y2]]).toEqual(expect.arrayContaining([[4000, 2000], [2000, 4000]]));
    expect(wallLength(diagonal)).toBe(2828);
    expect(angled.walls).toHaveLength(5);
  });
  it("records where the uploaded image sits so it can be traced over, and rescales it with the plan", () => {
    expect(plan.underlay).toEqual({ x: 0, y: 0, width: 10_000 });
    expect(rescalePlan(plan, 2).underlay).toEqual({ x: 0, y: 0, width: 20_000 });
    expect(rescalePlan(plan, 2).rooms[0].outline![1]).toEqual([16_000, 0]);
  });
});

import { placeFurniture } from "@/lib/plans/geometry";

describe("placeFurniture", () => {
  const plan: PlanGeometry = { ceilingHeight: 2700, walls: [], openings: [], rooms: [{ id: "r1", name: "Living", roomId: null, x: 0, y: 0, width: 5000, depth: 4000 }], furniture: [{ key: "sofa:0", x: 2500, y: 3000, turned: true }] };
  const items = [
    { key: "sofa:0", planRoomId: "r1", name: "Sofa", widthMm: 2400, depthMm: 950, heightMm: 800 },
    { key: "chair:0", planRoomId: "r1", name: "Chair", widthMm: 800, depthMm: 800, heightMm: 750 },
    { key: "table:0", planRoomId: "elsewhere", name: "Table", widthMm: 1000, depthMm: 1000, heightMm: 450 },
  ];
  it("keeps placed pieces where the designer put them and sets out the rest inside the room", () => {
    const spots = placeFurniture(plan, items);
    expect(spots).toHaveLength(2);
    expect(spots[0]).toMatchObject({ key: "sofa:0", x: 2500, y: 3000, turned: true });
    expect(spots[1]).toMatchObject({ key: "chair:0", x: 750, y: 750, turned: false });
  });
});
