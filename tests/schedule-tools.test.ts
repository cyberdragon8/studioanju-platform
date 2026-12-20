import { describe, expect, it } from "vitest";
import { buildUp, componentNeedMilli, componentTotalCost, componentUnitCost, formatMilli, parseMilli } from "@/lib/pricing/components";
import { assignMissingCodes, duplicateCodes, formatCode, isDuplicateCode, nextCode, normaliseCode, parseCode } from "@/lib/selection/codes";
import { availableColumns, fieldColumnKey, financialColumns, MAX_LIST_FIELDS, resolveColumns, scheduleColumns } from "@/lib/selection/columns";
import { allFields, builtInFields, customFieldSchema, fieldInputValue, fieldKey, fieldsForCategory, formatFieldValue, parseFieldValue, parseFieldValues, splitChoices, visibleTo, visibleValues, type FieldDef } from "@/lib/selection/custom-fields";
import { buildWorkbook, sheetName } from "@/lib/selection/export";
import { readWorkbook, writeWorkbook } from "@/lib/selection/export-xlsx";
import { optionFigures } from "@/lib/selection/figures";
import { clashingCodes, findHeaderRow, guessMapping, importSummary, matchProduct, readCategory, readRows, readScheduleType, roomsInFile } from "@/lib/selection/import";
import { fitPlacements, fromRoomQuantities, homeQuantity, quantitiesByRoom, quantityInRoom, setRoomQuantity, shareByRoom } from "@/lib/selection/locations";
import { codePrefix } from "@/lib/selection/schedule-types";
import { filterChoices, filterCount, groupLines, initialView, lineMatches, moveColumn, noFilters, presetConfig, readConfig, sameConfig, toggleColumn, toggleListField, viewColumns, withLayout, withScheduleType, type SavedView } from "@/lib/selection/views";
import { itemLines, sumLines, type ItemView, type OptionView, type ScheduleView } from "@/lib/selection/view-model";

describe("document codes", () => {
  it("tidies what was typed", () => {
    expect(normaliseCode(" ff1 ")).toBe("FF-01");
    expect(normaliseCode("lt-3")).toBe("LT-03");
    expect(normaliseCode("FF 12")).toBe("FF-12");
    expect(normaliseCode("FF-07a")).toBe("FF-07A");
    expect(normaliseCode("FF-123")).toBe("FF-123");
    expect(normaliseCode("kitchen bench")).toBe("KITCHEN BENCH");
    expect(normaliseCode("  ")).toBeNull();
    expect(normaliseCode(null)).toBeNull();
  });
  it("reads a code's prefix and number", () => {
    expect(parseCode("ff-07")).toEqual({ prefix: "FF", number: 7 });
    expect(parseCode("LT3")).toEqual({ prefix: "LT", number: 3 });
    expect(parseCode("bench")).toBeNull();
    expect(formatCode("lt", 3)).toBe("LT-03");
  });
  it("numbers on from the highest in use for the prefix, ignoring other prefixes and gaps", () => {
    expect(nextCode("FF", [])).toBe("FF-01");
    expect(nextCode("FF", ["FF-01", "FF-02", "LT-09"])).toBe("FF-03");
    expect(nextCode("ff", ["FF-01", "ff-07", null, "odd"])).toBe("FF-08");
    expect(nextCode("LT", ["FF-01"])).toBe("LT-01");
    expect(nextCode("FF", ["FF-99"])).toBe("FF-100");
  });
  it("takes a category's own prefix before the schedule's", () => {
    expect(codePrefix({ scheduleType: "ffe", category: null })).toBe("FF");
    expect(codePrefix({ scheduleType: "ffe", category: "lighting" })).toBe("LT");
    expect(codePrefix({ scheduleType: "ffe", category: "fabric" })).toBe("FB");
    expect(codePrefix({ scheduleType: "joinery", category: "joinery" })).toBe("JN");
    expect(codePrefix({ scheduleType: "finishes", category: "furniture" })).toBe("FN");
    expect(codePrefix({ scheduleType: "nonsense", category: "nonsense" })).toBe("FF");
  });
  it("finds duplicates whatever the capitals or spacing", () => {
    expect([...duplicateCodes(["FF-01", "ff1", "LT-01", null, ""])]).toEqual(["FF-01"]);
    expect(duplicateCodes(["FF-01", "FF-02"]).size).toBe(0);
  });
  it("warns when a code typed for one item is on another, but not for the item's own code", () => {
    const others = [
      { id: "a", docCode: "FF-01" },
      { id: "b", docCode: "LT-01" },
    ];
    expect(isDuplicateCode("ff-1", others, "b")).toBe(true);
    expect(isDuplicateCode("ff-1", others, "a")).toBe(false);
    expect(isDuplicateCode("FF-02", others, null)).toBe(false);
    expect(isDuplicateCode("", others, null)).toBe(false);
  });
  it("gives codes only to items without one, each prefix counted on its own", () => {
    const given = assignMissingCodes([
      { id: "1", docCode: "FF-04", scheduleType: "ffe", category: null },
      { id: "2", docCode: null, scheduleType: "ffe", category: null },
      { id: "3", docCode: null, scheduleType: "ffe", category: "lighting" },
      { id: "4", docCode: " ", scheduleType: "ffe", category: null },
      { id: "5", docCode: null, scheduleType: "lighting", category: "lighting" },
    ]);
    expect(given).toEqual([
      { id: "2", docCode: "FF-05" },
      { id: "3", docCode: "LT-01" },
      { id: "4", docCode: "FF-06" },
      { id: "5", docCode: "LT-02" },
    ]);
    expect(duplicateCodes(["FF-04", ...given.map((g) => g.docCode)]).size).toBe(0);
  });
});

