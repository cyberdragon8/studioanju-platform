import { describe, expect, it } from "vitest";
import { addedMessage, defaultRoom, defaultSlot, NEW_ITEM, newItemName, orderSlots, slotMatches } from "@/lib/catalogue/add-target";

const slot = (id: string, name: string, category: string | null = null) => ({ id, name, category });

describe("add to room targets", () => {
  it("names a new item after the product type, or the product when it has none", () => {
    expect(newItemName("sofa", "Norwich 3 Seater")).toBe("Sofa");
    expect(newItemName(null, "Norwich 3 Seater")).toBe("Norwich 3 Seater");
    expect(newItemName("not_a_type", "  ")).toBe("New Item");
  });

  it("matches items by category or by the type in the name", () => {
    expect(slotMatches(slot("a", "Main Seating", "sofa"), "sofa")).toBe(true);
    expect(slotMatches(slot("a", "3 Seater Sofa"), "sofa")).toBe(true);
    expect(slotMatches(slot("a", "Sofas"), "sofa")).toBe(true);
    expect(slotMatches(slot("a", "Coffee Table"), "sofa")).toBe(false);
    expect(slotMatches(slot("a", "Sofa"), null)).toBe(false);
  });

  it("puts matching items first and keeps the rest in order", () => {
    const ordered = orderSlots([slot("1", "Rug"), slot("2", "Sofa"), slot("3", "Lamp")], "sofa");
    expect(ordered.map((o) => o.slot.id)).toEqual(["2", "1", "3"]);
    expect(ordered[0].match).toBe(true);
  });

  it("chooses the first matching item, or a new one", () => {
    expect(defaultSlot({ id: "r", name: "Lounge", slots: [slot("1", "Rug"), slot("2", "Sofa")] }, "sofa")).toBe("2");
    expect(defaultSlot({ id: "r", name: "Lounge", slots: [slot("1", "Rug")] }, "sofa")).toBe(NEW_ITEM);
    expect(defaultSlot(null, "sofa")).toBe(NEW_ITEM);
  });

  it("chooses the last used room, or the first", () => {
    const rooms = [
      { id: "a", name: "Lounge", slots: [] },
      { id: "b", name: "Dining", slots: [] },
    ];
    expect(defaultRoom(rooms, "b")).toBe("b");
    expect(defaultRoom(rooms, "gone")).toBe("a");
    expect(defaultRoom([], null)).toBe("");
  });

  it("says what was added", () => {
    expect(addedMessage("Lounge", "Norwich Sofa", 2)).toBe("Added to Lounge, 2 Norwich Sofa");
    expect(addedMessage("Lounge", "Norwich Sofa", 1)).toBe("Added to Lounge, Norwich Sofa");
  });
});
