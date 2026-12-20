import { describe, expect, it } from "vitest";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { projectNavigation } from "@/lib/projects/navigation";
import {
  blendSeam,
  chooseCentreYaw,
  defaultStandingPoint,
  directionFromUv,
  directionFromYawPitch,
  hotspotsFor,
  insidePolygon,
  passages,
  planYaw,
  rollForYaw,
  rollPixels,
  roomPolygon,
  seamMismatch,
  settlePoles,
  standingPointFor,
  uvFromDirection,
  wrapAngle,
  type Pixels,
} from "@/lib/tour/geometry";
import { buildPanoramaPrompt } from "@/lib/tour/prompt";
import { inputsKey, panoramaState } from "@/lib/tour/status";
import { buildTourView, standingPoints } from "@/lib/tour/view";

// The demo studio's ground floor: living and dining across the top, bedroom, entry and study below.
const plan: PlanGeometry = {
  ceilingHeight: 2700,
  rooms: [
    { id: "r1", name: "Living Room", roomId: null, x: 0, y: 0, width: 6200, depth: 4800 },
    { id: "r2", name: "Dining Room", roomId: null, x: 6200, y: 0, width: 4800, depth: 4800 },
    { id: "r3", name: "Main Bedroom", roomId: null, x: 0, y: 4800, width: 4200, depth: 4200 },
    { id: "r4", name: "Entry", roomId: null, x: 4200, y: 4800, width: 3200, depth: 4200 },
    { id: "r5", name: "Study", roomId: null, x: 7400, y: 4800, width: 3600, depth: 4200 },
  ],
  walls: [
    { id: "w1", x1: 0, y1: 0, x2: 11000, y2: 0, thickness: 200, external: true },
    { id: "w2", x1: 11000, y1: 0, x2: 11000, y2: 9000, thickness: 200, external: true },
    { id: "w3", x1: 11000, y1: 9000, x2: 0, y2: 9000, thickness: 200, external: true },
    { id: "w4", x1: 0, y1: 9000, x2: 0, y2: 0, thickness: 200, external: true },
    { id: "w5", x1: 6200, y1: 0, x2: 6200, y2: 4800, thickness: 100, external: false },
    { id: "w6", x1: 0, y1: 4800, x2: 11000, y2: 4800, thickness: 100, external: false },
    { id: "w7", x1: 4200, y1: 4800, x2: 4200, y2: 9000, thickness: 100, external: false },
    { id: "w8", x1: 7400, y1: 4800, x2: 7400, y2: 9000, thickness: 100, external: false },
  ],
  openings: [
    { id: "o1", wallId: "w1", type: "window", offset: 1200, width: 2400, head: 2400, sill: 600 },
    { id: "o2", wallId: "w1", type: "door", offset: 7400, width: 1800, head: 2400, sill: 0 },
    { id: "o3", wallId: "w5", type: "door", offset: 1600, width: 1600, head: 2400, sill: 0 },
    { id: "o5", wallId: "w6", type: "door", offset: 2000, width: 820, head: 2100, sill: 0 },
    { id: "o6", wallId: "w6", type: "door", offset: 8200, width: 820, head: 2100, sill: 0 },
  ],
};

const close = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits);

describe("panorama directions", () => {
  it("puts up the page in the middle, along plan x a quarter to the right, and the poles at the top and bottom", () => {
    expect(uvFromDirection(directionFromYawPitch(0, 0))).toEqual({ u: 0.5, v: 0.5 });
    close(uvFromDirection([1, 0, 0]).u, 0.75);
    close(uvFromDirection([-1, 0, 0]).u, 0.25);
    close(uvFromDirection([0, 1, 0]).v, 0);
    close(uvFromDirection([0, -1, 0]).v, 1);
  });

  it("goes round from a picture position to a direction and back", () => {
    for (const [u, v] of [[0.1, 0.3], [0.5, 0.5], [0.83, 0.71], [0.99, 0.2]]) {
      const back = uvFromDirection(directionFromUv(u, v));
      close(back.u, u);
      close(back.v, v);
    }
  });

  it("turns clockwise on the plan as the angle grows", () => {
    const from = { x: 0, y: 0 };
    close(planYaw(from, { x: 0, y: -10 }), 0);
    close(planYaw(from, { x: 10, y: 0 }), Math.PI / 2);
    close(Math.abs(planYaw(from, { x: 0, y: 10 })), Math.PI);
    close(Math.abs(wrapAngle(3 * Math.PI)), Math.PI);
    close(wrapAngle(-Math.PI / 2 - 2 * Math.PI), -Math.PI / 2);
  });
});

