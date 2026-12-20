import { describe, expect, it } from "vitest";
import type { TourBuild } from "@/lib/db/schema/tours";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { blockCorners, PLAIN_PALETTE, renderBasePanorama } from "@/lib/tour/base-render";
import { MAX_PHOTO_TOUR_REFERENCES, MAX_SITE_PHOTOS, buildPhotoPanoramaPrompt } from "@/lib/tour/prompt";
import { buildRunning, buildSteps, buildSummary, chooseMode, markBuildStep, nextBuildStep, readinessChecks, runTourBuild, type ReadinessInput } from "@/lib/tour/readiness";
import { sampleTourView } from "@/lib/tour/sample";
import { buildPhotoTourView, buildTourView, productSpots } from "@/lib/tour/view";
import { crc32, storeZip, zipName } from "@/lib/tour/zip";

const ready: ReadinessInput = {
  projectId: "p1",
  plan: { id: "plan1", status: "ready", hasSource: true, hasGeometry: true, spaces: 4, matched: 4 },
  rooms: { total: 4, sized: 4 },
  products: { rooms: 4, withProducts: 4 },
  furniture: { chosen: 6, placed: 6, autoPlace: false },
  style: { rooms: 4, styled: 4, projectStyle: false },
  sitePhotos: { photos: 0, rooms: 0 },
  tour: { rooms: 0, ready: 0, creating: 0 },
};
const input = (over: Partial<ReadinessInput>): ReadinessInput => ({ ...ready, ...over });
const check = (i: ReadinessInput, key: string) => readinessChecks(i).find((c) => c.key === key)!;

describe("Build Your Tour checks", () => {
  it("are all done for a project with everything ready", () => {
    expect(readinessChecks(ready).map((c) => c.state)).toEqual(["done", "done", "done", "done", "done"]);
  });

  it("offers Upload Floor Plan and Import the Listing when there is no plan", () => {
    const plan = check(input({ plan: null }), "plan");
    expect(plan.state).toBe("todo");
    expect(plan.actions.map((a) => a.label)).toEqual(["Upload Floor Plan", "Import the Listing"]);
    expect(plan.actions.map((a) => (a.kind === "link" ? a.href : null))).toEqual(["/projects/p1/plans", "/projects/p1/photos"]);
    expect(plan.steps?.map((s) => s.done)).toEqual([false, false, false]);
  });

  it("shows a plan being read as working, with nothing to click", () => {
    const plan = check(input({ plan: { ...ready.plan!, status: "extracting", hasGeometry: false } }), "plan");
    expect(plan.state).toBe("working");
    expect(plan.actions).toEqual([]);
  });

  it("offers Read the Plan when an uploaded plan could not be read", () => {
    const plan = check(input({ plan: { ...ready.plan!, status: "failed", hasGeometry: false } }), "plan");
    expect(plan.actions[0]).toEqual({ kind: "read_plan", label: "Read the Plan", planId: "plan1" });
    expect(plan.steps?.map((s) => s.done)).toEqual([true, false, false]);
  });

  it("offers Review Rooms while spaces are not matched to project rooms", () => {
    const plan = check(input({ plan: { ...ready.plan!, matched: 1 } }), "plan");
    expect(plan.state).toBe("partial");
    expect(plan.summary).toBe("1 of 4 rooms matched");
    expect(plan.actions).toEqual([{ kind: "link", label: "Review Rooms", href: "/projects/p1/plans/plan1" }]);
  });

  it("counts room sizes and chosen products", () => {
    expect(check(input({ rooms: { total: 5, sized: 2 } }), "sizes")).toMatchObject({ state: "partial", summary: "2 of 5 rooms" });
    expect(check(input({ products: { rooms: 3, withProducts: 0 } }), "products")).toMatchObject({ state: "todo", summary: "0 of 3 rooms", actions: [{ label: "Open Selections", href: "/projects/p1/schedule" }] });
  });

  it("links to Floor Plans to place furniture until automatic placing is available, then offers it here", () => {
    const linked = check(input({ furniture: { chosen: 6, placed: 2, autoPlace: false } }), "furniture");
    expect(linked.state).toBe("partial");
    expect(linked.actions[0]).toMatchObject({ kind: "link", label: "Place Furniture Automatically", href: "/projects/p1/plans/plan1" });
    const button = check(input({ furniture: { chosen: 6, placed: 2, autoPlace: true } }), "furniture");
    expect(button.actions[0]).toEqual({ kind: "place_furniture", label: "Place Furniture Automatically" });
    expect(button.actions[1]).toMatchObject({ label: "Review in 3D", href: "/projects/p1/3d" });
  });

  it("counts a project wide style for every room", () => {
    expect(check(input({ style: { rooms: 4, styled: 0, projectStyle: true } }), "style").state).toBe("done");
    expect(check(input({ style: { rooms: 4, styled: 1, projectStyle: false } }), "style")).toMatchObject({ state: "partial", actions: [{ label: "Choose a Scheme" }] });
  });
});

