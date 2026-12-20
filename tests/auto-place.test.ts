import { describe, expect, it } from "vitest";
import { autoPlacePlan, autoPlaceRoom, BESIDE_GAP_MM, DOOR_CLEAR_MM, furnitureKind, roomFunction, roomSides, solidRuns, WALL_GAP_MM, type AutoItem, type AutoRoom, type AutoSpot } from "@/lib/plans/auto-place-rules";
import type { Opening, Wall } from "@/lib/plans/geometry";
import { boxesOverlap, corners, type Box, type Piece, type TrayItem } from "@/lib/plans/layout";

// A rectangular room with walls of the given thickness around it, and any doors or windows.
function room(width: number, depth: number, name: string, openings: { side: "top" | "bottom" | "left" | "right"; type: "door" | "window"; offset: number; width: number }[] = []) {
  const thickness = 90;
  const walls: Wall[] = [
    { id: "top", x1: 0, y1: 0, x2: width, y2: 0, thickness, external: false },
    { id: "right", x1: width, y1: 0, x2: width, y2: depth, thickness, external: false },
    { id: "bottom", x1: 0, y1: depth, x2: width, y2: depth, thickness, external: false },
    { id: "left", x1: 0, y1: 0, x2: 0, y2: depth, thickness, external: false },
  ];
  const ops: Opening[] = openings.map((o, i) => ({ id: `o${i}`, wallId: o.side, type: o.type, offset: o.offset, width: o.width, head: o.type === "door" ? 2040 : 2100, sill: o.type === "door" ? 0 : 900 }));
  const r: AutoRoom = { id: "r1", name, x: 0, y: 0, width, depth };
  return { room: r, plan: { walls, openings: ops } };
}

const item = (key: string, name: string, widthMm: number, depthMm: number, heightMm = 750): AutoItem => ({ key, name, hint: name, widthMm, depthMm, heightMm });
const boxOf = (spot: AutoSpot, it: AutoItem): Box => ({ x: spot.x, y: spot.y, widthMm: it.widthMm, depthMm: it.depthMm, rotation: spot.rotation });
// The direction a piece's front faces, as a unit vector on the plan.
const front = (rotation: number): [number, number] => {
  const r = (rotation * Math.PI) / 180;
  return [Math.round(-Math.sin(r)) || 0, Math.round(Math.cos(r)) || 0];
};
const spotFor = (spots: AutoSpot[], key: string) => {
  const s = spots.find((x) => x.key === key);
  if (!s) throw new Error(`No spot for ${key}`);
  return s;
};

// Every solid piece is inside the room, clear of the others and of the space in front of each door.
function expectClear(spots: AutoSpot[], items: AutoItem[], r: ReturnType<typeof room>) {
  const { inner, sides } = roomSides(r.room, r.plan.walls, r.plan.openings);
  const byKey = new Map(items.map((i) => [i.key, i]));
  const solid = spots.filter((s) => s.kind !== "rug");
  for (const s of solid) {
    for (const [x, y] of corners(boxOf(s, byKey.get(s.key)!))) {
      expect(x).toBeGreaterThanOrEqual(inner.x0 - 5);
      expect(x).toBeLessThanOrEqual(inner.x1 + 5);
      expect(y).toBeGreaterThanOrEqual(inner.y0 - 5);
      expect(y).toBeLessThanOrEqual(inner.y1 + 5);
    }
  }
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) expect(boxesOverlap(boxOf(solid[i], byKey.get(solid[i].key)!), boxOf(solid[j], byKey.get(solid[j].key)!)), `${solid[i].key} and ${solid[j].key}`).toBe(false);
  for (const side of sides) {
    for (const g of side.gaps.filter((g) => g.type === "door")) {
      const mid = (g.from + g.to) / 2;
      const zone: Box = side.axis === "x" ? { x: mid, y: side.face + side.normal[1] * (DOOR_CLEAR_MM / 2), widthMm: g.to - g.from, depthMm: DOOR_CLEAR_MM - 10, rotation: 0 } : { x: side.face + side.normal[0] * (DOOR_CLEAR_MM / 2), y: mid, widthMm: DOOR_CLEAR_MM - 10, depthMm: g.to - g.from, rotation: 0 };
      for (const s of solid) expect(boxesOverlap(boxOf(s, byKey.get(s.key)!), zone), `${s.key} in front of a door`).toBe(false);
    }
  }
}

