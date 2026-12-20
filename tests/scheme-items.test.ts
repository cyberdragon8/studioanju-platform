import { describe, expect, it } from "vitest";
import { matchSpots, spotFromPosition } from "@/lib/schemes/item-labels";
import { ITEMS_SHOWN, redactItems, schemeItems, type ItemSource } from "@/lib/schemes/scheme-items";

const product = (over: Partial<NonNullable<ItemSource["product"]>> = {}): NonNullable<ItemSource["product"]> => ({
  productId: "p1",
  name: "Alba Sofa",
  thumbSrc: "/thumb.webp",
  supplierId: "s1",
  supplierName: "Jardan",
  productType: "sofa",
  available: true,
  discontinued: false,
  figures: { sellCents: 220_000, costCents: 110_000, marginExGstCents: 100_000 },
  ...over,
});

describe("scheme items", () => {
  it("lists each priced piece with totals for its quantity and a margin before GST", () => {
    const items = schemeItems([{ id: "a", quantity: 2, product: product() }]);
    expect(items).toEqual([
      { id: "a", productId: "p1", name: "Alba Sofa", thumb: "/thumb.webp", supplierId: "s1", supplierName: "Jardan", productType: "sofa", quantity: 2, sellCents: 440_000, costCents: 220_000, marginBps: 5000, outOfStock: false, discontinued: false, spot: null },
    ]);
  });

  it("leaves out pieces with no product and keeps Price on Application items without a price", () => {
    const items = schemeItems([
      { id: "a", quantity: 1, product: null },
      { id: "b", quantity: 1, product: product({ figures: { sellCents: null, costCents: null, marginExGstCents: null } }) },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "b", sellCents: null, costCents: null, marginBps: null });
  });

  it("marks stock problems, discontinued first", () => {
    const [gone, out] = schemeItems([
      { id: "a", quantity: 1, product: product({ available: false, discontinued: true }) },
      { id: "b", quantity: 1, product: product({ available: false }) },
    ]);
    expect(gone).toMatchObject({ discontinued: true, outOfStock: false });
    expect(out).toMatchObject({ discontinued: false, outOfStock: true });
  });

  it("takes cost and margin out for people who may not see costs", () => {
    const [item] = redactItems(schemeItems([{ id: "a", quantity: 1, product: product() }]));
    expect(item).toMatchObject({ sellCents: 220_000, costCents: null, marginBps: null, supplierName: "Jardan" });
  });

  it("shows five rows before Show All", () => {
    expect(ITEMS_SHOWN).toBe(5);
  });
});

describe("item numbers on the room picture", () => {
  it("reads a rough spot from position words, and none without a side", () => {
    expect(spotFromPosition("left, against the back wall")).toEqual({ x: 0.24, y: 0.5 });
    expect(spotFromPosition("centre of the room, on the floor")).toEqual({ x: 0.5, y: 0.78 });
    expect(spotFromPosition("hanging above the table, right")).toEqual({ x: 0.76, y: 0.14 });
    expect(spotFromPosition("against the back wall")).toBeNull();
  });

  it("matches items to pieces of the same type, each piece once", () => {
    const spots = matchSpots(
      [
        { id: "sofa", productType: "sofa" },
        { id: "chair1", productType: "armchair" },
        { id: "chair2", productType: "armchair" },
        { id: "lamp", productType: "floor_lamp" },
      ],
      [
        { type: "armchair", position: "far left, front" },
        { type: "sofa", position: "centre, against the back wall" },
        { type: "armchair", position: "right" },
      ],
    );
    expect(spots.sofa).toEqual({ x: 0.5, y: 0.5 });
    expect(spots.chair1).toEqual({ x: 0.12, y: 0.78 });
    expect(spots.chair2).toEqual({ x: 0.76, y: 0.62 });
    expect(spots.lamp).toBeUndefined();
  });

  it("moves numbers apart that would sit on top of each other", () => {
    const spots = matchSpots(
      [
        { id: "a", productType: "rug" },
        { id: "b", productType: "coffee_table" },
      ],
      [
        { type: "rug", position: "centre, on the floor" },
        { type: "coffee_table", position: "centre, on the floor" },
      ],
    );
    expect(spots.a).toEqual({ x: 0.5, y: 0.78 });
    expect(Math.abs(spots.b.y - spots.a.y) >= 0.09 || Math.abs(spots.b.x - spots.a.x) >= 0.09).toBe(true);
  });
});
