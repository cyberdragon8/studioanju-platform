import { describe, expect, it } from "vitest";
import { catalogueMarginTargetBps } from "@/lib/pricing/guardrail";
import { compactCostMargin, leadTimeText, marginIsLow, redactMix, schemeFlags, stockFlags, supplierMix, type MixPiece } from "@/lib/schemes/supplier-mix";
import { supplierLocation } from "@/lib/suppliers/location";

// Prices include GST. A 2,200 sale with a 1,100 cost keeps 1,000 before GST: 50% of the 2,000 sale before GST.
const piece = (over: Partial<MixPiece> & { supplierId: string; sell: number | null; cost: number | null }): MixPiece => {
  const { sell, cost, ...rest } = over;
  const margin = sell != null && cost != null ? Math.round(sell / 1.1) - Math.round(cost / 1.1) : null;
  return { supplierName: `Supplier ${over.supplierId}`, quantity: 1, available: true, discontinued: false, figures: { sellCents: sell, costCents: cost, marginExGstCents: margin }, ...rest };
};

describe("supplier mix", () => {
  const pieces = [
    piece({ supplierId: "a", supplierName: "Jardan", sell: 220_000, cost: 110_000 }),
    piece({ supplierId: "b", supplierName: "Coco Republic", sell: 110_000, cost: 88_000, quantity: 2 }),
    piece({ supplierId: "a", supplierName: "Jardan", sell: 55_000, cost: 33_000, available: false }),
    piece({ supplierId: "c", supplierName: "Lightly", sell: 44_000, cost: null, discontinued: true }),
  ];
  const facts = { a: { location: "Richmond, VIC", leadTimeDays: 42 }, b: { location: "Online", leadTimeDays: null } };

  it("groups pieces by supplier, biggest client share first", () => {
    const mix = supplierMix(pieces, facts);
    expect(mix.rows.map((r) => r.name)).toEqual(["Jardan", "Coco Republic", "Lightly"]);
    const [jardan, coco, lightly] = mix.rows;
    expect(jardan).toMatchObject({ supplierId: "a", location: "Richmond, VIC", items: 2, sellCents: 275_000, costCents: 143_000, leadTimeDays: 42, outOfStock: 1, discontinued: 0 });
    expect(coco).toMatchObject({ items: 2, sellCents: 220_000, costCents: 176_000, leadTimeDays: null, location: "Online" });
    // No address facts for a supplier leaves its location unknown, and no cost leaves cost and margin unknown.
    expect(lightly).toMatchObject({ location: null, costCents: null, marginBps: null, discontinued: 1, outOfStock: 0 });
  });

  it("works margins before GST, leaving out pieces with no cost", () => {
    const mix = supplierMix(pieces, facts);
    expect(mix.rows[0].marginBps).toBe(4800);
    expect(mix.rows[1].marginBps).toBe(2000);
    expect(mix.totals).toMatchObject({ items: 5, sellCents: 539_000, costCents: 319_000 });
    // 495,000 priced with a cost, kept 176,000 inc GST: 160,000 of 450,000 before GST.
    expect(mix.totals.marginBps).toBe(3556);
  });

  it("is empty with no pieces", () => {
    expect(supplierMix([])).toEqual({ rows: [], totals: { items: 0, costCents: null, sellCents: 0, marginBps: null } });
  });

  it("stock flags name out of stock and discontinued items", () => {
    expect(stockFlags({ outOfStock: 1, discontinued: 0 })).toEqual(["1 out of stock"]);
    expect(stockFlags({ outOfStock: 0, discontinued: 2 })).toEqual(["2 discontinued"]);
    expect(stockFlags({ outOfStock: 0, discontinued: 0 })).toEqual([]);
  });

  it("lead times read in days, then weeks", () => {
    expect(leadTimeText(1)).toBe("1 day");
    expect(leadTimeText(10)).toBe("10 days");
    expect(leadTimeText(42)).toBe("6 weeks");
  });
});

describe("cost visibility", () => {
  it("takes every cost and margin out, keeping client prices, names and places", () => {
    const mix = redactMix(supplierMix([piece({ supplierId: "a", supplierName: "Jardan", sell: 220_000, cost: 110_000 })], { a: { location: "Richmond, VIC", leadTimeDays: 14 } }));
    expect(mix.rows[0]).toMatchObject({ name: "Jardan", location: "Richmond, VIC", sellCents: 220_000, costCents: null, marginBps: null, leadTimeDays: 14 });
    expect(mix.totals).toMatchObject({ sellCents: 220_000, costCents: null, marginBps: null });
    expect(JSON.stringify(mix)).not.toContain("110000");
  });

  it("flags the lowest client price, and never a margin, without costs", () => {
    const flags = schemeFlags(
      [
        { id: "x", sellCents: 300, costCents: null, marginBps: null },
        { id: "y", sellCents: 200, costCents: null, marginBps: null },
      ],
      false,
    );
    expect(flags).toEqual({ x: [], y: ["Lowest Price"] });
  });
});

