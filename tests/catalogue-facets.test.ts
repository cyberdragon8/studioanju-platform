import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { PgDialect } from "drizzle-orm/pg-core";
import {
  COLOUR_FAMILIES,
  formatList,
  isKnownMaterial,
  jsPattern,
  matchFor,
  MATERIAL_OPTIONS,
  parseList,
  presetFor,
  presetParams,
  priceFromParams,
  priceSummary,
  PRICE_PRESETS,
  toggleValue,
  valueLabel,
} from "@/lib/catalogue/facets";
import { facetQuery, readFacetRows } from "@/lib/catalogue/facet-queries";
import { facetCondition, priceCondition } from "@/lib/catalogue/queries";

const dialect = new PgDialect();
const compile = (q: Parameters<typeof dialect.sqlToQuery>[0]) => dialect.sqlToQuery(q);

describe("filter values in the address", () => {
  it("round trips a list of families and custom values", () => {
    const text = formatList(["grey", "ivory-cream", "sea foam"]);
    expect(text).toBe("grey,ivory-cream,sea foam");
    const params = new URLSearchParams({ colour: text });
    expect(parseList(new URLSearchParams(params.toString()).get("colour"))).toEqual(["grey", "ivory-cream", "sea foam"]);
  });

  it("trims, drops repeats and blanks, and caps the list", () => {
    expect(parseList("  Grey , grey,, oak  ")).toEqual(["Grey", "oak"]);
    expect(parseList(Array.from({ length: 20 }, (_, i) => `c${i}`).join(","))).toHaveLength(12);
    expect(parseList("x".repeat(80))[0]).toHaveLength(40);
    expect(parseList(null)).toEqual([]);
  });

  it("adds and takes away a value", () => {
    expect(toggleValue(["grey"], "black")).toEqual(["grey", "black"]);
    expect(toggleValue(["grey", "black"], "Grey")).toEqual(["black"]);
  });

  it("reads an older single typed value as a custom value", () => {
    expect(parseList("warm oak")).toEqual(["warm oak"]);
    expect(matchFor("material", "warm oak")).toEqual({ kind: "text", text: "warm oak" });
  });
});

describe("custom values", () => {
  it("labels known choices and title cases custom text", () => {
    expect(valueLabel("colour", "ivory-cream")).toBe("Ivory and Cream");
    expect(valueLabel("colour", "sea foam")).toBe("Sea Foam");
    expect(valueLabel("material", "rattan-cane")).toBe("Rattan and Cane");
  });

  it("matches a family by its words and a custom value as typed text", () => {
    const q = compile(facetCondition("colour", "grey,sea foam")!);
    expect(q.sql).toContain('"products"."colour" ~*');
    expect(q.sql).toContain('"products"."colour" ilike');
    expect(q.sql).toContain(" or ");
    expect(q.params).toContain("%sea foam%");
    expect(q.params.some((p) => typeof p === "string" && p.includes("grey|gray"))).toBe(true);
  });

  it("escapes wildcards in custom text", () => {
    expect(compile(facetCondition("material", "50%_wool")!).params).toContain("%50\\%\\_wool%");
  });

  it("has no condition with nothing chosen", () => {
    expect(facetCondition("colour", "")).toBeUndefined();
  });

  it("matches whole words only", () => {
    const tan = jsPattern(COLOUR_FAMILIES.find((c) => c.key === "brown-tan")!.words);
    expect(tan.test("stainless steel")).toBe(false);
    expect(tan.test("tan leather")).toBe(true);
    expect(isKnownMaterial("powder-coated steel")).toBe(true);
    expect(isKnownMaterial("jute")).toBe(false);
    expect(isKnownMaterial("bouclé")).toBe(true);
  });

  it("gives every choice a unique key", () => {
    const keys = [...COLOUR_FAMILIES, ...MATERIAL_OPTIONS].map((o) => `${"swatch" in o ? "c" : "m"}:${o.key}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(COLOUR_FAMILIES).toHaveLength(19);
  });
});

describe("price presets", () => {
  it("maps each preset to From and To amounts and back", () => {
    for (const preset of PRICE_PRESETS) {
      const { min, max } = presetParams(preset);
      const { minCents, maxCents } = priceFromParams(min, max);
      expect(presetFor(minCents, maxCents)?.key).toBe(preset.key);
      expect(priceSummary(minCents, maxCents)).toBe(preset.label);
    }
    expect(presetParams(PRICE_PRESETS[0])).toEqual({ min: "", max: "500" });
    expect(presetParams(PRICE_PRESETS[4])).toEqual({ min: "5000", max: "" });
  });

  it("summarises a custom range in words, with no dashes", () => {
    expect(presetFor(30000, 80000)).toBeNull();
    expect(priceSummary(30000, 80000)).toBe("$300 to $800");
    expect(priceSummary(30000, null)).toBe("From $300");
    expect(priceSummary(null, 80000)).toBe("Up to $800");
    expect(priceSummary(null, null)).toBeNull();
    for (const p of PRICE_PRESETS) expect(p.label).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}-]`));
  });

  it("leaves out Price on Application unless it is included", () => {
    const without = compile(priceCondition({ minCents: 100000, maxCents: 250000 })!);
    expect(without.sql).toContain("> 0");
    expect(without.sql).not.toContain("coalesce");
    expect(without.params).toEqual(expect.arrayContaining([100000, 250000]));
    const withPoa = compile(priceCondition({ minCents: null, maxCents: 50000, includePoa: true })!);
    expect(withPoa.sql).toContain("coalesce");
    expect(priceCondition({ minCents: null, maxCents: null, includePoa: true })).toBeUndefined();
  });
});

describe("facet counts", () => {
  const studio = "studio-1";

  it("counts within the studio, under every other filter but its own", () => {
    const filter = { status: "current" as const, supplierId: "sup-1", colour: "sea foam", material: "jute", minCents: 50000, maxCents: null };
    const colour = compile(facetQuery(studio, filter, "colour"));
    expect(colour.sql).toContain('"products"."studio_id" =');
    expect(colour.params).toEqual(expect.arrayContaining([studio, "sup-1", "%jute%", 50000]));
    expect(colour.params).not.toContain("%sea foam%");
    expect(colour.sql).toContain("group by");
    expect(colour.sql).not.toContain("union all");

    const material = compile(facetQuery(studio, filter, "material"));
    expect(material.params).toEqual(expect.arrayContaining([studio, "sup-1", "%sea foam%"]));
    expect(material.params).not.toContain("%jute%");
    expect(material.sql).toContain("union all");
  });

  it("applies the search words when there are any", () => {
    const q = compile(facetQuery(studio, { status: "current", q: "boucle armchair" }, "colour"));
    expect(q.params).toEqual(expect.arrayContaining([studio, "%boucle%"]));
  });

  it("puts uncovered catalogue materials under Other", () => {
    const counts = readFacetRows(
      [{ kind: "option", value: "grey", n: 4 }],
      [
        { kind: "option", value: "oak", n: 9 },
        { kind: "word", value: "oak veneer", n: 7 },
        { kind: "word", value: "jute", n: 5 },
      ],
    );
    expect(counts.colour).toEqual({ grey: 4 });
    expect(counts.material).toEqual({ oak: 9 });
    expect(counts.otherMaterials).toEqual([{ value: "jute", count: 5 }]);
  });
});