describe("custom fields", () => {
  const fire: FieldDef = { key: "custom.fire_rating", label: "Fire Rating", kind: "choice", choices: ["Group 1", "Group 2"], audiences: ["trade"], category: null, builtIn: false };
  const fields = allFields([{ key: fire.key, label: fire.label, kind: "choice", choices: fire.choices, audiences: ["trade", "nobody"], category: null }]);
  const wattage = builtInFields.find((f) => f.key === "spec.lighting.wattage")!;

  it("comes with specification fields for lighting, fabric and rugs", () => {
    const labels = (category: string) => fieldsForCategory(builtInFields, category).map((f) => f.label);
    expect(labels("lighting")).toEqual(["Lamp Type", "Wattage", "Colour Temperature", "IP Rating", "Voltage"]);
    expect(labels("fabric")).toEqual(["Composition", "Width", "Pattern Repeat", "Rub Count"]);
    expect(labels("rug")).toEqual(["Size", "Pile", "Material"]);
    expect(labels("furniture")).toEqual([]);
  });
  it("adds the studio's own fields after the built in ones and drops audiences it does not know", () => {
    expect(fields.at(-1)).toEqual(fire);
    expect(fieldsForCategory(fields, "lighting").map((f) => f.key)).toContain("custom.fire_rating");
    expect(fieldsForCategory(fields, null).map((f) => f.key)).toEqual(["custom.fire_rating"]);
  });
  it("shows a field to the studio always and to others only when ticked", () => {
    expect(visibleTo(fire, "studio")).toBe(true);
    expect(visibleTo(fire, "trade")).toBe(true);
    expect(visibleTo(fire, "client")).toBe(false);
    expect(visibleTo(fire, "supplier")).toBe(false);
  });
  it("makes a key from a label and avoids ones already taken", () => {
    expect(fieldKey("Fire Rating")).toBe("custom.fire_rating");
    expect(fieldKey("Fire Rating", ["custom.fire_rating"])).toBe("custom.fire_rating_2");
    expect(fieldKey("  !!  ")).toBe("custom.field");
  });
  it("checks a value against its kind", () => {
    expect(parseFieldValue(wattage, "12.5")).toEqual({ ok: true, value: 12.5 });
    expect(parseFieldValue(wattage, "bright")).toEqual({ ok: false, error: "Enter a number for Wattage" });
    expect(parseFieldValue(wattage, "")).toEqual({ ok: true, value: null });
    expect(parseFieldValue(fire, "Group 2")).toEqual({ ok: true, value: "Group 2" });
    expect(parseFieldValue(fire, "Group 9").ok).toBe(false);
    const yes: FieldDef = { ...fire, key: "custom.dimmable", label: "Dimmable", kind: "yes_no" };
    expect(parseFieldValue(yes, "yes")).toEqual({ ok: true, value: true });
    expect(parseFieldValue(yes, "no")).toEqual({ ok: true, value: false });
    expect(parseFieldValue(yes, "maybe").ok).toBe(false);
    const link: FieldDef = { ...fire, key: "custom.data_sheet", label: "Data Sheet", kind: "link" };
    expect(parseFieldValue(link, "https://example.com/sheet.pdf")).toEqual({ ok: true, value: "https://example.com/sheet.pdf" });
    expect(parseFieldValue(link, "example").ok).toBe(false);
    expect(parseFieldValue({ ...fire, kind: "text" }, "x".repeat(201)).ok).toBe(false);
  });
  it("keeps only values for fields that apply to the item's category", () => {
    const result = parseFieldValues(fields, "lighting", { "spec.lighting.wattage": "9", "spec.rug.pile": "Loop", "custom.fire_rating": "Group 1", "spec.lighting.voltage": "" });
    expect(result).toEqual({ ok: true, values: { "spec.lighting.wattage": 9, "custom.fire_rating": "Group 1" } });
    const bad = parseFieldValues(fields, "lighting", { "spec.lighting.wattage": "lots" });
    expect(bad).toEqual({ ok: false, errors: { "spec.lighting.wattage": "Enter a number for Wattage" } });
  });
  it("formats values with units and as Yes or No", () => {
    expect(formatFieldValue(wattage, 9)).toBe("9 W");
    expect(formatFieldValue({ ...fire, kind: "yes_no" }, false)).toBe("No");
    expect(formatFieldValue(fire, null)).toBe("");
    expect(fieldInputValue({ ...fire, kind: "yes_no" }, true)).toBe("yes");
    expect(fieldInputValue(wattage, 9)).toBe("9");
  });
  it("lists what each audience may see", () => {
    const values = { "spec.lighting.wattage": 9, "custom.fire_rating": "Group 1" };
    expect(visibleValues(fields, "lighting", values, "client")).toEqual([{ key: "spec.lighting.wattage", label: "Wattage", value: "9 W" }]);
    expect(visibleValues(fields, "lighting", values, "trade").map((v) => v.label)).toEqual(["Wattage", "Fire Rating"]);
    expect(visibleValues(fields, "lighting", values, "studio")).toHaveLength(2);
  });
  it("validates a new field", () => {
    const base = { label: "Fire Rating", kind: "choice" as const, choices: "Group 1\nGroup 2", category: "", client: false, supplier: false, trade: true };
    expect(customFieldSchema.safeParse(base).success).toBe(true);
    expect(customFieldSchema.safeParse({ ...base, choices: "Only one" }).success).toBe(false);
    expect(customFieldSchema.safeParse({ ...base, label: "F" }).success).toBe(false);
    expect(customFieldSchema.safeParse({ ...base, category: "spaceship" }).success).toBe(false);
    expect(splitChoices("A\nB, C\n\nA")).toEqual(["A", "B", "C"]);
  });
});

