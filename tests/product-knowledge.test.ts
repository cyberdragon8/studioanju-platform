import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { PgDialect } from "drizzle-orm/pg-core";
import { backfillOrder, estimateCostUsd, mayContinue, nextBatchSize, nightlyLimits, priorityTier, profileNeed, usageCostUsd } from "@/lib/catalogue/knowledge-plan";
import { matchWhere } from "@/lib/catalogue/match";
import { averageVector, cosineSimilarity, familiesFromWords, fuseRanks, matchLimits, matchReason, traitsFromAnalysis, traitsFromLook, traitsFromProfile } from "@/lib/catalogue/match-rank";
import { clipWords, colourFamily, lookFromProfile, normaliseProfile, parseStoredProfile, pickPictures, PROFILE_VERSION, profileColumns, profileSchema, profileText, scaleFrom, wholeSummary, type RawProfile } from "@/lib/catalogue/profile";

const raw = (extra: Partial<RawProfile> = {}): RawProfile => ({
  productType: "Sofa",
  isSwatchOrSample: false,
  subType: " Curved Three Seater Sofa ",
  styles: [
    { tag: "Organic Modern", weight: 0.6 },
    { tag: "japandi", weight: 0.9 },
    { tag: "organic modern", weight: 0.2 },
  ],
  palette: [
    { hex: "#EFE9DF", name: "Ivory", share: 0.8 },
    { hex: "b98a5e", name: "Natural Oak", share: 0.2 },
    { hex: "not a colour", name: "Mystery", share: 0.5 },
  ],
  primaryMaterial: "Boucle",
  secondaryMaterials: ["oak", "Boucle", "foam"],
  finishes: ["natural oil"],
  upholstery: { type: "fixed", fabric: "Boucle", texture: "nubby" },
  base: "Plinth base",
  silhouette: ["curved arms", "low slung"],
  shape: "Organic",
  rooms: ["living", "spaceship"],
  indoorOutdoor: "indoor",
  comfort: 0.85,
  formality: 1.4,
  era: ["mid century"],
  care: [],
  sustainability: ["FSC certified timber frame"],
  features: ["removable covers"],
  summary: "  A low curved sofa in ivory boucle on a plinth base.   It softens a room. ",
  ...extra,
});
const size = { widthMm: 2400, depthMm: 1000, heightMm: 720, pictures: 3 };

