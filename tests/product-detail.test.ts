import { describe, expect, it } from "vitest";
import { aboutGroups, choiceOf, dimensionsText, leadTimeText, optionAxes, pickVariant, pricePoints, priceSpread, priceView, profileRows, scaleNote, sparkline, updatedText, whenText, type DetailVariant } from "@/lib/catalogue/product-detail";
import type { ProductProfile } from "@/lib/catalogue/profile";
import { POA_LABEL } from "@/lib/pricing/poa";

const profile = (over: Partial<ProductProfile> = {}): ProductProfile => ({
  version: 1,
  productType: "sofa",
  category: "living",
  subType: "curved three seater sofa",
  placeable: true,
  styles: [
    { tag: "organic modern", weight: 0.9 },
    { tag: "japandi", weight: 0.6 },
  ],
  palette: [
    { hex: "#E8DFD0", name: "warm oat", family: "cream", share: 0.7 },
    { hex: "bad", name: "broken", family: "multi", share: 0.1 },
  ],
  primaryMaterial: "boucle",
  secondaryMaterials: ["oak"],
  finishes: [],
  upholstery: { type: "fixed", fabric: "boucle", texture: "nubby" },
  base: "plinth base",
  silhouette: ["curved arms", "low slung"],
  shape: "organic",
  scale: "generous",
  rooms: ["living"],
  indoorOutdoor: "indoor",
  comfort: 0.8,
  formality: 0.2,
  era: ["mid century"],
  care: [],
  sustainability: [],
  features: [],
  summary: "A soft curved sofa.",
  pictures: 3,
  ...over,
});

describe("About This Piece rows", () => {
  it("maps a full profile to labelled rows in order", () => {
    const rows = profileRows(profile());
    expect(rows.map((r) => r.label)).toEqual(["Category", "Style", "Palette", "Materials", "Upholstery", "Base and Legs", "Shape", "Scale", "Best In", "Indoor or Outdoor", "Feel", "Influence"]);
    expect(rows.find((r) => r.key === "category")).toMatchObject({ kind: "text", text: "Living, Curved Three Seater Sofa" });
    expect(rows.find((r) => r.key === "style")).toMatchObject({ kind: "chips", chips: ["Organic Modern", "Japandi"] });
    expect(rows.find((r) => r.key === "palette")).toMatchObject({ kind: "swatches", swatches: [{ hex: "#e8dfd0", name: "Warm Oat" }] });
    expect(rows.find((r) => r.key === "materials")).toMatchObject({ text: "Boucle and oak" });
    expect(rows.find((r) => r.key === "feel")).toMatchObject({ text: "Relaxed and casual" });
  });

  it("hides empty rows", () => {
    const rows = profileRows(profile({ styles: [], palette: [{ hex: "nope", name: "x", family: "multi", share: 1 }], finishes: [], upholstery: { type: "none", fabric: null, texture: null }, base: "  ", shape: null, silhouette: [], scale: null, rooms: [], formality: -1, era: [], care: [], sustainability: [] }));
    const keys = rows.map((r) => r.key);
    for (const hidden of ["style", "palette", "finishes", "upholstery", "base", "shape", "scale", "rooms", "feel", "era", "care", "sustainability"]) expect(keys).not.toContain(hidden);
    expect(keys).toEqual(["category", "materials", "indoor"]);
  });

  it("shows care and sustainability when stated, and nothing without a profile", () => {
    const rows = profileRows(profile({ care: ["removable covers", "wipe clean"], sustainability: ["FSC certified timber"], indoorOutdoor: "both" }));
    expect(rows.find((r) => r.key === "care")).toMatchObject({ text: "Removable covers and wipe clean" });
    expect(rows.find((r) => r.key === "indoor")).toMatchObject({ text: "Indoor and outdoor" });
    expect(profileRows(null)).toEqual([]);
  });
});

const v = (id: string, name: string, retailCents: number | null, available = true, costCents: number | null = null): DetailVariant => ({ id, name, sku: `SKU-${id}`, available, retailCents, costCents });

describe("Option choice and price", () => {
  const variants = [v("a", "2 Seater / Oatmeal", 250000), v("b", "2 Seater / Charcoal", 260000), v("c", "3 Seater / Oatmeal", 320000), v("d", "3 Seater / Charcoal", 330000, false)];

  it("splits option names into labelled columns", () => {
    expect(optionAxes(variants)).toEqual([
      { label: "Size", values: ["2 Seater", "3 Seater"] },
      { label: "Colour", values: ["Oatmeal", "Charcoal"] },
    ]);
    expect(optionAxes([v("a", "Standard", 100)])).toEqual([]);
    expect(optionAxes([v("a", "Natural Oak", 100), v("b", "Black Ash", 100)])).toEqual([{ label: "Finish", values: ["Natural Oak", "Black Ash"] }]);
  });

  it("picks the option for the chosen values, and its price", () => {
    const axes = optionAxes(variants);
    const picked = pickVariant(variants, axes, { Size: "3 Seater", Colour: "Oatmeal" }, "Size");
    expect(picked?.id).toBe("c");
    expect(priceView(picked!).client).toBe("$3,200");
    expect(choiceOf(picked!, axes)).toEqual({ Size: "3 Seater", Colour: "Oatmeal" });
  });

  it("keeps the value just clicked when the exact pair does not exist", () => {
    const partial = [v("a", "2 Seater / Oatmeal", 100), v("b", "3 Seater / Charcoal", 200)];
    const axes = optionAxes(partial);
    expect(pickVariant(partial, axes, { Size: "2 Seater", Colour: "Charcoal" }, "Colour")?.id).toBe("b");
    expect(pickVariant(partial, axes, { Size: "2 Seater", Colour: "Charcoal" }, "Size")?.id).toBe("a");
  });

  it("works out cost and margin, and hides them when unknown", () => {
    expect(priceView(v("a", "x", 100000, true, 60000))).toEqual({ client: "$1,000", poa: false, cost: "$600", margin: "$400 (40%)" });
    expect(priceView(v("a", "x", 100000))).toMatchObject({ cost: null, margin: null });
  });
});