describe("locations and quantities", () => {
  const placements = [
    { roomId: "kitchen", quantity: 4 },
    { roomId: "study", quantity: 1 },
  ];
  it("keeps what is left of the total in the item's own room", () => {
    expect(homeQuantity(10, placements)).toBe(5);
    expect(homeQuantity(3, placements)).toBe(0);
    expect(quantitiesByRoom("dining", 10, placements)).toEqual([
      { roomId: "dining", quantity: 5, home: true },
      { roomId: "kitchen", quantity: 4, home: false },
      { roomId: "study", quantity: 1, home: false },
    ]);
    expect(quantityInRoom("kitchen", "dining", 10, placements)).toBe(4);
    expect(quantityInRoom("dining", "dining", 10, placements)).toBe(5);
    expect(quantityInRoom("garage", "dining", 10, placements)).toBe(0);
  });
  it("always adds up to the total, so nothing is counted twice", () => {
    for (const total of [1, 5, 6, 10, 200]) {
      const fitted = fitPlacements(total, placements);
      expect(quantitiesByRoom("dining", total, fitted).reduce((n, q) => n + q.quantity, 0)).toBe(total);
      expect(shareByRoom("dining", total, fitted, 12_345).reduce((n, s) => n + s.cents, 0)).toBe(total * 12_345);
    }
  });
  it("works out the total and placements from a quantity per room", () => {
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: 6 }, { roomId: "kitchen", quantity: 4 }, { roomId: "study", quantity: 0 }])).toEqual({ ok: true, total: 10, placements: [{ roomId: "kitchen", quantity: 4 }] });
    // Every one of them can sit in another room.
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: 0 }, { roomId: "kitchen", quantity: 2 }])).toEqual({ ok: true, total: 2, placements: [{ roomId: "kitchen", quantity: 2 }] });
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: 0 }]).ok).toBe(false);
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: 150 }, { roomId: "kitchen", quantity: 51 }]).ok).toBe(false);
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: 1.5 }]).ok).toBe(false);
    expect(fromRoomQuantities("dining", [{ roomId: "dining", quantity: -1 }]).ok).toBe(false);
  });
  it("changes one room and leaves the others alone", () => {
    expect(setRoomQuantity("dining", 10, placements, "kitchen", 6)).toEqual({ ok: true, total: 12, placements: [{ roomId: "kitchen", quantity: 6 }, { roomId: "study", quantity: 1 }] });
    expect(setRoomQuantity("dining", 10, placements, "dining", 2)).toEqual({ ok: true, total: 7, placements });
    expect(setRoomQuantity("dining", 10, placements, "study", 0)).toEqual({ ok: true, total: 9, placements: [{ roomId: "kitchen", quantity: 4 }] });
    expect(setRoomQuantity("dining", 10, placements, "garage", 3)).toEqual({ ok: true, total: 13, placements: [...placements, { roomId: "garage", quantity: 3 }] });
  });
  it("trims placements from the last room back when the total no longer covers them", () => {
    expect(fitPlacements(10, placements)).toEqual(placements);
    expect(fitPlacements(4, placements)).toEqual([{ roomId: "kitchen", quantity: 4 }]);
    expect(fitPlacements(2, placements)).toEqual([{ roomId: "kitchen", quantity: 2 }]);
  });
});