describe("product profile", () => {
  it("parses the model's answer with the schema", () => {
    expect(profileSchema.safeParse(raw()).success).toBe(true);
    expect(profileSchema.safeParse({ ...raw(), styles: "japandi" }).success).toBe(false);
  });

  it("tidies every field into what is stored", () => {
    const p = normaliseProfile(raw(), size);
    expect(p.version).toBe(PROFILE_VERSION);
    expect(p.productType).toBe("sofa");
    expect(p.category).toBe("living");
    expect(p.subType).toBe("curved three seater sofa");
    expect(p.styles).toEqual([
      { tag: "japandi", weight: 0.9 },
      { tag: "organic modern", weight: 0.6 },
    ]);
    expect(p.palette.map((c) => [c.hex, c.family])).toEqual([
      ["#efe9df", "cream"],
      ["#b98a5e", "brown"],
    ]);
    expect(p.primaryMaterial).toBe("boucle");
    expect(p.secondaryMaterials).toEqual(["oak", "foam"]);
    expect(p.upholstery).toEqual({ type: "fixed", fabric: "boucle", texture: "nubby" });
    expect(p.shape).toBe("organic");
    expect(p.rooms).toEqual(["living"]);
    expect(p.formality).toBe(1);
    expect(p.comfort).toBe(0.85);
    expect(p.scale).toBe("standard");
    expect(p.summary).toBe("A low curved sofa in ivory boucle on a plinth base. It softens a room.");
    expect(p.pictures).toBe(3);
  });

  it("never proposes a swatch and sends unknown kinds to other", () => {
    expect(normaliseProfile(raw({ isSwatchOrSample: true }), size)).toMatchObject({ productType: "swatch_or_sample", placeable: false });
    expect(normaliseProfile(raw({ productType: "hovercraft" }), size)).toMatchObject({ productType: "other", category: "other", placeable: false });
  });

  it("drops upholstery for pieces with none and comfort when it does not apply", () => {
    const p = normaliseProfile(raw({ upholstery: { type: "none", fabric: "", texture: "" }, comfort: -1 }), size);
    expect(p.upholstery).toBeNull();
    expect(p.comfort).toBeNull();
  });

  it("reads colour families from hex", () => {
    expect(colourFamily("#ffffff")).toBe("white");
    expect(colourFamily("#111111")).toBe("black");
    expect(colourFamily("#808080")).toBe("grey");
    expect(colourFamily("#d8c3a5")).toBe("beige");
    expect(colourFamily("#6b4226")).toBe("brown");
    expect(colourFamily("#2f5d3a")).toBe("green");
    expect(colourFamily("#1f3a6e")).toBe("blue");
    expect(colourFamily("#c2a14d", "brushed brass")).toBe("metallic");
  });

  it("works out scale from width for the kind of piece", () => {
    expect(scaleFrom("sofa", { widthMm: 1600, depthMm: null, heightMm: null })).toBe("petite");
    expect(scaleFrom("sofa", { widthMm: 3200, depthMm: null, heightMm: null })).toBe("oversized");
    expect(scaleFrom("vase", { widthMm: 300, depthMm: null, heightMm: null })).toBeNull();
    expect(scaleFrom("sofa", { widthMm: null, depthMm: null, heightMm: null })).toBeNull();
  });

  it("keeps filter columns, legacy look fields and the look text in step", () => {
    const p = normaliseProfile(raw(), size);
    expect(profileColumns(p)).toEqual({ category: "living", subType: "curved three seater sofa", primaryMaterial: "boucle", colourFamily: "cream", styleTags: ["japandi", "organic modern"] });
    expect(lookFromProfile(p).materials).toEqual(["boucle", "oak", "foam"]);
    const text = profileText(p, "Cloud Sofa");
    expect(text.split("\n")[0]).toBe("Cloud Sofa");
    expect(text).toContain("Colours: ivory (cream)");
    expect(text).toContain("Shape: organic, curved arms, low slung");
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });

  it("treats a stored profile of the wrong shape as missing", () => {
    expect(parseStoredProfile(normaliseProfile(raw(), size))).not.toBeNull();
    expect(parseStoredProfile({ version: 1 })).toBeNull();
    expect(parseStoredProfile(null)).toBeNull();
  });

  it("picks the main picture first, then the larger gallery pictures, skipping chips and repeats", () => {
    const picked = pickPictures(
      [
        { pathname: "g1", bytes: 40_000 },
        { pathname: "main", bytes: 90_000, main: true },
        { pathname: "chip", bytes: 2_000 },
        { pathname: "g2", bytes: 300_000 },
        { pathname: "g2-copy", bytes: 300_000 },
        { pathname: "g3", bytes: 120_000 },
      ],
      3,
    );
    expect(picked.map((p) => p.pathname)).toEqual(["main", "g2", "g3"]);
  });
});

describe("fusion ranking", () => {
  it("rewards products near the top of more than one list", () => {
    const fused = fuseRanks([
      { signal: "image", ids: ["a", "b", "c"] },
      { signal: "text", ids: ["b", "d", "a"] },
      { signal: "keyword", ids: ["e"] },
    ], { weights: { image: 1, text: 1 } });
    expect(fused.map((f) => f.id).slice(0, 2)).toEqual(["b", "a"]);
    expect(fused.find((f) => f.id === "b")!.ranks).toEqual({ image: 2, text: 1 });
  });

  it("follows the weights and the boost", () => {
    const lists = [
      { signal: "image" as const, ids: ["pic"] },
      { signal: "text" as const, ids: ["words"] },
    ];
    expect(fuseRanks(lists)[0].id).toBe("pic");
    expect(fuseRanks(lists, { weights: { image: 0.5 } })[0].id).toBe("words");
    expect(fuseRanks(lists, { boost: (id) => (id === "words" ? 2.5 : 1) })[0].id).toBe("words");
  });

  it("is stable for ties and ignores repeats in a list", () => {
    const fused = fuseRanks([
      { signal: "text", ids: ["y", "y", "x"] },
      { signal: "keyword", ids: ["x", "y"] },
    ]);
    expect(fused.find((f) => f.id === "y")!.ranks.text).toBe(1);
    expect(fuseRanks([{ signal: "text", ids: ["b"] }, { signal: "image", ids: [] }])).toHaveLength(1);
  });

  it("averages picture vectors to length one", () => {
    const avg = averageVector([
      [2, 0],
      [0, 3],
    ])!;
    expect(Math.hypot(...avg)).toBeCloseTo(1);
    expect(cosineSimilarity(avg, [1, 1])).toBeCloseTo(1);
    expect(averageVector([])).toBeNull();
  });
});

