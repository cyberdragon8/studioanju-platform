import { describe, expect, it } from "vitest";
import { expandCollapsed, everyCollapsed, parseCollapsed, serialiseCollapsed, setAllCollapsed, toggleCollapsed } from "@/lib/selection/collapse";
import { resolveColumns } from "@/lib/selection/columns";
import { budgetMeter, fitColumns, gridNeed, gridTemplate, isEmptyCell, moneyCell, percentCell } from "@/lib/selection/grid-columns";
import { iconForText, itemIconKey } from "@/lib/selection/item-icons";
import type { ItemView, OptionView } from "@/lib/selection/view-model";
import { lineRisks, quickMatch } from "@/lib/selection/views";

const option = (over: Partial<OptionView> = {}): OptionView => ({
  id: "o1",
  productId: "p1",
  variantId: "v1",
  title: "Linen Sofa",
  brand: null,
  category: null,
  supplierName: "Test Supplier",
  sku: null,
  leadTimeDays: null,
  imageUrl: null,
  sellCents: 550_000,
  costCents: 330_000,
  marginCents: 200_000,
  priced: true,
  fitScore: 80,
  reason: null,
  selected: false,
  locked: false,
  warning: null,
  late: null,
  fit: null,
  ...over,
});
const item = (over: Partial<ItemView> = {}): ItemView => ({ id: "i1", roomId: "r1", name: "Sofa", quantity: 1, searchTerms: "", notes: "", clientPrice: "", approved: false, ordered: false, options: [option()], scheduleType: "ffe", category: null, docCode: null, revision: null, custom: {}, placements: [], components: [], makingCost: "", buildUpCents: null, ...over });
const icon = (name: string, over: { category?: string | null; scheduleType?: string; productCategory?: string | null } = {}) => itemIconKey({ name, category: over.category ?? null, scheduleType: over.scheduleType ?? "ffe", productCategory: over.productCategory ?? null });

describe("schedule icons", () => {
  it("reads the kind of furniture from the item's name", () => {
    expect(icon("Sofa")).toBe("sofa");
    expect(icon("3 Seater Modular Lounge")).toBe("sofa");
    expect(icon("Accent Chair")).toBe("armchair");
    expect(icon("Lounge Chair")).toBe("armchair");
    expect(icon("Dining Chairs")).toBe("diningChair");
    expect(icon("Office Chair")).toBe("officeChair");
    expect(icon("Bar Stools")).toBe("barStool");
    expect(icon("Ottoman")).toBe("stool");
    expect(icon("Entry Bench")).toBe("bench");
    expect(icon("King Bed")).toBe("bed");
    expect(icon("Study Desk")).toBe("desk");
    expect(icon("Bookcase")).toBe("bookcase");
    expect(icon("Sideboard")).toBe("cabinet");
    expect(icon("Chest of Drawers")).toBe("cabinet");
  });

  it("puts the particular name ahead of the general one", () => {
    expect(icon("Coffee Table")).toBe("coffeeTable");
    expect(icon("Side Table")).toBe("sideTable");
    expect(icon("Bedside Table")).toBe("sideTable");
    expect(icon("Dining Table")).toBe("table");
    expect(icon("Console Table")).toBe("console");
    expect(icon("TV Unit")).toBe("tvConsole");
    expect(icon("Media Console")).toBe("tvConsole");
    expect(icon("Table Lamp")).toBe("lamp");
    expect(icon("Floor Lamp")).toBe("floorLamp");
    expect(icon("Desk Lamp")).toBe("deskLamp");
    expect(icon("Pendant Light")).toBe("pendant");
    expect(icon("Wall Sconce")).toBe("wallLight");
    expect(icon("Floor Rug")).toBe("rug");
    expect(icon("Throw Rug")).toBe("rug");
    expect(icon("Stone Benchtop")).toBe("flooring");
    expect(icon("Outdoor Dining Table")).toBe("table");
  });

  it("knows soft furnishings, decoration and outdoor pieces", () => {
    expect(icon("Round Mirror")).toBe("mirror");
    expect(icon("Cushions")).toBe("cushion");
    expect(icon("Wall Art")).toBe("artwork");
    expect(icon("Indoor Plant")).toBe("plant");
    expect(icon("Sheer Curtains")).toBe("curtains");
    expect(icon("Roller Blinds")).toBe("curtains");
    expect(icon("Vase")).toBe("vase");
    expect(icon("Decor Objects")).toBe("decor");
    expect(icon("Market Umbrella")).toBe("outdoor");
  });

  it("does not mistake a word inside another word", () => {
    expect(iconForText("Bedroom")).toBeNull();
    expect(iconForText("Skylight")).toBeNull();
    expect(icon("Bed Frame")).toBe("bed");
  });

  it("falls back to the product's category, then the item's category and schedule", () => {
    expect(icon("Item 4", { productCategory: "Lighting > Pendants" })).toBe("pendant");
    expect(icon("Piece for the nook", { productCategory: "Dining Chairs" })).toBe("diningChair");
    expect(icon("FF-12", { category: "rug" })).toBe("rug");
    expect(icon("FF-12", { category: "lighting" })).toBe("lamp");
    expect(icon("Allowance", { scheduleType: "finishes" })).toBe("paint");
    expect(icon("Allowance", { scheduleType: "joinery" })).toBe("joinery");
    expect(icon("Allowance", { scheduleType: "unknown" })).toBe("item");
  });
});