describe("component products", () => {
  const fabric = { quantityMilli: 2500, unitCostCents: 8_800 };
  const frame = { quantityMilli: 1000, unitCostCents: 120_000 };
  const legs = { quantityMilli: 4000, unitCostCents: 1_250 };
  it("reads and writes quantities in thousandths", () => {
    expect(parseMilli("2.5")).toBe(2500);
    expect(parseMilli("4")).toBe(4000);
    expect(parseMilli("0.125")).toBe(125);
    for (const bad of ["0", "", "1.2345", "-1", "two", "1,5"]) expect(parseMilli(bad)).toBeNull();
    expect(formatMilli(2500)).toBe("2.5");
    expect(formatMilli(4000)).toBe("4");
    expect(formatMilli(125)).toBe("0.125");
  });
  it("costs each component per finished item", () => {
    expect(componentUnitCost(fabric)).toBe(22_000);
    expect(componentUnitCost(legs)).toBe(5_000);
    expect(componentUnitCost({ quantityMilli: 333, unitCostCents: 1_000 })).toBe(333);
    expect(componentUnitCost({ quantityMilli: 1000, unitCostCents: null })).toBeNull();
  });
  it("recalculates quantities and costs when the number of finished items changes", () => {
    expect(componentNeedMilli(fabric, 1)).toBe(2500);
    expect(componentNeedMilli(fabric, 6)).toBe(15_000);
    expect(componentTotalCost(fabric, 6)).toBe(132_000);
    const one = buildUp({ components: [fabric, frame, legs], makingCostCents: 45_000, finishedQuantity: 1 });
    expect(one).toEqual({ perUnitCents: 192_000, componentsPerUnitCents: 147_000, makingPerUnitCents: 45_000, totalCents: 192_000, unpriced: 0 });
    const six = buildUp({ components: [fabric, frame, legs], makingCostCents: 45_000, finishedQuantity: 6 });
    expect(six.perUnitCents).toBe(one.perUnitCents);
    expect(six.totalCents).toBe(1_152_000);
    // The lines add up to the total exactly.
    expect([fabric, frame, legs].reduce((n, c) => n + componentTotalCost(c, 6)!, 0) + 45_000 * 6).toBe(six.totalCents);
  });
  it("leaves out a component with no cost yet and says so", () => {
    const result = buildUp({ components: [fabric, { quantityMilli: 1000, unitCostCents: null }], makingCostCents: null, finishedQuantity: 2 });
    expect(result.perUnitCents).toBe(22_000);
    expect(result.unpriced).toBe(1);
    expect(result.totalCents).toBe(44_000);
  });
  it("adds parts and making to an item's cost, and to its price under cost plus markup", () => {
    const base = { retailCents: 330_000, tradeCents: 220_000, brand: null, category: null, supplierDiscountBps: 0, rules: [] };
    const plain = optionFigures(base);
    const built = optionFigures({ ...base, extraCostCents: 55_000 });
    expect(plain.costCents).toBe(220_000);
    expect(plain.productCostCents).toBe(220_000);
    expect(built.costCents).toBe(275_000);
    // The supplier is still paid for the product alone.
    expect(built.productCostCents).toBe(220_000);
    // At retail the price holds, so the margin drops by the build up before GST.
    expect(built.sellCents).toBe(330_000);
    expect(plain.marginExGstCents! - built.marginExGstCents!).toBe(50_000);
    // Under cost plus 30% the price follows the full cost.
    expect(optionFigures({ ...base, extraCostCents: 55_000, policy: { policy: "markup", adjustBps: 3000 } }).sellCents).toBe(357_500);
    // An exact client price still wins.
    expect(optionFigures({ ...base, extraCostCents: 55_000, overrideCents: 400_000 }).sellCents).toBe(400_000);
  });
});

describe("import: column mapping guesses", () => {
  it("matches common headings and never uses a column twice", () => {
    const m = guessMapping(["Room", "Item Description", "Qty", "Item Code", "Supplier", "SKU", "Product", "Unit Price", "Notes", "Rev"]);
    expect(m).toMatchObject({ room: 0, item: 1, quantity: 2, code: 3, supplier: 4, sku: 5, product: 6, clientPrice: 7, notes: 8, revision: 9 });
    expect(m.scheduleType).toBeNull();
    const used = Object.values(m).filter((v) => v != null);
    expect(new Set(used).size).toBe(used.length);
  });
  it("prefers an exact heading over one that only contains the word", () => {
    const m = guessMapping(["Product Code", "Code", "Name", "Location", "Quantity Required"]);
    expect(m.sku).toBe(0);
    expect(m.code).toBe(1);
    expect(m.item).toBe(2);
    expect(m.room).toBe(3);
    expect(m.quantity).toBe(4);
  });
  it("leaves fields unmapped when nothing fits", () => {
    const m = guessMapping(["Alpha", "Beta", ""]);
    expect(Object.values(m).every((v) => v == null)).toBe(true);
  });
  it("finds the heading row under a title", () => {
    expect(findHeaderRow([["Schedule for the house"], [""], ["Room", "Item"], ["Living", "Sofa"]])).toBe(2);
    expect(findHeaderRow([["Room", "Item"]])).toBe(0);
  });
  it("reads schedules and categories however they are written", () => {
    expect(readScheduleType("FF&E")).toBe("ffe");
    expect(readScheduleType("Lighting")).toBe("lighting");
    expect(readScheduleType("plumbing")).toBeNull();
    expect(readCategory("Rugs")).toBe("rug");
    expect(readCategory("Window Treatment")).toBe("window");
    expect(readCategory("Spaceship")).toBeNull();
  });
});