describe("match reasons", () => {
  const sofa = traitsFromProfile(normaliseProfile(raw(), size), "Cloud Sofa");

  it("names what is shared, materials first", () => {
    const other = traitsFromLook({ name: "Mona Sofa", productType: "sofa", colour: "Ivory", materials: "Boucle, oak", styleTags: ["japandi"], lookDescription: "A sofa with curved arms on a plinth." });
    expect(matchReason(sofa, other, { image: 3 })).toBe("Same boucle and oak");
  });

  it("falls back to colour and style, then to which list found it", () => {
    const plain = traitsFromLook({ name: "Arlo", productType: "sofa", colour: "cream", materials: null, styleTags: ["japandi"], lookDescription: null });
    expect(matchReason(sofa, plain, { text: 2 })).toBe("Same cream tones and japandi style");
    const unrelated = traitsFromLook({ name: "Lamp", productType: "table_lamp", colour: null, materials: null, styleTags: [], lookDescription: null });
    expect(matchReason(sofa, unrelated, { image: 4 })).toBe("Very close to the picture in shape and colour");
    expect(matchReason(null, unrelated, { text: 1 })).toBe("A similar look and feel");
    expect(matchReason(null, unrelated, { keyword: 1 })).toBe("Matches the words");
  });

  it("reads an inspiration image's analysis", () => {
    const inspo = traitsFromAnalysis({ description: "A living room with a curved boucle sofa with curved arms.", styleTags: ["Japandi"], palette: [{ hex: "#efe9df", name: "ivory" }], materials: ["boucle"] });
    expect(inspo.colourFamilies).toEqual(["cream"]);
    expect(matchReason(inspo, sofa, { image: 1 })).toBe("Same boucle and curved arms");
    expect(familiesFromWords("Oatmeal linen with charcoal piping")).toEqual(["beige", "grey"]);
  });
});

describe("match filters", () => {
  const dialect = new PgDialect();
  const compiled = (input: Parameters<typeof matchWhere>[1], profiled = true) => dialect.sqlToQuery(matchWhere("studio-1", input, profiled));

  it("keeps the lower of the budget and the price filter, and the room's longest wall", () => {
    expect(matchLimits({ maxCents: 300000, budgetCents: 250000, room: { lengthMm: 4200, widthMm: 3600 } })).toEqual({ maxCents: 250000, longestMm: 4200 });
    expect(matchLimits({})).toEqual({ maxCents: null, longestMm: null });
  });

  it("puts every filter in the query", () => {
    const q = compiled({
      filters: { productTypes: ["sofa"], colourFamily: "cream", material: "boucle", category: "living", inStock: true, placeableOnly: true, excludeIds: ["p1"], styleTag: "Japandi" },
      budget: { maxCents: 250000 },
      roomSize: { lengthMm: 4200, widthMm: 3600, heightMm: null },
    });
    expect(q.sql).toContain('"products"."product_type" in');
    expect(q.sql).toContain("k.colour_family =");
    expect(q.sql).toContain("k.primary_material ilike");
    expect(q.sql).toContain("k.category =");
    expect(q.sql).toContain("v.available");
    expect(q.sql).toContain('"products"."placeable" =');
    expect(q.sql).toContain("not in");
    expect(q.params).toEqual(expect.arrayContaining(["studio-1", "sofa", "cream", "%boucle%", "living", "p1", "japandi", 250000, 4200]));
  });

  it("uses the supplier's words for colour and material before products are profiled, and skips profile only filters", () => {
    const q = compiled({ filters: { colourFamily: "green", material: "rattan", category: "outdoor" } }, false);
    expect(q.sql).toContain('"products"."colour" ilike');
    expect(q.sql).not.toContain("product_knowledge");
    expect(q.params).not.toContain("outdoor");
  });
});

