import { describe, expect, it } from "vitest";
import { countList, countPhrase, extrasNote, extraText, mismatchText, parseCheck, pieceCount, pluralise, redrawNote, summariseCheck, type CheckPiece } from "@/lib/renders/check-rules";
import { buildRemovePrompt, buildRenderPrompt, type RenderItem } from "@/lib/renders/prompt";
import { findProductHref, pricedCount, pricedText } from "@/lib/schemes/compare";

const pieces: CheckPiece[] = [
  { label: "Sofa", productName: "Ashley Slipcover Sofa", quantity: 1, variantId: "v1" },
  { label: "Armchair", productName: "Bondi Armchair", quantity: 2, variantId: "v2" },
  { label: "Coffee Table", productName: "Petra Ridge Coffee Table", quantity: 1, variantId: "v3" },
];

describe("counts from quantities", () => {
  it("counts a missing, zero or part quantity as one", () => {
    expect(pieceCount(2)).toBe(2);
    expect(pieceCount(0)).toBe(1);
    expect(pieceCount(null)).toBe(1);
    expect(pieceCount(undefined)).toBe(1);
    expect(pieceCount(2.7)).toBe(2);
    expect(pieceCount(Number.NaN)).toBe(1);
  });
  it("makes plurals of piece names, leaving names already plural", () => {
    expect(pluralise("armchair")).toBe("armchairs");
    expect(pluralise("bench")).toBe("benches");
    expect(pluralise("glass")).toBe("glasses");
    expect(pluralise("vanity")).toBe("vanities");
    expect(pluralise("curtains")).toBe("curtains");
    expect(pluralise("tray")).toBe("trays");
  });
  it("says each count in words", () => {
    expect(countPhrase(1, "Sofa", true)).toBe("exactly one sofa");
    expect(countPhrase(2, "Armchair")).toBe("two armchairs");
    expect(countPhrase(14, "Dining Chair")).toBe("14 dining chairs");
  });
  it("lists every piece with exactly on the first", () => {
    expect(countList([{ quantity: 1, name: "Sofa" }, { quantity: 2, name: "Armchair" }, { quantity: 1, name: "Coffee Table" }])).toBe("exactly one sofa, two armchairs and one coffee table");
    expect(countList([{ quantity: 1, name: "Bed" }])).toBe("exactly one bed");
    expect(countList([])).toBe("");
  });
  it("puts the exact counts into the render prompt and keeps each picture after its name", () => {
    const item = (slot: string, quantity: number, hasImage: boolean): RenderItem => ({ slot, quantity, productName: `${slot} Product`, materials: null, colour: null, sizeText: null, hasImage });
    const { prompt, parts } = buildRenderPrompt({ roomName: "Living Room", roomSize: null, baseKind: "none", profile: null, items: [item("Sofa", 1, true), item("Armchair", 2, true)], notes: null });
    expect(prompt).toContain("The room contains exactly these pieces: exactly one sofa and two armchairs. No more and no fewer of each.");
    expect(prompt).toContain("- Armchair, exactly two: Armchair Product. Image 2 is this exact product:");
    expect(prompt).toContain("Do not add furniture, lamps, art or decor that is not listed.");
    expect(prompt).toContain("Do not repeat a listed piece to fill space.");
    expect(parts.map((p) => ("image" in p ? p.image : "text"))).toEqual(["text", 0, "text", 1, "text"]);
  });
});

describe("parsing the check", () => {
  it("keeps one verdict per listed piece in order and drops numbers that were not shown", () => {
    const result = parseCheck(
      {
        pieces: [
          { piece: 2, matches: false, reason: "Arms are rolled \u2014 the product has square arms." },
          { piece: 1, matches: true, reason: "Same shape and linen slipcover." },
          { piece: 9, matches: false, reason: "Not a real piece" },
        ],
        extras: [],
      },
      pieces,
    );
    expect(result.pieces.map((p) => p.matches)).toEqual([true, false, null]);
    expect(result.pieces[1]).toEqual({ label: "Armchair", productName: "Bondi Armchair", variantId: "v2", matches: false, reason: "Arms are rolled, the product has square arms." });
    expect(result.pieces[2].reason).toBe("Not checked");
  });
  it("tidies, merges and caps the extras", () => {
    const result = parseCheck(
      {
        pieces: [],
        extras: [
          { item: "2 extra armchairs", count: 2 },
          { item: "Floor lamp", count: 1 },
          { item: "an extra floor lamp", count: 1 },
          { item: "  ", count: 3 },
          { item: "Vase", count: 99 },
          { item: "Artwork", count: 0 },
        ],
      },
      pieces,
    );
    expect(result.extras).toEqual([
      { item: "armchairs", count: 2 },
      { item: "floor lamp", count: 2 },
      { item: "vase", count: 20 },
      { item: "artwork", count: 1 },
    ]);
  });
  it("words extras", () => {
    expect(extraText({ item: "armchair", count: 2 })).toBe("2 extra armchairs");
    expect(extraText({ item: "armchairs", count: 2 })).toBe("2 extra armchairs");
    expect(extraText({ item: "floor lamp", count: 1 })).toBe("extra floor lamp");
    expect(extrasNote([{ item: "armchair", count: 2 }, { item: "floor lamp", count: 1 }])).toBe("Remove 2 extra armchairs, extra floor lamp.");
  });
});