describe("standing points", () => {
  it("stands in the middle of a plain room", () => {
    expect(defaultStandingPoint(plan.rooms[0])).toEqual({ x: 3100, y: 2400 });
  });

  it("stands inside an L shaped room whose middle falls outside it", () => {
    const l = { x: 0, y: 0, width: 6000, depth: 6000, outline: [[0, 0], [6000, 0], [6000, 1500], [1500, 1500], [1500, 6000], [0, 6000]] as [number, number][] };
    const point = defaultStandingPoint(l);
    expect(insidePolygon(point, roomPolygon(l))).toBe(true);
    expect(insidePolygon({ x: 3000, y: 3000 }, roomPolygon(l))).toBe(false);
  });

  it("keeps a chosen point inside the room and clear of the walls, and otherwise uses the middle", () => {
    const room = plan.rooms[0];
    expect(standingPointFor(room, { x: 1000, y: 1000 })).toEqual({ x: 1000, y: 1000 });
    expect(standingPointFor(room, { x: 100, y: 1000 })).toEqual({ x: 3100, y: 2400 });
    expect(standingPointFor(room, { x: 9000, y: 1000 })).toEqual({ x: 3100, y: 2400 });
    expect(standingPointFor(room, null)).toEqual({ x: 3100, y: 2400 });
  });
});

describe("doorway markers", () => {
  it("links rooms through each inside door and leaves the front door out", () => {
    const links = passages(plan).map((p) => [p.key, [p.a, p.b].sort().join("-")]);
    expect(links).toEqual([
      ["o3", "r1-r2"],
      ["o5", "r1-r3"],
      ["o6", "r2-r5"],
    ]);
  });

  it("aims each marker at its doorway from the standing point, a little below eye level", () => {
    const standing = standingPoints(plan, new Map());
    const spots = hotspotsFor(plan, "r1", standing, new Set(["r1", "r2", "r3"]));
    expect(spots.map((s) => s.label)).toEqual(["Main Bedroom", "Dining Room"]);
    const dining = spots.find((s) => s.toRoom === "r2")!;
    // From (3100, 2400) to the door in the wall at x 6200, centred at y 2400: straight along plan x.
    close(dining.yaw, Math.PI / 2, 3);
    expect(dining.pitch).toBeLessThan(0);
    expect(dining.distanceMm).toBe(3100);
  });

  it("only leads to rooms that are in the tour", () => {
    const standing = standingPoints(plan, new Map());
    expect(hotspotsFor(plan, "r1", standing, new Set(["r1", "r2"])).map((s) => s.toRoom)).toEqual(["r2"]);
    expect(hotspotsFor(plan, "r4", standing, new Set(["r1", "r2", "r3", "r4", "r5"]))).toEqual([]);
  });

  it("links an open plan living and dining room with no wall between them", () => {
    const open: PlanGeometry = { ...plan, walls: plan.walls.filter((w) => w.id !== "w5"), openings: plan.openings.filter((o) => o.wallId !== "w5") };
    const link = passages(open).find((p) => p.kind === "open" && [p.a, p.b].sort().join("-") === "r1-r2");
    expect(link?.at).toEqual({ x: 6200, y: 2400 });
  });
});