describe("choosing how to build", () => {
  it("builds from the plan when there is one, otherwise from site photos", () => {
    expect(chooseMode(ready)).toBe("plan");
    expect(chooseMode(input({ plan: null, sitePhotos: { photos: 8, rooms: 3 } }))).toBe("photos");
    expect(chooseMode(input({ plan: null }))).toBeNull();
  });

  it("only builds from photos when asked and photos are sorted into rooms", () => {
    expect(chooseMode(ready, "photos")).toBeNull();
    expect(chooseMode(input({ sitePhotos: { photos: 2, rooms: 1 } }), "photos")).toBe("photos");
    expect(chooseMode(input({ plan: null, sitePhotos: { photos: 2, rooms: 1 } }), "plan")).toBeNull();
  });

  it("says what Create the Photo Tour will do", () => {
    expect(buildSummary(input({ plan: null }), null).ready).toBe(false);
    expect(buildSummary(input({ tour: { rooms: 4, ready: 1, creating: 2 } }), "plan")).toMatchObject({ ready: false, label: "Creating the Photo Tour" });
    expect(buildSummary(input({ tour: { rooms: 4, ready: 4, creating: 0 } }), "plan").label).toBe("Update the Photo Tour");
    expect(buildSummary(input({ plan: { ...ready.plan!, status: "failed", hasGeometry: false } }), "plan").note).toBe("Runs in the background: read the plan, then make each room.");
  });
});

