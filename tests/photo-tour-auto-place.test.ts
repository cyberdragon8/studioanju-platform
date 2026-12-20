import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const placeFurnitureForStudio = vi.fn();
vi.mock("@/lib/plans/auto-place", () => ({ placeFurnitureForStudio: (...args: unknown[]) => placeFurnitureForStudio(...args) }));

import { AUTO_PLACE_AVAILABLE, placeAutomatically } from "@/lib/tour/auto-place";
import { autoPlaceOutcome } from "@/lib/tour/auto-place-note";
import { buildSteps, readinessChecks, type ReadinessInput } from "@/lib/tour/readiness";

const input: ReadinessInput = {
  projectId: "p1",
  plan: { id: "plan1", status: "ready", hasSource: true, hasGeometry: true, spaces: 3, matched: 3 },
  rooms: { total: 3, sized: 3 },
  products: { rooms: 3, withProducts: 3 },
  furniture: { chosen: 5, placed: 1, autoPlace: AUTO_PLACE_AVAILABLE },
  style: { rooms: 3, styled: 3, projectStyle: false },
  sitePhotos: { photos: 0, rooms: 0 },
  tour: { rooms: 0, ready: 0, creating: 0 },
};

describe("placing furniture for the photo tour", () => {
  beforeEach(() => placeFurnitureForStudio.mockReset());

  it("is switched on now Floor Plans places furniture", () => {
    expect(AUTO_PLACE_AVAILABLE).toBe(true);
  });

  it("offers Place Furniture Automatically on the check itself, and runs it as a job step", () => {
    const check = readinessChecks(input).find((c) => c.key === "furniture")!;
    expect(check.actions[0]).toEqual({ kind: "place_furniture", label: "Place Furniture Automatically" });
    expect(buildSteps(input, "plan").find((s) => s.key === "place_furniture")?.state).toBe("waiting");
  });

  it("asks Floor Plans to place every room on the tour's own plan, as the person who made the tour", async () => {
    placeFurnitureForStudio.mockResolvedValue({ ok: true, placed: 4, plans: [] });
    expect(await placeAutomatically("s1", "p1", { planId: "plan1", userId: "u1" })).toEqual({ placed: 4, note: "4 pieces placed" });
    expect(placeFurnitureForStudio).toHaveBeenCalledWith("s1", "p1", null, { planId: "plan1", userId: "u1" });
  });

  it("goes on without placing when Floor Plans cannot place anything", async () => {
    placeFurnitureForStudio.mockResolvedValue({ ok: false, formError: "No linked room has chosen products to place yet." });
    const outcome = await placeAutomatically("s1", "p1", { planId: null });
    expect(outcome.placed).toBe(0);
    expect(outcome.note).toBe("Nothing placed: No linked room has chosen products to place yet. Pieces are set out the way a designer would.");
    expect(placeFurnitureForStudio).toHaveBeenCalledWith("s1", "p1", null, { planId: undefined, userId: null });
  });

  it("words the timeline note for one piece and for none", () => {
    expect(autoPlaceOutcome({ ok: true, placed: 1 }).note).toBe("1 piece placed");
    expect(autoPlaceOutcome({ ok: true, placed: 0 }).note).toBe("Everything was already placed");
  });
});