describe("Price on Application", () => {
  it("shows Price on Application, never $0, for a $0 or missing price", () => {
    expect(priceView(v("a", "x", 0, true, 5000))).toEqual({ client: POA_LABEL, poa: true, cost: "$50", margin: null });
    expect(priceView(v("a", "x", null)).client).toBe(POA_LABEL);
    expect(priceSpread([v("a", "x", 0), v("b", "y", null)])).toBe(POA_LABEL);
    expect(priceSpread([v("a", "x", 0), v("b", "y", 120000), v("c", "z", 90000)])).toBe("$900 to $1,200");
  });

  it("leaves Price on Application out of the price line", () => {
    const at = (d: string) => new Date(`${d}T00:00:00Z`);
    const points = pricePoints(
      [
        { variantId: "a", capturedAt: at("2026-03-01"), retailCents: 120000 },
        { variantId: "a", capturedAt: at("2026-01-01"), retailCents: 0 },
        { variantId: "a", capturedAt: at("2026-02-01"), retailCents: 100000 },
        { variantId: "b", capturedAt: at("2026-02-01"), retailCents: 5 },
      ],
      "a",
    );
    expect(points.map((p) => p.cents)).toEqual([100000, 120000]);
    expect(sparkline(points, 100, 40, 0)).toEqual([
      { x: 0, y: 40 },
      { x: 100, y: 0 },
    ]);
    expect(sparkline(points.slice(0, 1), 100, 40)).toEqual([]);
  });
});

describe("Size, lead time and dates", () => {
  it("writes the size and the smallest room it suits", () => {
    expect(dimensionsText({ widthMm: 2400, depthMm: 950, heightMm: 780 })).toBe("W 2400 x D 950 x H 780 mm");
    expect(dimensionsText({ widthMm: null, depthMm: null, heightMm: null })).toBeNull();
    expect(scaleNote({ widthMm: 3500, depthMm: 1000 }, true)).toBe("Fits rooms from 3.5 m by 1.6 m, with a walkway in front");
    expect(scaleNote({ widthMm: 2000, depthMm: 3000 }, true, true)).toBe("Fits rooms from 3 m by 2 m");
    expect(scaleNote({ widthMm: 2000, depthMm: null }, true)).toBeNull();
    expect(scaleNote({ widthMm: 2000, depthMm: 900 }, false)).toBeNull();
  });

  it("writes lead times", () => {
    expect(leadTimeText("6 to 8 weeks", 30)).toBe("6 to 8 weeks");
    expect(leadTimeText(null, 0)).toBe("In stock");
    expect(leadTimeText(null, 10)).toBe("10 days");
    expect(leadTimeText(null, 42)).toBe("About 6 weeks");
    expect(leadTimeText(null, null)).toBeNull();
  });

  it("writes the last update by weekday within the week, in Brisbane time", () => {
    const now = new Date("2026-12-21T02:00:00Z"); // Monday 12 pm in Brisbane
    expect(whenText(new Date("2026-12-20T16:14:00Z"), now)).toBe("Today 2:14 am");
    expect(whenText(new Date("2026-12-18T05:30:00Z"), now)).toBe("Friday 3:30 pm");
    expect(whenText(new Date("2026-12-01T05:30:00Z"), now)).toBe("1 Dec 2026");
  });

  it("writes Catalogue Updated with a comma after the day", () => {
    const now = new Date("2026-12-21T02:00:00Z");
    expect(updatedText(new Date("2026-12-21T04:42:00Z"), now)).toBe("Today, 2:42 pm");
    expect(updatedText(new Date("2026-12-18T05:30:00Z"), now)).toBe("Friday, 3:30 pm");
    expect(updatedText(new Date("2026-12-01T05:30:00Z"), now)).toBe("1 Dec 2026");
  });

  it("groups About This Piece into Look, Made Of and Where It Suits, leaving out empty groups", () => {
    const groups = aboutGroups(profileRows(profile()));
    expect(groups.map((g) => g.title)).toEqual(["Look", "Made Of", "Where It Suits"]);
    expect(groups.flatMap((g) => g.rows).length).toBe(profileRows(profile()).length);
    expect(aboutGroups([{ key: "materials", label: "Materials", kind: "text", text: "Oak" }]).map((g) => g.key)).toEqual(["made"]);
  });

  it("never shows a stored base cut inside a word", () => {
    const base = "rounded plinth base on timber ball feet with black slatted d";
    expect(base.length).toBe(60);
    const row = profileRows(profile({ base })).find((r) => r.key === "base");
    expect(row?.kind === "text" && row.text).toBe("Rounded plinth base on timber ball feet with black slatted");
  });
});