describe("Create the Photo Tour job steps", () => {
  it("reads an unread plan first, and skips placing when everything is placed", () => {
    const steps = buildSteps(input({ plan: { ...ready.plan!, status: "failed", hasGeometry: false } }), "plan");
    expect(steps.map((s) => [s.key, s.state])).toEqual([
      ["read_plan", "waiting"],
      ["place_furniture", "skipped"],
      ["make_rooms", "waiting"],
    ]);
  });

  it("places unplaced furniture only when automatic placing is available", () => {
    expect(buildSteps(input({ furniture: { chosen: 4, placed: 1, autoPlace: true } }), "plan")[1].state).toBe("waiting");
    const without = buildSteps(input({ furniture: { chosen: 4, placed: 1, autoPlace: false } }), "plan")[1];
    expect(without).toMatchObject({ state: "skipped", note: "Set out the way a designer would" });
  });

  it("goes straight to the rooms when building from site photos", () => {
    expect(buildSteps(ready, "photos").filter((s) => s.state === "waiting").map((s) => s.key)).toEqual(["make_rooms"]);
  });

  it("runs the waiting steps in order and records each one", async () => {
    const marks: string[] = [];
    const ran = await runTourBuild(
      buildSteps(input({ plan: { ...ready.plan!, status: "failed", hasGeometry: false }, furniture: { chosen: 3, placed: 0, autoPlace: true } }), "plan"),
      async (key) => (key === "make_rooms" ? "4 rooms made" : null),
      async (key, state, note) => void marks.push(`${key}:${state}${note ? `:${note}` : ""}`),
    );
    expect(ran).toEqual(["read_plan", "place_furniture", "make_rooms"]);
    expect(marks).toEqual(["read_plan:running", "read_plan:done", "place_furniture:running", "place_furniture:done", "make_rooms:running", "make_rooms:done:4 rooms made"]);
  });

  it("stops at a failed step, so no room is made from a plan that could not be read", async () => {
    const marks: string[] = [];
    const ran = await runTourBuild(
      buildSteps(input({ plan: { ...ready.plan!, status: "failed", hasGeometry: false } }), "plan"),
      async (key) => {
        if (key === "read_plan") throw new Error("No rooms could be found on that plan.");
        return null;
      },
      async (key, state, note) => void marks.push(`${key}:${state}${note ? `:${note}` : ""}`),
    );
    expect(ran).toEqual(["read_plan"]);
    expect(marks).toEqual(["read_plan:running", "read_plan:failed:No rooms could be found on that plan."]);
  });

  it("finishes a run when its last step is done, and stops it on a failure", () => {
    const build: TourBuild = { startedAt: "2026-12-21T00:00:00.000Z", finishedAt: null, mode: "plan", steps: buildSteps(ready, "plan") };
    expect(nextBuildStep(build)).toBe("make_rooms");
    const done = markBuildStep(build, "make_rooms", "done", "3 rooms made", new Date("2026-12-21T00:05:00.000Z"));
    expect(done.finishedAt).toBe("2026-12-21T00:05:00.000Z");
    expect(nextBuildStep(done)).toBeNull();
    const failed = markBuildStep(build, "make_rooms", "failed", "Could not be made");
    expect(failed.finishedAt).not.toBeNull();
    expect(nextBuildStep(failed)).toBeNull();
  });

  it("treats a run quiet for over an hour as stopped", () => {
    const build: TourBuild = { startedAt: "2026-12-21T00:00:00.000Z", finishedAt: null, mode: "plan", steps: buildSteps(ready, "plan") };
    expect(buildRunning(build, Date.parse("2026-12-21T00:30:00.000Z"))).toBe(true);
    expect(buildRunning(build, Date.parse("2026-12-21T01:30:00.000Z"))).toBe(false);
    expect(buildRunning(null)).toBe(false);
  });
});

// One room, 4 by 4 metres, with a window in the top wall and a door in the right wall to a second room.
const box: PlanGeometry = {
  ceilingHeight: 2700,
  rooms: [
    { id: "a", name: "Living", roomId: null, x: 0, y: 0, width: 4000, depth: 4000 },
    { id: "b", name: "Dining", roomId: null, x: 4000, y: 0, width: 4000, depth: 4000 },
  ],
  walls: [
    { id: "n", x1: 0, y1: 0, x2: 8000, y2: 0, thickness: 200, external: true },
    { id: "e", x1: 8000, y1: 0, x2: 8000, y2: 4000, thickness: 200, external: true },
    { id: "s", x1: 8000, y1: 4000, x2: 0, y2: 4000, thickness: 200, external: true },
    { id: "w", x1: 0, y1: 4000, x2: 0, y2: 0, thickness: 200, external: true },
    { id: "m", x1: 4000, y1: 0, x2: 4000, y2: 4000, thickness: 100, external: false },
  ],
  openings: [
    { id: "win", wallId: "n", type: "window", offset: 1400, width: 1200, head: 2400, sill: 900 },
    { id: "door", wallId: "m", type: "door", offset: 1600, width: 800, head: 2100, sill: 0 },
  ],
};