describe("import: reading rows", () => {
  const rows = [
    ["Room", "Item", "Qty", "Code", "Price", "Type", "Category", "SKU"],
    ["Living Room", "Sofa", "1", "ff1", "5,500", "FF&E", "", "S-1"],
    ["living room", "Floor Lamp", "two", "LT-01", "abc", "Lighting", "Lights", ""],
    ["", "", "", "", "", "", "", ""],
    ["Study", "", "1", "", "", "", "", ""],
    ["", "Rug", "", "FF-01", "", "Plumbing", "Carpet", ""],
  ];
  const mapping = guessMapping(rows[0]);
  const read = readRows(rows, mapping, { headerRow: 0, defaultRoom: "Unsorted", defaultType: "ffe" });

  it("reads good rows and tidies codes and prices", () => {
    expect(read[0]).toMatchObject({ line: 2, room: "Living Room", item: "Sofa", quantity: 1, code: "FF-01", clientPriceCents: 550_000, scheduleType: "ffe", sku: "S-1", errors: [], warnings: [] });
  });
  it("flags what it had to put right and still brings the row in", () => {
    expect(read[1]).toMatchObject({ item: "Floor Lamp", quantity: 1, scheduleType: "lighting", category: "lighting", clientPriceCents: null, errors: [] });
    expect(read[1].warnings).toEqual(['Quantity "two" is not a whole number from 1 to 200, so 1 is used', 'Price "abc" could not be read and is left out']);
  });
  it("skips empty rows, refuses rows with no item and uses the default room and schedule", () => {
    expect(read).toHaveLength(4);
    expect(read[2].errors).toEqual(["No item name"]);
    expect(read[3]).toMatchObject({ room: "Unsorted", item: "Rug", scheduleType: "ffe", category: null });
    expect(read[3].warnings).toHaveLength(2);
    expect(importSummary(read)).toEqual({ rows: 4, ready: 3, skipped: 1, flagged: 2 });
  });
  it("lists the rooms to create, matching existing rooms whatever the capitals", () => {
    expect(roomsInFile(read, [{ id: "r1", name: "Living Room" }])).toEqual([
      { name: "Living Room", existingId: "r1", rows: 2 },
      { name: "Unsorted", existingId: null, rows: 1 },
    ]);
  });
  it("finds codes that clash in the file or with the project", () => {
    expect([...clashingCodes(read, [])]).toEqual(["FF-01"]);
    expect([...clashingCodes(read.slice(1, 2), ["lt-1"])]).toEqual(["LT-01"]);
    expect(clashingCodes(read.slice(0, 2), ["FF-09"]).size).toBe(0);
  });
});

describe("import: matching products", () => {
  const catalogue = [
    { variantId: "v1", sku: "S-1", name: "Linen Sofa", supplier: "Coast" },
    { variantId: "v2", sku: "S-2", name: "Linen Sofa", supplier: "Harbour" },
    { variantId: "v3", sku: null, name: "Oak Table", supplier: "Coast" },
    { variantId: "v4", sku: "DUP", name: "Lamp A", supplier: "Coast" },
    { variantId: "v5", sku: "dup", name: "Lamp B", supplier: "Harbour" },
  ];
  it("matches on supplier code first", () => {
    expect(matchProduct({ sku: " s-1 ", product: "Something Else", supplier: "" }, catalogue)).toEqual({ variantId: "v1", by: "sku" });
  });
  it("uses the supplier to settle a code or a name shared by two products", () => {
    expect(matchProduct({ sku: "DUP", product: "", supplier: "harbour" }, catalogue)).toEqual({ variantId: "v5", by: "sku" });
    expect(matchProduct({ sku: "DUP", product: "", supplier: "" }, catalogue)).toBeNull();
    expect(matchProduct({ sku: "", product: "linen sofa", supplier: "Coast" }, catalogue)).toEqual({ variantId: "v1", by: "name" });
    expect(matchProduct({ sku: "", product: "Linen Sofa", supplier: "" }, catalogue)).toBeNull();
  });
  it("matches on an exact name and never on a near miss", () => {
    expect(matchProduct({ sku: "", product: "OAK  TABLE", supplier: "" }, catalogue)).toEqual({ variantId: "v3", by: "name" });
    expect(matchProduct({ sku: "", product: "Oak", supplier: "" }, catalogue)).toBeNull();
    expect(matchProduct({ sku: "", product: "", supplier: "" }, catalogue)).toBeNull();
  });
});