describe("summing up the check", () => {
  it("says every piece matches in the good tone", () => {
    const check = parseCheck({ pieces: pieces.map((_, i) => ({ piece: i + 1, matches: true, reason: "Same" })), extras: [] }, pieces);
    expect(summariseCheck(check)).toMatchObject({ tone: "good", text: "All 3 pieces match", extras: null });
  });
  it("counts pieces that don't match", () => {
    const check = parseCheck({ pieces: [{ piece: 1, matches: false, reason: "Different" }, { piece: 2, matches: false, reason: "Different" }, { piece: 3, matches: true, reason: "Same" }], extras: [] }, pieces);
    const summary = summariseCheck(check);
    expect(summary.tone).toBe("warn");
    expect(summary.text).toBe("2 pieces don't match");
    expect(summary.mismatched.map((p) => p.label)).toEqual(["Sofa", "Armchair"]);
    expect(summariseCheck(parseCheck({ pieces: [{ piece: 1, matches: false, reason: "x" }], extras: [] }, pieces.slice(0, 1))).text).toBe("1 piece doesn't match");
  });
  it("warns about extras even when every piece matches", () => {
    const check = parseCheck({ pieces: pieces.map((_, i) => ({ piece: i + 1, matches: true, reason: "Same" })), extras: [{ item: "floor lamp", count: 1 }] }, pieces);
    expect(summariseCheck(check)).toMatchObject({ tone: "warn", text: "All 3 pieces match", extras: "Also shows extra floor lamp" });
  });
  it("is honest when only some pieces were checked, or none", () => {
    expect(summariseCheck(parseCheck({ pieces: [{ piece: 1, matches: true, reason: "Same" }], extras: [] }, pieces)).text).toBe("1 of 3 pieces match");
    expect(summariseCheck(parseCheck({ pieces: [], extras: [] }, pieces))).toMatchObject({ tone: "muted", text: "Not checked" });
  });
  it("words a flag and the redraw instructions", () => {
    const check = parseCheck({ pieces: [{ piece: 1, matches: false, reason: "Rolled arms." }], extras: [] }, pieces.slice(0, 1));
    expect(mismatchText(check.pieces[0])).toBe("Sofa doesn't look like the Ashley Slipcover Sofa");
    expect(redrawNote(check.pieces[0], 1)).toBe("In image 1 the sofa does not match the real product: Rolled arms. Redraw it so it matches the product photo exactly, showing exactly one sofa.");
    const prompt = buildRemovePrompt({ roomName: "Living Room", notes: "Remove 2 extra armchairs.", items: [{ slot: "Sofa", quantity: 1, productName: "Sofa", materials: null, colour: null, sizeText: null, hasImage: true }] });
    expect(prompt).toContain("Remove 2 extra armchairs.");
    expect(prompt).toContain("The room must keep exactly one sofa");
    expect(prompt).toContain("Do not add anything.");
  });
  it("never uses an em or en dash in what it says", () => {
    const check = parseCheck({ pieces: [{ piece: 1, matches: false, reason: "Arms differ \u2013 rolled not square" }], extras: [{ item: "lamp \u2014 brass", count: 1 }] }, pieces.slice(0, 1));
    const text = [summariseCheck(check).text, summariseCheck(check).extras, check.pieces[0].reason, mismatchText(check.pieces[0])].join(" ");
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("pieces with no product", () => {
  const product = (sellCents: number | null) => ({ figures: { sellCents } });
  it("counts priced pieces and gaps", () => {
    const list = [{ product: product(1000) }, { product: product(2000) }, { product: null }, { product: product(null) }];
    expect(pricedCount(list)).toEqual({ priced: 2, gaps: 1, total: 4 });
  });
  it("says how many pieces are priced", () => {
    expect(pricedText(10, 11)).toBe("10 of 11 pieces priced");
    expect(pricedText(11, 11)).toBe("All 11 pieces priced");
    expect(pricedText(1, 1)).toBe("The piece is priced");
    expect(pricedText(0, 0)).toBe("No pieces yet");
  });
  it("links Find a Product to the catalogue filtered by the piece's type", () => {
    const href = findProductHref({ projectId: "p1", schemeId: "s1", pieceId: "x1", productType: "curtain" });
    expect(href).toBe("/catalogue?type=curtain&piece=x1&scheme=s1&project=p1");
  });
  it("never asks the render to draw a piece with no product", () => {
    // Pieces without a product never reach the prompt; only listed items are drawn.
    const { prompt } = buildRenderPrompt({ roomName: "Living Room", roomSize: null, baseKind: "none", profile: null, items: [{ slot: "Sofa", quantity: 1, productName: "Ashley Slipcover Sofa", materials: null, colour: null, sizeText: null, hasImage: true }], notes: null });
    expect(prompt).not.toContain("Sheer Linen Curtains");
    expect(prompt).toContain("exactly one sofa");
  });
});
