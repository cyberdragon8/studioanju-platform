import { describe, expect, it } from "vitest";
import { buildRenderPrompt } from "@/lib/renders/prompt";
import {
  addSuggestion,
  baseKindOf,
  clampSplit,
  cleanWords,
  compareChoices,
  composerProblems,
  composerToRequest,
  defaultComposer,
  directionLines,
  downloadName,
  estimate,
  includedProducts,
  MAX_PRODUCT_PICTURES,
  progressFor,
  refinePrefill,
  startOf,
  toggleExcluded,
  versionNumbers,
  type CompareRender,
  type ComposerState,
  type StudioProduct,
} from "@/lib/renders/studio";

const product = (key: string, extra: Partial<StudioProduct> = {}): StudioProduct => ({ key, slotId: key, variantId: `v-${key}`, productId: `p-${key}`, label: key, name: `${key} Product`, supplierName: "Supplier", quantity: 1, hasPicture: true, thumb: null, ...extra });
const composer = (patch: Partial<ComposerState> = {}): ComposerState => ({ ...defaultComposer("room-1", ["Warm", "Oak"]), ...patch });

describe("composer state to render request", () => {
  it("maps each starting point to the request the server checks", () => {
    expect(composerToRequest(composer())?.base).toEqual({ kind: "none" });
    expect(composerToRequest(composer({ start: "site", startId: "s1" }))?.base).toEqual({ kind: "site", photoId: "s1" });
    expect(composerToRequest(composer({ start: "photo", startId: "i1" }))?.base).toEqual({ kind: "photo", itemId: "i1" });
    expect(composerToRequest(composer({ start: "view", startId: "r1" }))?.base).toEqual({ kind: "savedView", renderId: "r1" });
    expect(composerToRequest(composer({ start: "plan", startId: "f1" }))?.base).toEqual({ kind: "plan", planId: "f1" });
    expect(composerToRequest(composer({ start: "inspiration", startId: "i2" }))?.base).toEqual({ kind: "inspiration", itemId: "i2" });
    expect(composerToRequest(composer({ start: "render", startId: "r2" }))?.base).toEqual({ kind: "render", renderId: "r2" });
  });

  it("waits for a picture when the starting point needs one", () => {
    expect(composerToRequest(composer({ start: "site", startId: null }))).toBeNull();
    expect(composerToRequest(composer({ roomId: "" }))).toBeNull();
  });

  it("carries the options, trims notes, cleans style words and keeps variations between 1 and 4", () => {
    const request = composerToRequest(composer({ aspect: "portrait", light: "golden", camera: "corner", variations: 9, notes: "  Evening light.  ", styleWords: [" Warm ", "warm", "Linen"], excluded: ["a", "a"], extras: ["v1", "v1", "v2"] }))!;
    expect(request.roomId).toBe("room-1");
    expect(request.notes).toBe("Evening light.");
    expect(request.variations).toBe(4);
    expect(request.settings).toEqual({ aspect: "portrait", light: "golden", camera: "corner", styleWords: ["Warm", "Linen"], excluded: ["a"], extras: ["v1", "v2"] });
    expect(composerToRequest(composer({ variations: 0 }))!.variations).toBe(1);
  });

  it("lists what stops a render, in order", () => {
    expect(composerProblems(composer({ roomId: "", start: "plan", startId: null, notes: "x".repeat(1001) }), 0)).toEqual(["Choose a room", "Choose a floor plan to start from", "Include at least one product", "Keep the notes under 1,000 characters"]);
    expect(composerProblems(composer(), 2)).toEqual([]);
  });

  it("starts from the style profile's words and a description", () => {
    const state = defaultComposer("room-2", ["Coastal", "coastal", "Rattan"]);
    expect(state).toMatchObject({ roomId: "room-2", start: "none", startId: null, styleWords: ["Coastal", "Rattan"], aspect: "landscape", light: "midday", camera: "eye", variations: 1 });
  });

  it("adds a suggestion to the notes once, as its own sentence", () => {
    expect(addSuggestion("", "Evening light")).toBe("Evening light.");
    expect(addSuggestion("Keep the rug", "Fireplace lit")).toBe("Keep the rug. Fireplace lit.");
    expect(addSuggestion("Fireplace lit.", "fireplace lit")).toBe("Fireplace lit.");
  });

  it("caps and tidies style words", () => {
    expect(cleanWords(["  a  b ", "A B", ...Array.from({ length: 20 }, (_, i) => `w${i}`)])).toHaveLength(12);
    expect(cleanWords(["  a  b "])).toEqual(["a b"]);
  });
});