describe("view configuration", () => {
  const option = (over: Partial<OptionView> = {}): OptionView => ({ id: "o", productId: "p", variantId: "v", title: "Thing", brand: null, category: null, supplierName: "Coast", sku: null, leadTimeDays: null, imageUrl: null, sellCents: 110_000, costCents: 66_000, marginCents: 40_000, priced: true, fitScore: 80, reason: null, selected: true, locked: false, warning: null, late: null, fit: null, ...over });
  const item = (id: string, roomId: string, over: Partial<ItemView> = {}): ItemView => ({ id, roomId, name: id, quantity: 1, searchTerms: "", notes: "", clientPrice: "", approved: false, ordered: false, options: [option()], scheduleType: "ffe", category: null, docCode: null, revision: null, custom: {}, placements: [], components: [], makingCost: "", buildUpCents: null, ...over });
  const view: ScheduleView = {
    projectId: "p",
    budgetCents: null,
    gstInclusive: true,
    targetMarginBps: 2500,
    rooms: [
      { id: "r1", name: "Dining", budgetCents: null, items: [item("chair", "r1", { quantity: 10, placements: [{ roomId: "r2", quantity: 4 }], revision: "B" }), item("pendant", "r1", { scheduleType: "lighting", category: "lighting", options: [option({ supplierName: "Lumen", locked: true })] })] },
      { id: "r2", name: "Kitchen", budgetCents: null, items: [item("stool", "r2", { options: [option({ selected: false })] })] },
      { id: "r3", name: "Study", budgetCents: null, items: [] },
    ],
  };
  const fields = builtInFields;

  it("starts each layout and schedule with its own columns", () => {
    expect(presetConfig().columns).toEqual(scheduleColumns.all);
    expect(presetConfig("financial").columns).toEqual(financialColumns);
    expect(presetConfig("schedule", "lighting").columns).toContain(fieldColumnKey("spec.lighting.wattage"));
    expect(withLayout(presetConfig(), "financial").columns).toEqual(financialColumns);
    expect(withLayout(withLayout(presetConfig(), "financial"), "schedule").columns).toEqual(scheduleColumns.all);
    // Cards and List keep the columns, so going back to Schedule shows what was there.
    const custom = { ...presetConfig(), columns: ["item", "qty"] };
    expect(withLayout(withLayout(custom, "cards"), "schedule").columns).toEqual(["item", "qty"]);
    expect(withScheduleType(presetConfig(), "joinery").columns).toEqual(scheduleColumns.joinery);
    expect(withScheduleType(presetConfig("financial"), "joinery").columns).toEqual(financialColumns);
  });
  it("shows, hides and reorders columns, and never hides Item", () => {
    expect(toggleColumn(["image", "item", "qty"], "qty")).toEqual(["image", "item"]);
    expect(toggleColumn(["image", "item"], "supplier")).toEqual(["image", "item", "supplier"]);
    expect(toggleColumn(["image", "item"], "item")).toEqual(["image", "item"]);
    expect(moveColumn(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveColumn(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveColumn(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveColumn(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
    expect(moveColumn(["a", "b"], "z", 1)).toEqual(["a", "b"]);
  });
  it("caps the List view at six extra fields", () => {
    let chosen: string[] = [];
    for (const key of ["room", "supplier", "brand", "sku", "category", "type", "revision"]) chosen = toggleListField(chosen, key);
    expect(chosen).toHaveLength(MAX_LIST_FIELDS);
    expect(chosen).not.toContain("revision");
    expect(toggleListField(chosen, "room")).toHaveLength(5);
    const columns = viewColumns({ ...presetConfig("list"), listFields: [...chosen, "revision", "lead"] }, { canSeeCosts: true, fields });
    expect(columns.map((c) => c.key)).toEqual(["code", "item", ...chosen, "qty", "price", "status"]);
  });
  it("resolves columns for the person looking: no costs for those who may not see them, unknown keys dropped", () => {
    const config = { ...presetConfig(), columns: ["image", "item", "cost", "margin", "nonsense", "f:spec.rug.pile", "f:custom.gone", "item"] };
    expect(viewColumns(config, { canSeeCosts: true, fields }).map((c) => c.key)).toEqual(["image", "item", "cost", "margin", "f:spec.rug.pile"]);
    expect(viewColumns(config, { canSeeCosts: false, fields }).map((c) => c.key)).toEqual(["image", "item", "f:spec.rug.pile"]);
    expect(viewColumns({ ...presetConfig("financial") }, { canSeeCosts: false, fields }).map((c) => c.key)).toEqual(["code", "item", "qty", "price", "budgetShare"]);
    // Item is put back if a saved view lost it.
    expect(viewColumns({ ...presetConfig(), columns: ["qty"] }, { canSeeCosts: true, fields }).map((c) => c.key)).toEqual(["item", "qty"]);
    expect(availableColumns({ canSeeCosts: false, fields }).some((c) => c.costOnly)).toBe(false);
    expect(resolveColumns(["item", "item"], { canSeeCosts: true, fields })).toHaveLength(1);
  });
  it("reads a saved configuration back and forgives a broken one", () => {
    expect(readConfig(null)).toEqual(presetConfig());
    expect(readConfig({ layout: "sideways" })).toEqual(presetConfig());
    const saved = { ...presetConfig("list", "lighting"), listFields: ["a", "b", "c", "d", "e", "f", "g", "a"], groupBy: "supplier" as const };
    const read = readConfig(JSON.parse(JSON.stringify(saved)));
    expect(read.listFields).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(read.groupBy).toBe("supplier");
    expect(read.scheduleType).toBe("lighting");
    expect(readConfig({ ...presetConfig(), columns: [] }).columns).toEqual(scheduleColumns.all);
    expect(sameConfig(readConfig(presetConfig()), presetConfig())).toBe(true);
    expect(sameConfig(presetConfig(), presetConfig("cards"))).toBe(false);
  });
  it("groups by room with each room's own quantity, and keeps empty rooms while nothing is filtered", () => {
    const groups = groupLines(view, presetConfig());
    expect(groups.map((g) => [g.label, g.lines.map((l) => `${l.item.id}x${l.quantity}`)])).toEqual([
      ["Dining", ["chairx6", "pendantx1"]],
      ["Kitchen", ["stoolx1", "chairx4"]],
      ["Study", []],
    ]);
    expect(groups[0].room?.id).toBe("r1");
  });
  it("groups by supplier, category, status and revision with each item once", () => {
    const by = (groupBy: "supplier" | "category" | "status" | "revision") => groupLines(view, { ...presetConfig(), groupBy }).map((g) => [g.label, g.lines.map((l) => `${l.item.id}x${l.quantity}`)]);
    expect(by("supplier")).toEqual([
      ["Coast", ["chairx10"]],
      ["Lumen", ["pendantx1"]],
      ["No Supplier Yet", ["stoolx1"]],
    ]);
    expect(by("category")).toEqual([
      ["Lighting", ["pendantx1"]],
      ["No Category", ["chairx10", "stoolx1"]],
    ]);
    expect(by("status")).toEqual([
      ["Not Chosen", ["stoolx1"]],
      ["Chosen", ["chairx10"]],
      ["Locked", ["pendantx1"]],
    ]);
    expect(by("revision")).toEqual([
      ["Revision B", ["chairx10"]],
      ["No Revision", ["pendantx1", "stoolx1"]],
    ]);
  });
  it("adds up to the same project total however it is grouped", () => {
    const total = sumLines(itemLines(view)).sellCents;
    for (const groupBy of ["room", "supplier", "category", "status", "revision"] as const) {
      const groups = groupLines(view, { ...presetConfig(), groupBy });
      expect(groups.reduce((n, g) => n + sumLines(g.lines).sellCents, 0)).toBe(total);
    }
    expect(total).toBe(11 * 110_000);
  });
  it("filters by schedule, room, supplier and status, and hides rooms left empty by a filter", () => {
    const lighting = groupLines(view, { ...presetConfig(), scheduleType: "lighting" });
    expect(lighting.map((g) => [g.label, g.lines.length])).toEqual([
      ["Dining", 1],
      ["Kitchen", 0],
      ["Study", 0],
    ]);
    const locked = groupLines(view, { ...presetConfig(), filters: { ...noFilters(), statuses: ["locked"] } });
    expect(locked.map((g) => g.label)).toEqual(["Dining"]);
    const kitchen = groupLines(view, { ...presetConfig(), filters: { ...noFilters(), rooms: ["r2"] } });
    expect(kitchen.map((g) => [g.label, g.lines.length])).toEqual([["Kitchen", 2]]);
    const config = { ...presetConfig(), filters: { ...noFilters(), suppliers: [""] } };
    expect(itemLines(view).filter((l) => lineMatches(l, config)).map((l) => l.item.id)).toEqual(["stool"]);
    expect(filterCount(config.filters)).toBe(1);
  });
  it("offers the filter values that are on the schedule", () => {
    const choices = filterChoices(view);
    expect(choices.rooms.map((c) => c.label)).toEqual(["Dining", "Kitchen", "Study"]);
    expect(choices.suppliers.map((c) => c.label)).toEqual(["Coast", "Lumen", "No Supplier Yet"]);
    expect(choices.categories.map((c) => c.label)).toEqual(["Lighting", "No Category"]);
    expect(choices.revisions.map((c) => c.label)).toEqual(["Revision B", "No Revision"]);
    expect(choices.statuses).toHaveLength(5);
  });
  it("opens a person's own default view before the team's", () => {
    const v = (over: Partial<SavedView>): SavedView => ({ id: "x", name: "View", scope: "personal", isDefault: false, mine: true, config: presetConfig(), ...over });
    expect(initialView([])).toBeNull();
    expect(initialView([v({ id: "a" })])).toBeNull();
    expect(initialView([v({ id: "team", scope: "team", isDefault: true, mine: false }), v({ id: "own", isDefault: true })])?.id).toBe("own");
    expect(initialView([v({ id: "team", scope: "team", isDefault: true, mine: false }), v({ id: "own" })])?.id).toBe("team");
  });
});

describe("excel export", () => {
  const option = (over: Partial<OptionView> = {}): OptionView => ({ id: "o", productId: "p", variantId: "v", title: "Woven Chair", brand: null, category: null, supplierName: "Coast", sku: "WC-1", leadTimeDays: 42, imageUrl: null, sellCents: 110_000, costCents: 66_000, marginCents: 40_000, priced: true, fitScore: 80, reason: null, selected: true, locked: false, warning: null, late: null, fit: null, ...over });
  const item = (id: string, roomId: string, over: Partial<ItemView> = {}): ItemView => ({ id, roomId, name: id, quantity: 1, searchTerms: "", notes: "", clientPrice: "", approved: false, ordered: false, options: [option()], scheduleType: "ffe", category: null, docCode: null, revision: null, custom: {}, placements: [], components: [], makingCost: "", buildUpCents: null, ...over });
  const view: ScheduleView = {
    projectId: "p",
    budgetCents: 2_000_000,
    gstInclusive: true,
    targetMarginBps: 2500,
    rooms: [
      { id: "r1", name: "Dining / Kitchen", budgetCents: 1_000_000, items: [item("Chair", "r1", { quantity: 10, docCode: "FF-01", placements: [{ roomId: "r2", quantity: 4 }] }), item("Pendant", "r1", { scheduleType: "lighting", category: "lighting", custom: { "spec.lighting.wattage": 9 } })] },
      { id: "r2", name: "Dining : Kitchen", budgetCents: null, items: [] },
      { id: "r3", name: "Study", budgetCents: null, items: [] },
    ],
  };

  it("makes sheet names Excel accepts and never repeats one", () => {
    const used = new Set<string>(["summary"]);
    expect(sheetName("Dining / Kitchen", used)).toBe("Dining Kitchen");
    expect(sheetName("Dining : Kitchen", used)).toBe("Dining Kitchen 2");
    expect(sheetName("Summary", used)).toBe("Summary 2");
    expect(sheetName("A very long room name that goes on and on and on", used)).toHaveLength(31);
    expect(sheetName("[]", used)).toBe("Sheet");
  });
  it("has a summary sheet and one sheet for each room with something in it", () => {
    const sheets = buildWorkbook(view, { costs: true, fields: builtInFields, scheduleType: "all" });
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Dining Kitchen", "Dining Kitchen 2"]);
    const [summary, dining, kitchen] = sheets;
    // Rooms add up to the project, with the chairs split six and four.
    expect(summary.rows.map((r) => r[0])).toEqual(["Dining / Kitchen", "Dining : Kitchen", "Study"]);
    const client = summary.columns.findIndex((c) => c.header === "Client Total Including GST");
    expect(summary.rows.map((r) => r[client])).toEqual([7700, 4400, 0]);
    expect(summary.totals?.[client]).toBe(12_100);
    expect(summary.totals?.[1]).toBe(2);
    const qty = dining.columns.findIndex((c) => c.header === "Qty");
    expect(dining.rows.map((r) => r[qty])).toEqual([6, 1]);
    expect(kitchen.rows.map((r) => [r[1], r[qty]])).toEqual([["Chair (also used here)", 4]]);
    // Only specification columns with a value appear.
    expect(dining.columns.map((c) => c.header)).toContain("Wattage (W)");
    expect(kitchen.columns.map((c) => c.header)).not.toContain("Wattage (W)");
    expect(dining.totals?.[dining.columns.findIndex((c) => c.header === "Client Total")]).toBe(7700);
  });
  it("leaves trade cost and margin out unless they are asked for", () => {
    const withCosts = buildWorkbook(view, { costs: true, fields: [], scheduleType: "all" });
    const without = buildWorkbook(view, { costs: false, fields: [], scheduleType: "all" });
    const headers = (sheets: typeof without) => sheets.flatMap((s) => s.columns.map((c) => c.header));
    expect(headers(withCosts)).toContain("Cost Total");
    for (const header of headers(without)) expect(header).not.toMatch(/cost|margin/i);
  });
  it("exports one schedule on its own", () => {
    const sheets = buildWorkbook(view, { costs: false, fields: builtInFields, scheduleType: "lighting" });
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Dining Kitchen"]);
    expect(sheets[1].rows).toHaveLength(1);
    expect(sheets[0].title).toBe("Lighting Summary");
  });
  it("writes a real workbook that reads back as the same rows", async () => {
    const sheets = buildWorkbook(view, { costs: true, fields: builtInFields, scheduleType: "all" });
    const file = await writeWorkbook(sheets, { projectName: "Test Project", studioName: "Test Studio" });
    expect(file.subarray(0, 2).toString()).toBe("PK");
    const rows = await readWorkbook(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, 100);
    expect(rows[0][0]).toBe("Test Project, Summary");
    expect(rows[2].slice(0, 3)).toEqual(["Room", "Items", "Chosen"]);
    expect(rows[3][0]).toBe("Dining / Kitchen");
    // The heading row is found under the two title rows, and its columns are guessed.
    expect(findHeaderRow(rows)).toBe(2);
    expect(guessMapping(rows[2]).room).toBe(0);
  });
});