describe("schedule rooms folded shut", () => {
  it("reads back only a clean list of room keys", () => {
    expect(parseCollapsed(null)).toEqual([]);
    expect(parseCollapsed("not json")).toEqual([]);
    expect(parseCollapsed('{"a":1}')).toEqual([]);
    expect(parseCollapsed('["r1", 4, "", "r2", "r1"]')).toEqual(["r1", "r2"]);
    expect(parseCollapsed(serialiseCollapsed(["r1", "r2"]))).toEqual(["r1", "r2"]);
  });

  it("toggles, opens one, and folds or opens every room shown", () => {
    expect(toggleCollapsed([], "r1")).toEqual(["r1"]);
    expect(toggleCollapsed(["r1"], "r1")).toEqual([]);
    expect(expandCollapsed(["r1", "r2"], "r1")).toEqual(["r2"]);
    const list = ["r1"];
    expect(expandCollapsed(list, "r9")).toBe(list);
    expect(setAllCollapsed(["r9"], ["r1", "r2"], true)).toEqual(["r9", "r1", "r2"]);
    // Opening all leaves rooms hidden by a filter as they were.
    expect(setAllCollapsed(["r1", "r2", "r9"], ["r1", "r2"], false)).toEqual(["r9"]);
  });

  it("offers Expand All only when every room shown is folded", () => {
    expect(everyCollapsed(["r1", "r2"], ["r1", "r2"])).toBe(true);
    expect(everyCollapsed(["r1"], ["r1", "r2"])).toBe(false);
    expect(everyCollapsed([], [])).toBe(false);
  });
});

describe("schedule empty values", () => {
  it("shows nothing for a missing figure, never a dash", () => {
    expect(moneyCell(null)).toBe("");
    expect(moneyCell(undefined)).toBe("");
    expect(moneyCell(0)).toBe("$0");
    expect(moneyCell(640_000)).toBe("$6,400");
    expect(percentCell(null)).toBe("");
    expect(percentCell(2500)).toBe("25%");
  });

  it("treats blanks and dashes as empty", () => {
    expect(isEmptyCell("")).toBe(true);
    expect(isEmptyCell("  ")).toBe(true);
    expect(isEmptyCell("-")).toBe(true);
    expect(isEmptyCell("—")).toBe(true);
    expect(isEmptyCell(null)).toBe(true);
    expect(isEmptyCell("$0")).toBe(false);
    expect(isEmptyCell("Oak")).toBe(false);
  });
});