describe("furnitureKind", () => {
  it("reads the item name first, then the product words", () => {
    expect(furnitureKind("Sofa")).toBe("sofa");
    expect(furnitureKind("Lounge")).toBe("sofa");
    expect(furnitureKind("Lounge Chair")).toBe("armchair");
    expect(furnitureKind("Bedside Table")).toBe("bedside");
    expect(furnitureKind("Coffee Table")).toBe("coffee");
    expect(furnitureKind("Dining Chairs")).toBe("diningChair");
    expect(furnitureKind("Entertainment Unit")).toBe("media");
    expect(furnitureKind("Floor Lamp")).toBe("lamp");
    expect(furnitureKind("Wool Rug")).toBe("rug");
    expect(furnitureKind("Item 4", "Jasper Three Seater Sofa")).toBe("sofa");
  });
  it("leaves out things that do not stand on the floor", () => {
    for (const name of ["Pendant Light", "Cushions", "Wall Art", "Curtains", "Tapware", "Feature Tiles", "Table Lamp"]) expect(furnitureKind(name), name).toBe("skip");
  });
  it("does not mistake a material word for the piece", () => {
    expect(furnitureKind("Sofa", "Sofa Belgian Linen")).toBe("sofa");
  });
});

describe("roomFunction", () => {
  it("reads the room's name, then falls back to what is chosen for it", () => {
    expect(roomFunction("Main Bedroom")).toBe("bedroom");
    expect(roomFunction("Bed 2")).toBe("bedroom");
    expect(roomFunction("Living and Dining")).toBe("open");
    expect(roomFunction("Lounge")).toBe("living");
    expect(roomFunction("Study")).toBe("study");
    expect(roomFunction("Space 3", ["bed"])).toBe("bedroom");
    expect(roomFunction("Space 3", ["dining"])).toBe("dining");
  });
});

describe("solidRuns", () => {
  it("splits a side at its doors and windows, longest stretch first", () => {
    const r = room(5000, 4000, "Bedroom", [{ side: "top", type: "door", offset: 400, width: 820 }]);
    const top = roomSides(r.room, r.plan.walls, r.plan.openings).sides.find((s) => s.id === "top")!;
    const runs = solidRuns(top);
    expect(runs[0]).toEqual({ from: 1320, to: 4955 });
  });
});

describe("living room", () => {
  const r = room(5200, 4600, "Living", [
    { side: "left", type: "door", offset: 300, width: 820 },
    { side: "bottom", type: "window", offset: 1500, width: 2000 },
  ]);
  const items = [
    item("sofa", "Sofa", 2400, 950, 800),
    item("tv", "Entertainment Unit", 1800, 450, 500),
    item("coffee", "Coffee Table", 1200, 600, 400),
    item("rug", "Rug", 3000, 2000, 10),
    item("side1", "Side Table", 500, 500, 550),
    item("side2", "Side Table", 500, 500, 550),
    item("chair", "Armchair", 800, 850, 800),
    item("pendant", "Pendant Light", 600, 600, 400),
  ];
  const result = autoPlaceRoom(r.room, r.plan, items);
  const sofa = spotFor(result.spots, "sofa");
  const tv = spotFor(result.spots, "tv");

  it("puts the TV unit on a solid wall and the sofa facing it", () => {
    expect(result.fn).toBe("living");
    // The two face each other.
    const [fx, fy] = front(sofa.rotation);
    const [tx, ty] = front(tv.rotation);
    expect([fx + tx, fy + ty]).toEqual([0, 0]);
    // The sofa looks towards the TV unit, centred on it.
    expect(Math.sign((tv.x - sofa.x) * fx + (tv.y - sofa.y) * fy)).toBe(1);
    if (fx === 0) expect(sofa.x).toBe(tv.x);
    else expect(sofa.y).toBe(tv.y);
    // The TV unit is not on the wall with the door or the window.
    expect(tv.y).toBeLessThan(1000);
  });
  it("sets the coffee table 450 mm in front of the sofa", () => {
    const coffee = spotFor(result.spots, "coffee");
    const gap = Math.abs(coffee.y - sofa.y) - 950 / 2 - 600 / 2;
    expect(gap).toBe(450);
    expect(coffee.x).toBe(sofa.x);
  });
  it("lays the rug under the sofa's front legs, centred on the coffee table", () => {
    const rug = spotFor(result.spots, "rug");
    const coffee = spotFor(result.spots, "coffee");
    const [fx, fy] = front(sofa.rotation);
    const sofaFront = sofa.y + fy * (950 / 2);
    const rugBack = rug.y - fy * (2000 / 2);
    // The rug reaches 200 mm under the front of the sofa, but not under all of it.
    expect(Math.round((rugBack - sofaFront) * -fy)).toBe(200);
    expect(rug.x).toBe(coffee.x);
    expect(fx).toBe(0);
    expect(boxesOverlap(boxOf(coffee, items[2]), boxOf(rug, items[3]))).toBe(true);
  });
  it("puts side tables at each end of the sofa and the armchair beside the coffee table facing it", () => {
    const left = spotFor(result.spots, "side1");
    const right = spotFor(result.spots, "side2");
    expect(Math.abs(left.x - sofa.x)).toBe(2400 / 2 + BESIDE_GAP_MM + 250);
    expect(Math.abs(right.x - sofa.x)).toBe(2400 / 2 + BESIDE_GAP_MM + 250);
    expect(left.x).not.toBe(right.x);
    const chair = spotFor(result.spots, "chair");
    const coffee = spotFor(result.spots, "coffee");
    const [cx, cy] = front(chair.rotation);
    expect(Math.sign((coffee.x - chair.x) * cx + (coffee.y - chair.y) * cy)).toBe(1);
  });
  it("leaves the pendant light off the floor plan", () => {
    expect(result.skipped.map((s) => s.key)).toEqual(["pendant"]);
  });
  it("keeps every piece inside the room, clear of the others and the door", () => {
    expectClear(result.spots, items, r);
    expect(result.spots.every((s) => s.fits)).toBe(true);
  });
});