describe("product include and exclude", () => {
  const room = [product("Sofa"), product("Rug", { hasPicture: false }), product("Lamp", { quantity: 2 })];

  it("includes every room item until one is left out, then the added products", () => {
    const all = includedProducts(room, [], [product("Stool", { slotId: null, key: "v-stool", variantId: "v-stool" })]);
    expect(all.map((p) => p.label)).toEqual(["Sofa", "Rug", "Lamp", "Stool"]);
    expect(includedProducts(room, ["Rug"], []).map((p) => p.label)).toEqual(["Sofa", "Lamp"]);
  });

  it("toggles an item in and out", () => {
    expect(toggleExcluded([], "Rug")).toEqual(["Rug"]);
    expect(toggleExcluded(["Rug", "Sofa"], "Rug")).toEqual(["Sofa"]);
  });

  it("never sends the same product twice", () => {
    const again = product("Sofa again", { slotId: null, variantId: "v-Sofa" });
    expect(includedProducts(room, [], [again])).toHaveLength(3);
  });

  it("sends stored pictures only, and at most twelve", () => {
    expect(includedProducts(room, [], []).map((p) => p.sendsPicture)).toEqual([true, false, true]);
    const many = Array.from({ length: MAX_PRODUCT_PICTURES + 3 }, (_, i) => product(`Item ${i}`));
    const sent = includedProducts(many, [], []).filter((p) => p.sendsPicture);
    expect(sent).toHaveLength(MAX_PRODUCT_PICTURES);
  });
});

describe("refine prefill", () => {
  it("starts from the render with its notes and choices, as one render", () => {
    const state = refinePrefill({ id: "r9", roomId: "room-1", notes: "Fireplace lit.", settings: { start: "site", startId: "s1", aspect: "wide", light: "evening", camera: "corner", styleWords: ["Moody"], excluded: ["Rug"], extras: ["v-x"], variations: 3, variation: 2 } });
    expect(state).toEqual({ roomId: "room-1", start: "render", startId: "r9", styleWords: ["Moody"], excluded: ["Rug"], extras: ["v-x"], aspect: "wide", light: "evening", camera: "corner", variations: 1, notes: "Fireplace lit." });
    expect(composerToRequest(state)?.base).toEqual({ kind: "render", renderId: "r9" });
  });

  it("falls back to the room's style words and defaults for older renders", () => {
    const state = refinePrefill({ id: "r1", roomId: "room-1", notes: null, settings: null }, ["Calm"]);
    expect(state).toMatchObject({ start: "render", startId: "r1", styleWords: ["Calm"], excluded: [], extras: [], aspect: "landscape", light: "midday", camera: "eye", notes: "" });
  });
});

describe("compare", () => {
  const r = (id: string, version: number, patch: Partial<CompareRender> = {}): CompareRender => ({ id, roomId: "room-1", status: "ready", hasBase: false, start: "none", version, ...patch });

  it("offers the starting picture first, then other finished versions of the room, newest first", () => {
    const render = r("b", 2, { hasBase: true, start: "site" });
    const choices = compareChoices(render, [render, r("a", 1), r("c", 3), r("d", 4, { status: "generating" }), r("e", 5, { roomId: "room-2" })]);
    expect(choices.map((c) => c.label)).toEqual(["Starting Site Photo", "Version 3", "Version 1"]);
    expect(choices[0]).toMatchObject({ kind: "start", renderId: "b" });
    expect(choices[1]).toMatchObject({ kind: "version", renderId: "c" });
  });

  it("calls the picture before a change Before This Version, and skips a missing start", () => {
    expect(compareChoices(r("x", 2, { hasBase: true, start: "render" }), [])[0].label).toBe("Before This Version");
    expect(compareChoices(r("y", 1), [])).toEqual([]);
  });

  it("keeps the slider inside the picture", () => {
    expect(clampSplit(-5)).toBe(0);
    expect(clampSplit(42.6)).toBe(43);
    expect(clampSplit(140)).toBe(100);
  });
});