describe("schedule grid", () => {
  const columns = resolveColumns(["image", "item", "qty", "price", "cost", "margin", "orderBy", "status"], { canSeeCosts: true, fields: [] });

  it("shows every column on a wide screen and before the width is known", () => {
    expect(fitColumns(columns, null).tucked).toEqual([]);
    expect(fitColumns(columns, 200).tucked).toEqual([]);
  });

  it("moves the least needed columns under the name when space runs short, never the item", () => {
    const fit = fitColumns(columns, gridNeed(columns) - 1);
    expect(fit.tucked.map((c) => c.key)).toEqual(["orderBy"]);
    const tight = fitColumns(columns, 40);
    expect(tight.shown.map((c) => c.key)).toContain("item");
    expect(tight.shown.map((c) => c.key)).toContain("price");
    expect(gridNeed(tight.shown)).toBeLessThanOrEqual(40);
    expect(fitColumns(columns, 1).shown.map((c) => c.key)).toEqual(["item"]);
  });

  it("makes the Item column the flexible one", () => {
    expect(gridTemplate(resolveColumns(["item", "qty"], { canSeeCosts: true, fields: [] }), true)).toMatch(/^minmax\(9rem, 1fr\) 4\.5rem /);
    // Until measured, nothing can push the row wider than the page.
    expect(gridTemplate(resolveColumns(["item", "qty"], { canSeeCosts: true, fields: [] }), false)).toMatch(/^minmax\(0rem, 1fr\) minmax\(0, 4\.5rem\)/);
  });
});

describe("schedule budget bar", () => {
  it("colours the spend sage, then ochre near the budget, then clay past it", () => {
    expect(budgetMeter(0, 640_000)).toEqual({ share: 0, percent: 0, tone: "sage", over: false });
    expect(budgetMeter(320_000, 640_000).tone).toBe("sage");
    expect(budgetMeter(560_000, 640_000).tone).toBe("ochre");
    expect(budgetMeter(704_000, 640_000)).toEqual({ share: 100, percent: 110, tone: "clay", over: true });
    expect(budgetMeter(10_000, null)).toEqual({ share: null, percent: null, tone: null, over: false });
  });
});

describe("schedule quick filters", () => {
  const planning = { installDate: "2027-02-01", defaultLeadDays: 28, today: "2026-12-21" };

  it("splits items into not chosen and chosen", () => {
    const open = { item: item() };
    const picked = { item: item({ options: [option({ selected: true })] }) };
    expect(quickMatch(open, "not_chosen")).toBe(true);
    expect(quickMatch(open, "chosen")).toBe(false);
    expect(quickMatch(picked, "chosen")).toBe(true);
    expect(quickMatch(picked, "all")).toBe(true);
  });

  it("calls an item at risk when it has a warning, will be late, or must be ordered soon", () => {
    expect(lineRisks({ item: item() }, planning)).toEqual([]);
    expect(quickMatch({ item: item({ options: [option({ selected: true, warning: "Discontinued" })] }) }, "at_risk")).toBe(true);
    expect(quickMatch({ item: item({ options: [option({ selected: true, late: "About 3 Mar" })] }) }, "at_risk")).toBe(true);
    // Ordering 28 days before 10 January fell on 13 December, so that day has passed.
    expect(lineRisks({ item: item({ options: [option({ selected: true })] }) }, { ...planning, installDate: "2027-01-10" })).toEqual(["Order by day has passed"]);
    // Ordering 28 days before 25 January falls on 28 December, within a week.
    expect(lineRisks({ item: item({ options: [option({ selected: true })] }) }, { ...planning, installDate: "2027-01-25" })).toEqual(["Order within a week"]);
    // Already on order, nothing is left to miss.
    expect(lineRisks({ item: item({ ordered: true, options: [option({ selected: true })] }) }, planning)).toEqual([]);
    expect(quickMatch({ item: item({ options: [option({ selected: true, leadTimeDays: 7 })] }) }, "at_risk", { ...planning, installDate: "2027-06-01" })).toBe(false);
  });
});