describe("the plain view drawn on the server", () => {
  const width = 256;
  const view = renderBasePanorama(box, { x: 2000, y: 2000 }, [{ x: 2000, y: 3200, rotation: 0, widthMm: 1800, depthMm: 800, heightMm: 800 }], width);
  const at = (u: number, v: number) => {
    const x = Math.min(width - 1, Math.floor(u * width));
    const y = Math.min(width / 2 - 1, Math.floor(v * (width / 2)));
    const i = (y * width + x) * 3;
    return [view.data[i], view.data[i + 1], view.data[i + 2]];
  };
  const near = (colour: number[], target: number[], spread = 40) => colour.every((c, i) => Math.abs(c - target[i]) <= spread);

  it("is twice as wide as it is high", () => {
    expect(view.width).toBe(256);
    expect(view.height).toBe(128);
    expect(view.data.length).toBe(256 * 128 * 3);
  });

  it("shows the ceiling straight up and the floor straight down", () => {
    expect(near(at(0.3, 0.01), PLAIN_PALETTE.ceiling)).toBe(true);
    expect(near(at(0.3, 0.99), PLAIN_PALETTE.floor)).toBe(true);
  });

  it("shows the window up the page in the middle, and plain wall either side of it", () => {
    // Up the page is the middle of the picture. The window's middle is 1650 mm up, just above eye height.
    expect(at(0.5, 0.48)).toEqual(PLAIN_PALETTE.outside);
    expect(near(at(0.5 - 0.2, 0.48), PLAIN_PALETTE.wall, 30)).toBe(true);
  });

  it("sees through the doorway to the next room's far wall, and shows the placed furniture behind the camera", () => {
    // A quarter turn right looks along plan x, through the door, to the far wall 6 metres away.
    expect(near(at(0.75, 0.52), PLAIN_PALETTE.wall, 50)).toBe(true);
    // Straight behind (down the page), low down: the furniture block.
    expect(near(at(0.0, 0.78), PLAIN_PALETTE.block, 45)).toBe(true);
  });

  it("turns a block's footprint by its rotation", () => {
    const corners = blockCorners({ x: 0, y: 0, rotation: 90, widthMm: 2000, depthMm: 1000 });
    expect(corners.map((c) => [Math.round(c.x), Math.round(c.y)])).toEqual([
      [500, -1000],
      [500, 1000],
      [-500, 1000],
      [-500, -1000],
    ]);
  });
});

describe("product labels in the tour", () => {
  it("points each placed piece's label towards it, and lists a piece under the camera instead", () => {
    const { spots, tooClose } = productSpots({ x: 0, y: 0 }, [
      { key: "sofa", name: "Halcyon Sofa", priceCents: 459000, x: 0, y: -3000, heightMm: 800 },
      { key: "chair", name: "Otway Chair", priceCents: 98000, x: 2000, y: 0, heightMm: 780 },
      { key: "rug", name: "Tidal Rug", priceCents: 129000, x: 100, y: 100, heightMm: 10 },
    ]);
    expect(spots.map((s) => s.key)).toEqual(["sofa", "chair"]);
    expect(spots[0].yaw).toBeCloseTo(0);
    expect(spots[1].yaw).toBeCloseTo(Math.PI / 2);
    expect(spots.every((s) => s.pitch < 0)).toBe(true);
    expect(tooClose.map((p) => p.key)).toEqual(["rug"]);
  });

  it("adds labels and a list to plan rooms, and only a list to rooms made from photos", () => {
    const plan: PlanGeometry = { ...box, rooms: box.rooms };
    const products = new Map([
      ["a", { placed: [{ key: "x", name: "Sofa", priceCents: 100000, x: 2000, y: 500, heightMm: 800 }], listed: [{ key: "y", name: "Lamp", priceCents: 30000, quantity: 2 }] }],
      ["b", { placed: [{ key: "z", name: "Table", priceCents: 200000, x: 6000, y: 2000, heightMm: 750 }], listed: [] }],
    ]);
    const view = buildTourView(plan, [{ planRoomId: "a", src: "/a", standX: null, standY: null }, { planRoomId: "b", src: "/b", standX: null, standY: null, fromPhotos: true }], null, products)!;
    expect(view.rooms[0].products?.map((p) => p.name)).toEqual(["Sofa"]);
    expect(view.rooms[0].items).toEqual([{ key: "y", name: "Lamp", priceCents: 30000, quantity: 2 }]);
    expect(view.rooms[1].products).toEqual([]);
    expect(view.rooms[1].hotspots).toEqual([]);
    expect(view.rooms[1].items?.map((p) => p.name)).toEqual(["Table"]);
    // No supplier, cost or product id reaches the viewer.
    expect(JSON.stringify(view)).not.toMatch(/supplier|cost|variant/i);
  });

  it("builds a tour from site photos with no plan, in the order given", () => {
    const view = buildPhotoTourView(
      [
        { planRoomId: "room:1", name: "Kitchen", src: "/k" },
        { planRoomId: "room:2", name: "Lounge", src: "/l" },
      ],
      "room:2",
    )!;
    expect(view.map).toBeNull();
    expect(view.startId).toBe("room:2");
    expect(view.rooms.map((r) => [r.name, r.at, r.hotspots.length])).toEqual([
      ["Kitchen", null, 0],
      ["Lounge", null, 0],
    ]);
    expect(buildPhotoTourView([], null)).toBeNull();
  });

  it("labels every standing piece in the sample room", () => {
    const sample = sampleTourView();
    expect(sample.rooms[0].products?.length).toBe(5);
    expect(sample.rooms[0].products?.every((p) => p.priceCents && p.priceCents > 0)).toBe(true);
  });
});