describe("render studio wording and sums", () => {
  it("numbers versions per room, oldest first", () => {
    const v = versionNumbers([
      { id: "new", roomId: "a", createdAt: "2026-12-21T03:00:00Z" },
      { id: "old", roomId: "a", createdAt: "2026-12-20T03:00:00Z" },
      { id: "other", roomId: "b", createdAt: "2026-12-21T04:00:00Z" },
    ]);
    expect([v.get("old"), v.get("new"), v.get("other")]).toEqual([1, 2, 1]);
  });

  it("estimates time and cost", () => {
    expect(estimate(1).text).toBe("1 render, about a minute, about US$0.25");
    expect(estimate(4).text).toBe("4 renders, about 1 to 2 minutes, about US$1.00");
  });

  it("moves the progress bar without ever finishing it", () => {
    const start = new Date("2026-12-21T00:00:00Z");
    expect(progressFor(start, start.getTime())).toBe(3);
    expect(progressFor(start, start.getTime() + 60_000)).toBeGreaterThan(50);
    expect(progressFor(start, start.getTime() + 3_600_000)).toBe(95);
  });

  it("knows the start of older renders and keeps the old start kinds", () => {
    expect(startOf({ settings: null, baseKind: "photo", editOfPathname: null })).toBe("site");
    expect(startOf({ settings: null, baseKind: "view", editOfPathname: "x" })).toBe("render");
    expect(baseKindOf("plan")).toBe("view");
    expect(baseKindOf("inspiration")).toBe("none");
    expect(baseKindOf("site")).toBe("photo");
  });

  it("names downloads by room and version", () => {
    expect(downloadName("Living Room", 3, "image/png")).toBe("Living-Room-Render-Version-3.png");
    expect(downloadName("Bed 2", 1, "image/jpeg")).toBe("Bed-2-Render-Version-1.jpg");
  });
});

describe("render instruction from the studio", () => {
  const item = { slot: "Sofa", quantity: 1, productName: "Ashley Sofa", materials: null, colour: null, sizeText: null, hasImage: true };

  it("adds style words, light, camera and shape, and keeps the camera of a photo", () => {
    const lines = directionLines({ start: "site", light: "golden", camera: "corner", aspect: "portrait", styleWords: ["Warm", "Oak"] });
    expect(lines).toEqual([
      "Style words: Warm, Oak.",
      expect.stringContaining("golden hour"),
      "Camera: keep the camera position and framing of image 1.",
      "Frame the picture as a portrait 4:5 photograph.",
    ]);
    expect(directionLines({ start: "none", light: "midday", camera: "detail", aspect: "wide", styleWords: [] })[1]).toContain("close, styled detail shot");
  });

  it("starts from a floor plan, an inspiration picture or an earlier render", () => {
    const plan = buildRenderPrompt({ roomName: "Living Room", roomSize: null, baseKind: "plan", profile: null, items: [item], notes: null });
    expect(plan.imageOrder).toEqual(["The floor plan", "Sofa: Ashley Sofa"]);
    expect(plan.prompt).toContain("Find the living room on this plan");
    const inspiration = buildRenderPrompt({ roomName: "Bedroom", roomSize: null, baseKind: "inspiration", profile: null, items: [item], notes: null });
    expect(inspiration.prompt).toContain("Do not copy its room, its layout or any of its furniture");
    const refine = buildRenderPrompt({ roomName: "Study", roomSize: null, baseKind: "render", profile: null, items: [item], notes: "Fireplace lit." });
    expect(refine.prompt).toContain("Image 1 is an earlier render of this study");
    expect(refine.prompt).toContain("Keep the walls, floor and ceiling as they are in the earlier render.");
  });

  it("puts the studio's direction before the style line, and keeps the old line without it", () => {
    const withDirection = buildRenderPrompt({ roomName: "Hall", roomSize: null, baseKind: "none", profile: null, items: [item], notes: null, direction: directionLines({ start: "none", light: "evening", camera: "eye", aspect: "square", styleWords: ["Moody"] }) }).prompt;
    expect(withDirection).toContain("Style words: Moody.");
    expect(withDirection).toContain("Frame the picture as a square 1:1 photograph.");
    expect(withDirection).not.toContain("eye level, natural daylight");
    expect(buildRenderPrompt({ roomName: "Hall", roomSize: null, baseKind: "none", profile: null, items: [item], notes: null }).prompt).toContain("eye level, natural daylight");
  });
});
