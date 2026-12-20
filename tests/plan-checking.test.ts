import { describe, expect, it } from "vitest";
import { planNameFromFile } from "@/lib/plans/naming";
import { readRoomName, roomNameScore, suggestRoomMatches, tidyRoomName } from "@/lib/plans/room-match";
import { describeScale, parseLength, referenceFactor, roomConfidence, scaleFromSamples, scaleTrust } from "@/lib/plans/scale";

describe("readRoomName", () => {
  it("reads the kind and number from plan labels", () => {
    expect(readRoomName("BED 2")).toMatchObject({ type: "bedroom", number: 2 });
    expect(readRoomName("Bedroom Two")).toMatchObject({ type: "bedroom", number: 2 });
    expect(readRoomName("Master Bed")).toMatchObject({ type: "main" });
    expect(readRoomName("ENS")).toMatchObject({ type: "ensuite" });
    expect(readRoomName("L'dry")).toMatchObject({ type: "laundry" });
    expect(readRoomName("Lounge")).toMatchObject({ type: "living" });
    expect(readRoomName("WIR")).toMatchObject({ type: "robe" });
  });
});

describe("roomNameScore", () => {
  it("scores the same kind and number as a strong match", () => {
    expect(roomNameScore("Bed 2", "Bedroom 2")).toBeGreaterThanOrEqual(0.9);
    expect(roomNameScore("Lounge", "Living Room")).toBeGreaterThanOrEqual(0.9);
    expect(roomNameScore("Master", "Bedroom 1")).toBeGreaterThanOrEqual(0.8);
  });
  it("scores a different number or a near kind as weak", () => {
    expect(roomNameScore("Bed 2", "Bedroom 3")).toBeLessThan(0.5);
    expect(roomNameScore("Family", "Living Room")).toBeLessThan(0.6);
    expect(roomNameScore("Kitchen", "Bedroom 2")).toBeLessThan(0.35);
  });
});

describe("suggestRoomMatches", () => {
  const project = [
    { id: "living", name: "Living Room" },
    { id: "kitchen", name: "Kitchen" },
    { id: "bed1", name: "Main Bedroom" },
    { id: "bed2", name: "Bedroom 2" },
    { id: "bed3", name: "Bedroom 3" },
  ];
  const spaces = [
    { id: "r1", name: "LOUNGE", width: 5000, depth: 4000 },
    { id: "r2", name: "Kitchen", width: 3000, depth: 3000 },
    { id: "r3", name: "Bed 1", width: 4000, depth: 3600 },
    { id: "r4", name: "Bed 2", width: 3200, depth: 3000 },
    { id: "r5", name: "Bed 3", width: 3000, depth: 3000 },
    { id: "r6", name: "Alfresco", width: 4000, depth: 3000 },
  ];
  const matches = suggestRoomMatches(spaces, project);
  const byId = Object.fromEntries(matches.map((m) => [m.planRoomId, m]));

  it("chooses the best project room for each plan room", () => {
    expect(byId.r1.roomId).toBe("living");
    expect(byId.r2.roomId).toBe("kitchen");
    expect(byId.r3.roomId).toBe("bed1");
    expect(byId.r4.roomId).toBe("bed2");
    expect(byId.r5.roomId).toBe("bed3");
  });
  it("offers to create a room for a plan room with no match", () => {
    expect(byId.r6.roomId).toBeNull();
    expect(byId.r6.createName).toBe("Alfresco");
  });
  it("lists other likely rooms as suggestions, best first", () => {
    expect(byId.r4.suggestions[0].roomId).toBe("bed2");
    expect(byId.r4.suggestions.map((s) => s.roomId)).toContain("bed3");
  });
  it("never chooses the same project room twice", () => {
    const twice = suggestRoomMatches(
      [
        { id: "a", name: "Living", width: 4000, depth: 4000 },
        { id: "b", name: "Lounge", width: 4000, depth: 4000 },
      ],
      [{ id: "living", name: "Living Room" }],
    );
    expect(twice.filter((m) => m.roomId === "living")).toHaveLength(1);
  });
  it("keeps a link the designer already made", () => {
    const kept = suggestRoomMatches([{ id: "a", name: "Bed 2", roomId: "bed3", width: 3000, depth: 3000 }], project);
    expect(kept[0].roomId).toBe("bed3");
  });
  it("uses the recorded size to tell similar rooms apart", () => {
    const sized = suggestRoomMatches(
      [{ id: "a", name: "Bedroom", width: 3000, depth: 3000 }],
      [
        { id: "big", name: "Bedroom 2", lengthMm: 4200, widthMm: 3800 },
        { id: "small", name: "Bedroom 3", lengthMm: 3000, widthMm: 3000 },
      ],
    );
    expect(sized[0].suggestions[0].roomId).toBe("small");
  });
});