describe("a room made from site photos", () => {
  const item = { slot: "Sofa", quantity: 1, productName: "Halcyon Sofa", materials: "Linen", colour: "Sage", sizeText: null, hasImage: true };

  it("shows the photos first, then each product with its picture", () => {
    const { parts, prompt } = buildPhotoPanoramaPrompt({ roomName: "Living Room", roomSize: null, profile: null, items: [item], notes: null, photos: 3 });
    expect(parts.filter((p) => "image" in p).map((p) => ("image" in p ? p.image : -1))).toEqual([0, 1, 2, 3]);
    expect(prompt).toContain("Images 1 to 3 are photos of one real living room");
    expect(prompt).toContain("Image 4 is this exact product");
    expect(prompt).toContain("Take away everything the current owner has");
  });

  it("keeps within the model's picture limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...item, slot: `Piece ${i}` }));
    const { parts } = buildPhotoPanoramaPrompt({ roomName: "Living Room", roomSize: null, profile: null, items: many, notes: null, photos: 9 });
    expect(parts.filter((p) => "image" in p).length).toBe(MAX_SITE_PHOTOS + MAX_PHOTO_TOUR_REFERENCES);
    expect(MAX_SITE_PHOTOS + MAX_PHOTO_TOUR_REFERENCES).toBeLessThanOrEqual(14);
  });

  it("leaves a room with no products empty and freshly finished", () => {
    expect(buildPhotoPanoramaPrompt({ roomName: "Study", roomSize: null, profile: null, items: [], notes: null, photos: 1 }).prompt).toContain("Leave the room empty of furniture");
  });
});

describe("Download as a zip", () => {
  it("checks each file the standard way", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes a zip with every file named once", () => {
    const used = new Set<string>();
    expect([zipName("01 Living Room", used), zipName("01 Living Room", used), zipName("../Main/Bed", used)]).toEqual(["01 Living Room.jpg", "01 Living Room 2.jpg", "Main Bed.jpg"]);
    const zip = storeZip([
      { name: "a.jpg", data: new Uint8Array([1, 2, 3]) },
      { name: "b.jpg", data: new Uint8Array([4, 5]) },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    expect(zip.subarray(30 + 5, 30 + 5 + 3)).toEqual(Buffer.from([1, 2, 3]));
  });
});
