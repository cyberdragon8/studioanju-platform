import { describe, expect, it } from "vitest";
import { similarForLess } from "@/lib/catalogue/alternatives";
import { cardPrice, formatPriceRange, formatSupplierPrice, invoicePoaProblem, isPriceOnApplication, poaNote, POA_LABEL, sumKnownPrices, supplierPrice } from "@/lib/pricing/poa";
import { tradeCost } from "@/lib/pricing/trade";
import { addToTotals, emptyTotals, optionFigures, sellPrice } from "@/lib/selection/figures";
import { sumLines, type ItemView, type OptionView, type RoomView } from "@/lib/selection/view-model";

const pricing = { brand: null, category: null, supplierDiscountBps: 2000, rules: [] };

describe("Price on Application formatting", () => {
  it("treats $0 and missing supplier prices as Price on Application", () => {
    expect(isPriceOnApplication(0)).toBe(true);
    expect(isPriceOnApplication(null)).toBe(true);
    expect(isPriceOnApplication(undefined)).toBe(true);
    expect(isPriceOnApplication(-100)).toBe(true);
    expect(isPriceOnApplication(1)).toBe(false);
    expect(supplierPrice(0)).toBeNull();
    expect(supplierPrice(4500)).toBe(4500);
  });

  it("never shows $0", () => {
    expect(formatSupplierPrice(0)).toBe(POA_LABEL);
    expect(formatSupplierPrice(null)).toBe("Price on Application");
    expect(formatSupplierPrice(129900)).toBe("$1,299");
    expect(formatSupplierPrice(129950)).toBe("$1,299.50");
  });

  it("formats a card's price range around unpriced options", () => {
    expect(formatPriceRange(0, 0, 2)).toBe(POA_LABEL);
    expect(formatPriceRange(null, null)).toBe(POA_LABEL);
    expect(formatPriceRange(0, 50000, 3)).toBe("Up to $500");
    expect(formatPriceRange(20000, 50000, 3)).toBe("From $200");
    expect(formatPriceRange(20000, 20000, 1)).toBe("$200");
    expect(cardPrice(0, 0)).toBeNull();
    expect(cardPrice(0, 50000, 2)).toBe("Up to $500");
  });

  it("writes the note under a total", () => {
    expect(poaNote(0)).toBeNull();
    expect(poaNote(1)).toBe("1 item Price on Application, not in total");
    expect(poaNote(2)).toBe("2 items Price on Application, not in total");
  });
});

describe("Price on Application maths", () => {
  it("adds up only known prices and counts the rest", () => {
    expect(sumKnownPrices([{ cents: 10000, quantity: 2 }, { cents: 0, quantity: 5 }, { cents: null }, { cents: 500 }])).toEqual({ totalCents: 20500, skipped: 2 });
  });

  it("gives no trade cost, client price or margin for a $0 supplier price", () => {
    expect(tradeCost({ retailCents: 0, tradeCents: null, ...pricing }).costCents).toBeNull();
    expect(tradeCost({ retailCents: 0, tradeCents: 0, ...pricing }).basis).toBe("none");
    expect(sellPrice({ retailCents: 0, costCents: null, policy: { policy: "retail", adjustBps: 0 }, overrideCents: null })).toBeNull();
    const f = optionFigures({ retailCents: 0, tradeCents: 0, ...pricing });
    expect(f).toMatchObject({ sellCents: null, costCents: null, marginExGstCents: null });
  });

  it("works a $0 trade price out from retail instead", () => {
    expect(tradeCost({ retailCents: 10000, tradeCents: 0, ...pricing })).toMatchObject({ costCents: 8000, basis: "supplier_discount" });
  });

  it("keeps a client price typed by the studio", () => {
    expect(sellPrice({ retailCents: 0, costCents: null, policy: { policy: "retail", adjustBps: 0 }, overrideCents: 25000 })).toBe(25000);
  });

  it("leaves Price on Application items out of schedule totals and counts them", () => {
    const totals = emptyTotals();
    addToTotals(totals, optionFigures({ retailCents: 11000, tradeCents: null, ...pricing }), 2);
    addToTotals(totals, optionFigures({ retailCents: 0, tradeCents: null, ...pricing }), 3);
    expect(totals.items).toBe(2);
    expect(totals.sellCents).toBe(22000);
    expect(totals.costCents).toBe(17600);
    expect(totals.unpriced).toBe(1);
  });

  it("leaves them out of the Selections page sums", () => {
    const option = (id: string, sellCents: number | null, priced: boolean): OptionView => ({ id, productId: id, variantId: id, title: id, brand: null, category: null, supplierName: "S", sku: null, leadTimeDays: null, imageUrl: null, sellCents, costCents: sellCents == null ? null : sellCents / 2, marginCents: null, priced, fitScore: 0, reason: null, selected: true, locked: false, warning: null, late: null, fit: null });
    const item = (id: string, o: OptionView): ItemView => ({ id, roomId: "r", name: id, quantity: 1, searchTerms: "", notes: "", clientPrice: "", approved: false, ordered: false, options: [o], scheduleType: "ffe", category: null, docCode: null, revision: null, custom: {}, placements: [], components: [], makingCost: "", buildUpCents: null });
    const room = { id: "r" } as RoomView;
    const sums = sumLines([
      { item: item("a", option("a", 10000, true)), quantity: 1, home: true },
      { item: item("b", option("b", null, false)), quantity: 4, home: true },
    ].map((l) => ({ ...l, room })));
    expect(sums.sellCents).toBe(10000);
    expect(sums.chosen).toBe(2);
    expect(sums.unpriced).toBe(1);
  });

  it("never offers a Price on Application product as a cheaper alternative", () => {
    const c = (id: string, priceCents: number | null, distance: number) => ({ id, priceCents, distance, leadDays: null, inStock: false, available: true });
    const found = similarForLess({ priceCents: 50000, leadDays: null, inStock: false }, [c("free", 0, 0.1), c("none", null, 0.2), c("less", 30000, 0.3)]);
    expect(found.map((f) => f.id)).toEqual(["less"]);
    expect(similarForLess({ priceCents: 0, leadDays: null, inStock: false }, [c("less", 30000, 0.3)])).toEqual([]);
  });
});

describe("invoicing Price on Application items", () => {
  it("blocks the invoice with a clear message until a price is entered", () => {
    expect(invoicePoaProblem([])).toBeNull();
    expect(invoicePoaProblem(["Living: Sofa"])).toBe("1 selected item is Price on Application (Living: Sofa). Ask the supplier for the price, then type a client price on the item on the Selections page before invoicing.");
    expect(invoicePoaProblem(["A: 1", "A: 2", "A: 3", "A: 4", "A: 5"])).toContain("5 selected items are Price on Application (A: 1; A: 2; A: 3; and 2 more)");
  });
});