describe("tidyRoomName", () => {
  it("makes plan labels into tidy room names", () => {
    expect(tidyRoomName("BED 2")).toBe("Bedroom 2");
    expect(tidyRoomName("ens")).toBe("Ensuite");
    expect(tidyRoomName("ALFRESCO")).toBe("Alfresco");
    expect(tidyRoomName("wc")).toBe("WC");
  });
});

describe("scale maths", () => {
  it("takes the middle of the printed sizes, so one misread size does not drag it", () => {
    const s = scaleFromSamples([10, 10.2, 9.9, 30]);
    expect(s?.mmPerUnit).toBeCloseTo(10, 0);
    expect(s?.agreeing).toBe(3);
    expect(s?.spread).toBeCloseTo(0.03, 2);
    expect(scaleFromSamples([])).toBeNull();
  });
  it("works out the factor from a length the designer knows", () => {
    expect(referenceFactor(4000, 4200)).toBeCloseTo(1.05);
    expect(referenceFactor(4000, 400_000)).toBeNull();
    expect(referenceFactor(10, 4200)).toBeNull();
    expect(referenceFactor(100, 4200)).toBeNull();
  });
  it("reads lengths in millimetres or metres", () => {
    expect(parseLength("4200")).toBe(4200);
    expect(parseLength("4,200 mm")).toBe(4200);
    expect(parseLength("4.2")).toBe(4200);
    expect(parseLength("4.2 m")).toBe(4200);
    expect(parseLength("420 cm")).toBe(4200);
    expect(parseLength("12")).toBe(12000);
    expect(parseLength("abc")).toBeNull();
    expect(parseLength("0")).toBeNull();
  });
  it("says where the scale came from and how far to trust it", () => {
    expect(describeScale({ source: "printed", samples: 4, spread: 0.03 }, false)).toBe("Measured from 4 printed sizes, which agree within 3%.");
    expect(describeScale({ source: "reference", samples: 0, spread: 0, referenceMm: 4200 }, true)).toBe("Set by you from a length of 4.2 m.");
    expect(scaleTrust({ source: "printed", samples: 4, spread: 0.03 }, false)).toBe("good");
    expect(scaleTrust({ source: "printed", samples: 1, spread: 0 }, false)).toBe("fair");
    expect(scaleTrust({ source: "guess", samples: 0, spread: 0 }, false)).toBe("guess");
    expect(scaleTrust(undefined, true)).toBe("good");
  });
});

describe("roomConfidence", () => {
  const base = { name: "Bedroom 2", widthMm: 3200, depthMm: 3000, areaM2: 9.6, printed: { lengthMm: 3200, widthMm: 3000 }, scaleSource: "printed" as const };
  it("is sure of a room whose drawing matches its printed size", () => {
    const r = roomConfidence(base);
    expect(r.confidence).toBeGreaterThanOrEqual(0.85);
    expect(r.needsCheck).toBe(false);
    expect(r.reasons).toEqual([]);
  });
  it("flags a room whose drawing is far from its printed size", () => {
    const r = roomConfidence({ ...base, printed: { lengthMm: 4500, widthMm: 3000 } });
    expect(r.needsCheck).toBe(true);
    expect(r.reasons[0]).toMatch(/away from the size printed/);
  });
  it("flags rooms on a guessed scale with an unusual size", () => {
    const r = roomConfidence({ ...base, printed: null, areaM2: 60, scaleSource: "guess" });
    expect(r.needsCheck).toBe(true);
    expect(r.reasons.join(" ")).toMatch(/scale is a guess/);
    expect(r.reasons.join(" ")).toMatch(/large for this kind of room/);
  });
});

describe("planNameFromFile", () => {
  it("names the plan from the level in the file name", () => {
    expect(planNameFromFile("12-Smith-St_GROUND_FLOOR.pdf")).toBe("Ground Floor");
    expect(planNameFromFile("upper level plan.png")).toBe("Upper Floor");
    expect(planNameFromFile("Level 2.pdf")).toBe("Level 2");
    expect(planNameFromFile("first-floor.jpg")).toBe("First Floor");
  });
  it("adds the page when a multi page PDF has no level in its name", () => {
    expect(planNameFromFile("floorplan.pdf", 2)).toBe("Floor Plan, Page 2");
    expect(planNameFromFile("IMG_2041.jpg")).toBe("Floor Plan");
  });
  it("uses a tidy file name when it is a real name", () => {
    expect(planNameFromFile("granny-flat.pdf")).toBe("Granny Flat");
  });
});
