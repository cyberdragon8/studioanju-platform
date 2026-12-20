import { describe, expect, it } from "vitest";
import { areaM2, budgetError, budgetPercent, budgetTone, copyName, formatArea, formatSize, isSized, metresError, moveInOrder, nameError, parseSize, progressChips, summariseRooms, tidyMetres, sizeLabel, visibleChips } from "@/lib/projects/rooms-table";

// The figures and checks behind the Rooms table.

describe("room sizes", () => {
  it("reads a size typed in one go", () => {
    expect(parseSize("4.2 x 3.6")).toEqual({ length: "4.2", width: "3.6" });
    expect(parseSize("4.2×3.6 m")).toEqual({ length: "4.2", width: "3.6" });
    expect(parseSize("4,2 by 3,6")).toEqual({ length: "4.2", width: "3.6" });
    expect(parseSize("4.2")).toBeNull();
    expect(parseSize("x 3")).toBeNull();
  });

  it("tidies a typed length", () => {
    expect(tidyMetres(" 4,2 m ")).toBe("4.2");
    expect(tidyMetres("3.6M")).toBe("3.6");
  });

  it("formats the size as one short line", () => {
    expect(formatSize("4.2", "3.6")).toBe("4.2 × 3.6 m");
    expect(formatSize("4.25", "")).toBe("4.25 m long");
    expect(formatSize("", "3")).toBe("3 m wide");
    expect(formatSize("", "")).toBeNull();
  });

  it("works out the floor area to one decimal place", () => {
    expect(areaM2("4.2", "3.6")).toBe(15.1);
    expect(formatArea(areaM2("4.2", "3.6"))).toBe("15.1 m²");
    expect(formatArea(areaM2("4", "3"))).toBe("12 m²");
    expect(areaM2("4.2", "")).toBeNull();
    expect(formatArea(null)).toBeNull();
  });

  it("puts the size and area in one pill", () => {
    expect(sizeLabel("4.2", "3.6")).toBe("4.2 × 3.6 m · 15.1 m²");
    expect(sizeLabel("4.2", "")).toBe("4.2 m long");
    expect(sizeLabel("", "")).toBeNull();
  });

  it("counts a room as sized only with both length and width", () => {
    expect(isSized({ length: "4", width: "3" })).toBe(true);
    expect(isSized({ length: "4", width: "" })).toBe(false);
  });
});

describe("inline checks", () => {
  it("wants positive sizes in a sensible range", () => {
    expect(metresError("")).toBeNull();
    expect(metresError("4.2")).toBeNull();
    expect(metresError("0")).toBe("Enter a size above zero");
    expect(metresError("-2")).toBe("Enter metres, like 4.2");
    expect(metresError("abc")).toBe("Enter metres, like 4.2");
    expect(metresError("0.05")).toBe("Enter metres between 0.1 and 100");
    expect(metresError("150")).toBe("Enter metres between 0.1 and 100");
  });

  it("wants a sane budget", () => {
    expect(budgetError("")).toBeNull();
    expect(budgetError("6400")).toBeNull();
    expect(budgetError("6,400.50")).toBeNull();
    expect(budgetError("-5")).toBe("Enter an amount above zero");
    expect(budgetError("lots")).toMatch(/Enter an amount/);
    expect(budgetError("9000000")).toBe("Enter a room budget under $5,000,000");
  });

  it("wants a room name", () => {
    expect(nameError("Living Room")).toBeNull();
    expect(nameError(" a ")).toMatch(/Enter a room name/);
    expect(nameError("x".repeat(81))).toMatch(/under 80/);
  });
});

describe("budget colouring", () => {
  it("is sage under 90 percent, ochre from 90 to 100 and clay over", () => {
    expect(budgetTone(0, 640000)).toBe("under");
    expect(budgetTone(575999, 640000)).toBe("under");
    expect(budgetTone(576000, 640000)).toBe("near");
    expect(budgetTone(640000, 640000)).toBe("near");
    expect(budgetTone(640001, 640000)).toBe("over");
  });

  it("has no colour without a budget", () => {
    expect(budgetTone(1000, null)).toBe("none");
    expect(budgetTone(0, 0)).toBe("none");
    expect(budgetTone(100, 0)).toBe("over");
  });

  it("gives the share as a whole percentage that can pass 100", () => {
    expect(budgetPercent(2132500, 2980000)).toBe(72);
    expect(budgetPercent(3300, 3000)).toBe(110);
    expect(budgetPercent(10, null)).toBeNull();
  });
});

describe("the table", () => {
  it("sums the strip figures", () => {
    const s = summariseRooms([
      { length: "4", width: "3", budgetCents: 100000, selectedCents: 120000 },
      { length: "", width: "3", budgetCents: null, selectedCents: 5000 },
      { length: "", width: "", budgetCents: 50000, selectedCents: 0 },
    ]);
    expect(s).toEqual({ rooms: 3, sized: 1, budgetCents: 150000, selectedCents: 125000, over: 1 });
  });

  it("shows the furthest step done, then the items, in full words", () => {
    expect(progressChips({ items: 3, steps: [{ key: "inspiration", done: true }, { key: "render", done: true }] })).toEqual([
      { label: "Render Done", done: true },
      { label: "3 Items", done: true },
    ]);
    expect(progressChips({ items: 1, steps: [{ key: "inspiration", done: true }] }).map((c) => c.label)).toEqual(["Inspiration Added", "1 Item"]);
    expect(progressChips({ items: 0, steps: [] })).toEqual([
      { label: "Not Started", done: false },
      { label: "0 Items", done: false },
    ]);
  });

  it("keeps at most two chips and counts the rest", () => {
    expect(visibleChips(["a", "b", "c"])).toEqual({ shown: ["a", "b"], more: 1 });
    expect(visibleChips(["a"])).toEqual({ shown: ["a"], more: 0 });
  });

  it("moves a room up or down and stops at the ends", () => {
    expect(moveInOrder(["a", "b", "c"], "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveInOrder(["a", "b", "c"], "b", "down")).toEqual(["a", "c", "b"]);
    expect(moveInOrder(["a", "b"], "a", "up")).toBeNull();
    expect(moveInOrder(["a", "b"], "b", "down")).toBeNull();
  });

  it("names a copy within the limit", () => {
    expect(copyName("Bedroom 2")).toBe("Bedroom 2 Copy");
    expect(copyName("x".repeat(80)).length).toBeLessThanOrEqual(80);
  });
});