describe("backfill priority and cost guard", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  it("puts products on a project first, then the newest, then the rest", () => {
    const rows = [
      { id: "old", inProject: false, createdAt: "2025-01-01" },
      { id: "new-b", inProject: false, createdAt: "2026-12-15" },
      { id: "project", inProject: true, createdAt: "2024-05-01" },
      { id: "new-a", inProject: false, createdAt: "2026-12-18" },
    ];
    expect(backfillOrder(rows, now).map((r) => r.id)).toEqual(["project", "new-a", "new-b", "old"]);
    expect(priorityTier({ inProject: false, createdAt: "2026-11-01" }, now)).toBe("rest");
  });

  it("says why a product needs profiling", () => {
    const base = { profileVersion: PROFILE_VERSION, fingerprint: "a", currentFingerprint: "a", hasPicture: true, imageEmbedded: true };
    expect(profileNeed({ ...base, profileVersion: null }, PROFILE_VERSION)).toBe("new");
    expect(profileNeed({ ...base, profileVersion: PROFILE_VERSION - 1 }, PROFILE_VERSION)).toBe("outdated");
    expect(profileNeed({ ...base, currentFingerprint: "b" }, PROFILE_VERSION)).toBe("changed");
    expect(profileNeed({ ...base, imageEmbedded: false }, PROFILE_VERSION)).toBe("picture");
    expect(profileNeed(base, PROFILE_VERSION)).toBeNull();
  });

  it("estimates about a dollar and a bit per thousand products", () => {
    const per1000 = estimateCostUsd(1000);
    expect(per1000).toBeGreaterThan(0.8);
    expect(per1000).toBeLessThan(2);
    expect(usageCostUsd({ profileInputTokens: 1e6, profileOutputTokens: 0, pictureTokens: 0, textTokens: 0 })).toBeCloseTo(0.1);
  });

  it("stops at the product cap, the budget or the batch cap", () => {
    const limits = { maxProducts: 100, budgetUsd: 1, batchSize: 25 };
    expect(mayContinue({ tried: 0, done: 0, spentUsd: 0, batches: 0 }, limits)).toBe(true);
    expect(mayContinue({ tried: 100, done: 100, spentUsd: 0.1, batches: 4 }, limits)).toBe(false);
    expect(mayContinue({ tried: 50, done: 50, spentUsd: 0.99, batches: 2 }, limits)).toBe(false);
    expect(mayContinue({ tried: 0, done: 0, spentUsd: 0, batches: 800 }, limits)).toBe(false);
    // Failures count at half weight, so a night of failures still ends.
    expect(mayContinue({ tried: 200, done: 0, spentUsd: 0, batches: 8 }, limits)).toBe(false);
    expect(nextBatchSize({ tried: 90, done: 90, spentUsd: 0, batches: 4 }, limits)).toBe(10);
  });

  it("reads the nightly limits from the environment, with safe defaults and ceilings", () => {
    expect(nightlyLimits({})).toEqual({ maxProducts: 3000, budgetUsd: 5, batchSize: 25 });
    expect(nightlyLimits({ KNOWLEDGE_NIGHTLY_MAX: "500", KNOWLEDGE_NIGHTLY_BUDGET_USD: "2.5" })).toMatchObject({ maxProducts: 500, budgetUsd: 2.5 });
    expect(nightlyLimits({ KNOWLEDGE_NIGHTLY_MAX: "999999", KNOWLEDGE_NIGHTLY_BUDGET_USD: "nope" })).toMatchObject({ maxProducts: 20000, budgetUsd: 5 });
  });
});

describe("profile text lengths", () => {
  it("cuts long text after a whole word, never on a joining word", () => {
    expect(clipWords("rounded plinth base on timber ball feet with black slatted detail", 60)).toBe("rounded plinth base on timber ball feet with black slatted");
    expect(clipWords("oak legs with a brass cap", 18)).toBe("oak legs");
    expect(clipWords("short", 60)).toBe("short");
    expect(clipWords("averyveryverylongword", 5)).toBe("avery");
  });

  it("keeps a whole base in a new profile", () => {
    const base = "rounded plinth base on timber ball feet with black slatted detail";
    expect(normaliseProfile(raw({ base }), { widthMm: null, depthMm: null, heightMm: null, pictures: 1 }).base).toBe(base);
  });

  it("ends a stored summary that was cut on its last whole sentence", () => {
    const cut = `${"A low sofa. ".repeat(41)}Soft and wi`.slice(0, 500);
    expect(cut.length).toBe(500);
    expect(wholeSummary(cut).endsWith("sofa.")).toBe(true);
    expect(wholeSummary("A low sofa.")).toBe("A low sofa.");
  });
});