describe("bedroom", () => {
  // The door is on the long top wall, near the left corner, so the bed goes on the solid right hand wall where its
  // bedside tables stay clear of the door.
  const r = room(4800, 3800, "Main Bedroom", [
    { side: "top", type: "door", offset: 300, width: 820 },
    { side: "top", type: "window", offset: 2400, width: 1800 },
    { side: "bottom", type: "window", offset: 1500, width: 1800 },
  ]);
  const items = [item("bed", "Queen Bed", 1600, 2150, 1100), item("n1", "Bedside Table", 500, 400, 550), item("n2", "Bedside Table", 500, 400, 550), item("rug", "Rug", 2400, 1700, 10), item("tallboy", "Tallboy", 800, 450, 1200)];
  const result = autoPlaceRoom(r.room, r.plan, items);
  const bed = spotFor(result.spots, "bed");

  it("centres the bed on the longest solid wall, its foot into the room", () => {
    const { sides } = roomSides(r.room, r.plan.walls, r.plan.openings);
    const right = sides.find((s) => s.id === "right")!;
    expect(bed.x).toBe(right.face - WALL_GAP_MM - 2150 / 2);
    expect(bed.y).toBe(Math.round((right.from + right.to) / 2));
    expect(front(bed.rotation)).toEqual([-1, 0]);
  });
  it("puts a bedside table each side of the bed, against the same wall", () => {
    const n1 = spotFor(result.spots, "n1");
    const n2 = spotFor(result.spots, "n2");
    expect(n1.x).toBe(n2.x);
    expect(Math.abs(n1.y - bed.y)).toBe(1600 / 2 + BESIDE_GAP_MM + 250);
    expect(Math.abs(n2.y - bed.y)).toBe(1600 / 2 + BESIDE_GAP_MM + 250);
    expect(n1.y).toBeLessThan(bed.y);
    expect(n2.y).toBeGreaterThan(bed.y);
    expect(n1.rotation).toBe(bed.rotation);
  });
  it("runs the rug across the lower part of the bed", () => {
    const rug = spotFor(result.spots, "rug");
    expect(rug.y).toBe(bed.y);
    // Turned so its long side runs across the bed.
    expect(Math.abs(rug.rotation - bed.rotation) % 180).toBe(0);
    expect(rug.x).toBeLessThan(bed.x);
  });
  it("keeps the tallboy and everything else clear of the door and each other", () => {
    expectClear(result.spots, items, r);
  });
});

describe("dining room", () => {
  const r = room(4600, 3800, "Dining", [{ side: "top", type: "door", offset: 200, width: 820 }]);
  const chairs = Array.from({ length: 6 }, (_, i) => item(`c${i}`, "Dining Chair", 480, 540, 820));
  const table = item("table", "Dining Table", 2000, 1000, 750);
  const result = autoPlaceRoom(r.room, r.plan, [table, ...chairs]);
  const t = spotFor(result.spots, "table");

  it("centres the table, running the long way", () => {
    const { inner } = roomSides(r.room, r.plan.walls, r.plan.openings);
    expect(t.x).toBe(Math.round((inner.x0 + inner.x1) / 2));
    expect(t.y).toBe(Math.round((inner.y0 + inner.y1) / 2));
    expect(t.rotation % 180).toBe(0);
  });
  it("sets six chairs around it, two each side and one at each end, all facing the table", () => {
    const seats = chairs.map((c) => spotFor(result.spots, c.key));
    const ends = seats.filter((s) => s.y === t.y);
    expect(ends).toHaveLength(2);
    expect(seats.filter((s) => s.y < t.y)).toHaveLength(2);
    expect(seats.filter((s) => s.y > t.y)).toHaveLength(2);
    for (const s of seats) {
      const [fx, fy] = front(s.rotation);
      expect(Math.sign((t.x - s.x) * fx + (t.y - s.y) * fy), s.key).toBe(1);
      // Pushed in to the table edge, not under it.
      expect(boxesOverlap(boxOf(s, chairs[0]), boxOf(t, table))).toBe(false);
    }
  });
  it("leaves room behind every chair to pull it out", () => {
    expect(result.spots.every((s) => s.fits)).toBe(true);
    expectClear(result.spots, [table, ...chairs], r);
  });
  it("flags chairs with less than 600 mm behind them in a tight room", () => {
    const tight = room(3000, 2400, "Dining");
    const squeezed = autoPlaceRoom(tight.room, tight.plan, [table, ...chairs.slice(0, 4)]);
    expect(squeezed.spots.filter((s) => s.kind === "diningChair").some((s) => !s.fits)).toBe(true);
  });
});