describe("tour view", () => {
  it("opens in the chosen room, or the first finished one", () => {
    const ready = [
      { planRoomId: "r2", src: "/b", standX: null, standY: null },
      { planRoomId: "r1", src: "/a", standX: 1000, standY: 1000 },
    ];
    const view = buildTourView(plan, ready, "r2")!;
    expect(view.rooms.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(view.startId).toBe("r2");
    expect(view.rooms[0].at).toEqual({ x: 1000, y: 1000 });
    expect(buildTourView(plan, ready, "r5")!.startId).toBe("r1");
    expect(buildTourView(plan, [], null)).toBeNull();
    expect(view.map?.rooms).toHaveLength(5);
  });
});

const pixels = (width: number, height: number, fill: (x: number, y: number) => number): Pixels => {
  const data = new Uint8ClampedArray(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(fill(x, y), (y * width + x) * 3, (y * width + x) * 3 + 3);
  return { data, width, height, channels: 3 };
};

describe("seams and poles", () => {
  it("makes the left and right edges meet", () => {
    const image = pixels(64, 8, (x) => (x < 32 ? 0 : 200));
    expect(seamMismatch(image)).toBe(200);
    blendSeam(image, 6);
    expect(seamMismatch(image)).toBe(0);
    // The middle of the picture is left alone.
    expect(image.data[(4 * 64 + 20) * 3]).toBe(0);
  });

  it("rolls sideways and back without losing anything", () => {
    const image = pixels(10, 2, (x, y) => x * 10 + y);
    const there = rollPixels(image, 3);
    expect(there.data[3 * 3]).toBe(0);
    expect(Array.from(rollPixels(there, -3).data)).toEqual(Array.from(image.data));
  });

  it("settles the top and bottom rows to a single colour each", () => {
    const image = pixels(16, 16, (x) => (x % 2 ? 255 : 0));
    settlePoles(image, 4);
    const row = (y: number) => Array.from(image.data.slice(y * 16 * 3, (y + 1) * 16 * 3));
    expect(new Set(row(0)).size).toBe(1);
    expect(new Set(row(15)).size).toBe(1);
    expect(new Set(row(8)).size).toBe(2);
  });

  it("faces the placed furniture, or keeps the join away from doors and windows", () => {
    const at = { x: 3100, y: 2400 };
    close(chooseCentreYaw(at, [{ x: 6000, y: 2400, area: 1 }], []), Math.PI / 2);
    // A rug alone still counts, but a sofa outweighs it.
    close(chooseCentreYaw(at, [{ x: 3100, y: 0, area: 10, flat: true }, { x: 6000, y: 2400, area: 1 }], []), Math.PI / 2);
    const yaw = chooseCentreYaw(at, [], [{ x: 3100, y: 0 }]);
    // The only opening is up the page, so the middle faces it and the join falls behind, on plain wall.
    close(yaw, 0, 3);
    expect(rollForYaw(Math.PI / 2, 4096)).toBe(-1024);
    expect(rollForYaw(0, 4096)).toBe(-0);
  });
});

describe("panorama prompt", () => {
  const item = { slot: "Armchair", quantity: 1, productName: "Juniper Armchair", materials: "Linen", colour: "Oatmeal", sizeText: "820 mm wide", hasImage: true };

  it("sends the view first, each product's picture after its name, and counts every piece", () => {
    const { prompt, parts } = buildPanoramaPrompt({ roomName: "Living Room", roomSize: null, profile: null, items: [item, { ...item, slot: "Sofa", productName: "Halcyon", hasImage: false }], finishes: [], notes: "Evening light", blocks: true });
    expect(parts.filter((p) => "image" in p)).toEqual([{ image: 0 }, { image: 1 }]);
    expect(prompt).toContain("Image 2 is this exact product");
    expect(prompt).toContain("Count check before you finish: one armchair, one sofa.");
    expect(prompt).toContain("furniture shapes in image 1 mark where furniture stands");
    expect(prompt).toContain("Designer's notes: Evening light");
    expect(prompt).toContain("equirectangular");
    expect(/[–—]/.test(prompt)).toBe(false);
  });

  it("finishes an empty room without asking for furniture", () => {
    const { prompt } = buildPanoramaPrompt({ roomName: "Entry", roomSize: null, profile: null, items: [], notes: null, blocks: false });
    expect(prompt).not.toContain("Count check");
    expect(prompt).toContain("A sparse room is correct.");
  });
});

describe("room state", () => {
  const ready = { status: "ready" as const, startedAt: new Date(), resultPathname: "x", inputsKey: inputsKey(["a", "b"]) };

  it("is out of date when the selections change, whatever order they come in", () => {
    expect(inputsKey(["b", "a"])).toBe(ready.inputsKey);
    expect(panoramaState(ready, inputsKey(["a", "b"]))).toBe("ready");
    expect(panoramaState(ready, inputsKey(["a", "c"]))).toBe("out_of_date");
  });

  it("treats a room creating for too long as failed, and a room with no picture as not started", () => {
    const start = new Date(0);
    expect(panoramaState(null, "k")).toBe("not_started");
    expect(panoramaState({ ...ready, status: null }, "k")).toBe("not_started");
    expect(panoramaState({ ...ready, status: "generating", startedAt: start }, "k", 60_000)).toBe("creating");
    expect(panoramaState({ ...ready, status: "generating", startedAt: start }, "k", 60 * 60_000)).toBe("failed");
  });
});

describe("project menu", () => {
  const counts = { showCosts: true, itemsToChoose: 0, unreadMessages: 0, unreadMail: 0, openAlerts: 0, overdueTasks: 0, approvalsWaiting: 0 };
  const design = (photoTour?: boolean) => projectNavigation("/projects/p1", { ...counts, photoTour }).find((g) => g.key === "design")!.pages.map((p) => p.label);

  it("shows Photo Tour beside Renders, and hides it until its tables exist", () => {
    expect(design()).toContain("Photo Tour");
    expect(design(true).indexOf("Photo Tour")).toBe(design(true).indexOf("Renders") + 1);
    expect(design(false)).not.toContain("Photo Tour");
  });
});