describe("margin colouring", () => {
  it("is low under the studio's Warn Below figure, or 25% when none is set", () => {
    const studio = catalogueMarginTargetBps({ warnBelowBps: 3000 });
    expect(marginIsLow(2900, studio)).toBe(true);
    expect(marginIsLow(3000, studio)).toBe(false);
    const fallback = catalogueMarginTargetBps(null);
    expect(fallback).toBe(2500);
    expect(marginIsLow(2499, fallback)).toBe(true);
    expect(marginIsLow(2500, fallback)).toBe(false);
    expect(marginIsLow(null, fallback)).toBe(false);
  });
});

describe("scheme flags", () => {
  it("flags the best margin and the lowest cost", () => {
    const flags = schemeFlags(
      [
        { id: "a", sellCents: 2_000_000, costCents: 1_400_000, marginBps: 2800 },
        { id: "b", sellCents: 2_300_000, costCents: 1_300_000, marginBps: 3900 },
        { id: "c", sellCents: 1_900_000, costCents: 1_350_000, marginBps: 2600 },
      ],
      true,
    );
    expect(flags).toEqual({ a: [], b: ["Best Margin", "Lowest Cost"], c: [] });
  });

  it("splits the flags across schemes", () => {
    const flags = schemeFlags(
      [
        { id: "a", sellCents: 100, costCents: 50, marginBps: 3000 },
        { id: "b", sellCents: 100, costCents: 70, marginBps: 3500 },
      ],
      true,
    );
    expect(flags).toEqual({ a: ["Lowest Cost"], b: ["Best Margin"] });
  });

  it("leaves a flag off for a tie, an unknown figure, or a single scheme", () => {
    expect(
      schemeFlags(
        [
          { id: "a", sellCents: 100, costCents: 60, marginBps: 3000 },
          { id: "b", sellCents: 100, costCents: 60, marginBps: 3000 },
        ],
        true,
      ),
    ).toEqual({ a: [], b: [] });
    expect(
      schemeFlags(
        [
          { id: "a", sellCents: 100, costCents: null, marginBps: null },
          { id: "b", sellCents: 100, costCents: 60, marginBps: 3000 },
        ],
        true,
      ),
    ).toEqual({ a: [], b: [] });
    expect(schemeFlags([{ id: "a", sellCents: 100, costCents: 60, marginBps: 3000 }], true)).toEqual({ a: [] });
  });
});

describe("supplier location", () => {
  it("reads the suburb and state from an Australian address", () => {
    expect(supplierLocation("12 Smith St, Richmond VIC 3121")).toBe("Richmond, VIC");
    expect(supplierLocation("45 King St Newstead QLD 4006")).toBe("Newstead, QLD");
    expect(supplierLocation("Unit 3, 8 Bay Road, Alexandria, NSW 2015, Australia")).toBe("Alexandria, NSW");
    expect(supplierLocation("Fortitude Valley, Queensland")).toBe("Fortitude Valley, QLD");
  });

  it("shows the state with no suburb, and Online with no address", () => {
    expect(supplierLocation("PO Box 12, WA 6000")).toBe("WA");
    expect(supplierLocation("")).toBe("Online");
    expect(supplierLocation(null)).toBe("Online");
    expect(supplierLocation("online only")).toBe("Online");
  });

  it("shows the last part of an address outside Australia", () => {
    expect(supplierLocation("Bredgade 1, Copenhagen, Denmark")).toBe("Denmark");
  });
});

describe("compact cost and margin", () => {
  const money = (cents: number) => {
    const dollars = Math.round(cents / 100);
    return dollars < 1000 ? `$${dollars}` : `$${Number((dollars / 1000).toFixed(1))}k`;
  };

  it("fits a five figure cost and a margin in about ten characters", () => {
    expect(compactCostMargin(1_234_567, 3551, money)).toBe("$12.3k · 36%");
    expect(compactCostMargin(1_234_567, 3551, money).length).toBeLessThanOrEqual(12);
  });

  it("shows whichever is known", () => {
    expect(compactCostMargin(45_000, null, money)).toBe("$450");
    expect(compactCostMargin(null, 2500, money)).toBe("25%");
    expect(compactCostMargin(null, null, money)).toBe("");
  });
});