describe("open plan living and dining", () => {
  it("gives the sofa one end of the room and the table the other", () => {
    const r = room(9000, 4500, "Living and Dining");
    const items = [item("sofa", "Sofa", 2400, 950), item("table", "Dining Table", 1800, 900), item("c1", "Dining Chair", 480, 540), item("c2", "Dining Chair", 480, 540)];
    const result = autoPlaceRoom(r.room, r.plan, items);
    expect(result.fn).toBe("open");
    const sofa = spotFor(result.spots, "sofa");
    const table = spotFor(result.spots, "table");
    expect(sofa.x).toBeLessThan(9000 * 0.55);
    expect(table.x).toBeGreaterThan(9000 * 0.55);
    expectClear(result.spots, items, r);
  });
});

describe("autoPlacePlan", () => {
  const roomId = "11111111-1111-4111-8111-111111111111";
  const otherRoom = "22222222-2222-4222-8222-222222222222";
  const tray = (slot: string, name: string, w: number, d: number, quantity = 1, forRoom = roomId): TrayItem => ({
    slotOptionId: slot,
    variantId: "33333333-3333-4333-8333-333333333333",
    roomId: forRoom,
    roomName: "Living",
    planRoomId: "r1",
    name,
    productName: name,
    quantity,
    size: { widthMm: w, depthMm: d, heightMm: 750, sized: true },
    colour: "#999999",
    imageUrl: null,
    walkway: false,
    flat: false,
  });
  const r = room(5200, 4600, "Living");
  const plan = { ...r.plan, rooms: [{ ...r.room, roomId }] };
  const kept: Piece = { id: "keep", slotOptionId: "other-slot", variantId: "v", roomId: otherRoom, x: 9000, y: 9000, rotation: 0, name: "Desk", productName: "Desk", size: { widthMm: 1200, depthMm: 600, heightMm: 750, sized: true }, colour: "#999", imageUrl: null, walkway: false, flat: false };
  const old: Piece = { ...kept, id: "old", slotOptionId: "slot-sofa", roomId, x: 0, y: 0 };
  let n = 0;
  const result = autoPlacePlan({ plan, tray: [tray("slot-sofa", "Sofa", 2400, 950), tray("slot-chairs", "Armchair", 800, 850, 2)], pieces: [kept, old], makeId: () => `new-${n++}` });

  it("replaces the room's pieces, keeps other rooms' pieces, and places every copy", () => {
    expect(result.pieces.map((p) => p.id)).toContain("keep");
    expect(result.pieces.map((p) => p.id)).not.toContain("old");
    expect(result.placed).toBe(3);
    expect(result.pieces.filter((p) => p.slotOptionId === "slot-chairs")).toHaveLength(2);
    expect(result.rooms[0]).toMatchObject({ planRoomId: "r1", roomId, placed: 3, needsLook: [] });
  });
  it("places only the room asked for", () => {
    const none = autoPlacePlan({ plan, tray: [tray("slot-sofa", "Sofa", 2400, 950)], pieces: [old], roomId: otherRoom, makeId: () => "x" });
    expect(none.rooms).toHaveLength(0);
    expect(none.pieces).toEqual([old]);
  });
});

describe("the sample home on Floor Plans", () => {
  it("is read like an upload and furnished by the automatic placing", async () => {
    const { demoHome } = await import("@/lib/plans/demo-plan");
    const { plan, pieces } = demoHome();
    expect(plan.rooms).toHaveLength(11);
    expect(plan.scale).toMatchObject({ source: "printed" });
    expect(pieces.length).toBeGreaterThanOrEqual(25);
    for (const p of pieces) {
      const room = plan.rooms.find((r) => r.roomId === p.roomId)!;
      expect(p.x, p.name).toBeGreaterThanOrEqual(room.x);
      expect(p.x, p.name).toBeLessThanOrEqual(room.x + room.width);
      expect(p.y, p.name).toBeGreaterThanOrEqual(room.y);
      expect(p.y, p.name).toBeLessThanOrEqual(room.y + room.depth);
    }
  });
});
