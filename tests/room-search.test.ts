import { describe, expect, it } from "vitest";
import { leadDaysFromText, leadTimeOf, similarFaster, similarForLess, savingText, soonerText } from "@/lib/catalogue/alternatives";
import { budgetFit, clientPrice, fitLines, fitScore, forRoom, keepWhenFitsOnly, remainingBudget, roomSizeText, sizeFit, styleCloseness, styleLabel, type RoomRanking } from "@/lib/catalogue/room-fit";
import { buildCatalogueSuggestions, mergeSameProduct, readSuggestion, sameProduct } from "@/lib/catalogue/suggestions";
import { formatMoney } from "@/lib/pricing/money";

const lounge = { lengthMm: 6200, widthMm: 4500, heightMm: 2700 };

describe("does a product fit the room", () => {
  it("fits a sofa with a walkway in front of it", () => {
    expect(sizeFit({ widthMm: 2400, depthMm: 1000, heightMm: 800 }, lounge, "sofa Byron Sofa")).toBe("fits");
  });

  it("turns the piece to fit the other way", () => {
    // 5 m wide only fits along the 6.2 m wall; its 1 m depth plus the walkway fits across 4.5 m.
    expect(sizeFit({ widthMm: 5000, depthMm: 1000, heightMm: 800 }, lounge, "sofa Modular")).toBe("fits");
  });

  it("counts the walkway, so a piece filling the room is too big", () => {
    expect(sizeFit({ widthMm: 6000, depthMm: 4000, heightMm: 800 }, lounge, "bed King Bed")).toBe("too_big");
  });

  it("lets a rug fill the floor, since it needs no walkway", () => {
    expect(sizeFit({ widthMm: 4000, depthMm: 4300, heightMm: 10 }, lounge, "rug Wool Rug")).toBe("fits");
  });

  it("is too big when taller than the ceiling", () => {
    expect(sizeFit({ widthMm: 1000, depthMm: 400, heightMm: 2800 }, lounge, "bookcase Tall Shelf")).toBe("too_big");
  });

  it("says nothing when either size is unknown", () => {
    expect(sizeFit({ widthMm: null, depthMm: 900, heightMm: null }, lounge, "sofa")).toBeNull();
    expect(sizeFit({ widthMm: 2000, depthMm: 900, heightMm: 800 }, { lengthMm: 6200, widthMm: null, heightMm: null }, "sofa")).toBeNull();
  });
});

describe("budget math", () => {
  it("leaves the room's budget less what is chosen, with the item's own choice added back", () => {
    expect(remainingBudget({ roomBudgetCents: 2_000_000, roomSpentCents: 1_300_000, itemSpentCents: 140_000 })).toBe(840_000);
    expect(remainingBudget({ roomBudgetCents: null, roomSpentCents: 500 })).toBeNull();
  });

  it("is within budget up to the last cent, and over by the difference", () => {
    const limit = { remainingCents: 100_000, includesGst: true, quantity: 1 };
    expect(budgetFit(100_000, limit)).toEqual({ within: true });
    expect(budgetFit(220_000, limit)).toEqual({ within: false, overByCents: 120_000 });
  });

  it("counts every one the item needs", () => {
    expect(budgetFit(60_000, { remainingCents: 100_000, includesGst: true, quantity: 2 })).toEqual({ within: false, overByCents: 20_000 });
  });

  it("compares before GST when the budget was entered before GST", () => {
    // $1,100 including GST is $1,000 before GST.
    expect(budgetFit(110_000, { remainingCents: 100_000, includesGst: false, quantity: 1 })).toEqual({ within: true });
  });

  it("says nothing without a price or a budget", () => {
    expect(budgetFit(null, { remainingCents: 1, includesGst: true, quantity: 1 })).toBeNull();
    expect(budgetFit(100, null)).toBeNull();
  });

  it("prices for the client by the project's pricing", () => {
    const p = { minRetailCents: 100_000, minTradeCents: null, brand: "Nord", category: null, supplierDiscountBps: 3000 };
    expect(clientPrice(p, [], { policy: "retail", adjustBps: 0 })).toBe(100_000);
    expect(clientPrice(p, [], { policy: "discount", adjustBps: 1000 })).toBe(90_000);
    // Trade cost $700 from the supplier discount, plus 20%.
    expect(clientPrice(p, [], { policy: "markup", adjustBps: 2000 })).toBe(84_000);
    // A brand rule wins over the supplier discount.
    expect(clientPrice(p, [{ matchType: "brand", matchValue: "nord", discountBps: 5000 }], { policy: "markup", adjustBps: 2000 })).toBe(60_000);
  });
});

describe("fit score and ordering", () => {
  it("adds for fitting and budget, takes away for too big and over, and adds a close look", () => {
    expect(fitScore({ size: "fits", budget: { within: true }, style: 1 })).toBeCloseTo(1);
    expect(fitScore({ size: "too_big", budget: { within: false, overByCents: 1 }, style: null })).toBeCloseTo(-0.7);
    expect(fitScore({ size: null, budget: null, style: 0.5 })).toBeCloseTo(0.15);
  });

  it("keeps unknown sizes and prices when showing only what fits", () => {
    expect(keepWhenFitsOnly({ size: null, budget: null })).toBe(true);
    expect(keepWhenFitsOnly({ size: "too_big", budget: { within: true } })).toBe(false);
    expect(keepWhenFitsOnly({ size: "fits", budget: { within: false, overByCents: 5 } })).toBe(false);
  });

  const item = (id: string, score: number, widthMm: number, price: number) => ({ id, name: id, score, productType: "sofa", widthMm, depthMm: 900, heightMm: 800, price, minTradeCents: null, brand: null, category: null, supplierId: "s", supplierDiscountBps: 0 });
  const ranking: RoomRanking = { size: lounge, budget: { remainingCents: 300_000, includesGst: true, quantity: 1 }, policy: { policy: "retail", adjustBps: 0 }, rules: [], closeness: new Map([["c", 1]]), fitsOnly: false };

  it("puts what suits the room first within Best Match", () => {
    const list = [item("a", 1, 9000, 100_000), item("b", 1, 2000, 200_000), item("c", 1, 2000, 100_000)];
    expect(forRoom(list, ranking, true).map((i) => i.id)).toEqual(["c", "b", "a"]);
  });

  it("does not let the room outrank a much closer text match", () => {
    const list = [item("strong", 2, 9000, 900_000), item("weak", 1, 2000, 100_000)];
    expect(forRoom(list, ranking, true)[0].id).toBe("strong");
  });

  it("keeps the order for other sorts, but still leaves out what does not fit when asked", () => {
    const list = [item("a", 1, 9000, 100_000), item("c", 1, 2000, 100_000)];
    expect(forRoom(list, ranking, false).map((i) => i.id)).toEqual(["a", "c"]);
    expect(forRoom(list, { ...ranking, fitsOnly: true }, false).map((i) => i.id)).toEqual(["c"]);
  });

  it("makes no change without a room", () => {
    const list = [item("a", 1, 9000, 100_000)];
    expect(forRoom(list, null, true)).toBe(list);
  });
});

describe("words for the card and the bar", () => {
  it("writes the fit line", () => {
    expect(fitLines({ size: "fits", budget: { within: true } }, formatMoney)).toEqual([
      { text: "Fits the room", good: true },
      { text: "Within budget", good: true },
    ]);
    expect(fitLines({ size: "too_big", budget: { within: false, overByCents: 120_000 } }, formatMoney)).toEqual([
      { text: "Too big for the room", good: false },
      { text: "Over budget by $1,200", good: false },
    ]);
    expect(fitLines({ size: null, budget: null }, formatMoney)).toEqual([]);
  });

  it("writes the room size, style and closeness", () => {
    expect(roomSizeText(lounge)).toBe("6.2 x 4.5 m");
    expect(roomSizeText({ lengthMm: null, widthMm: 4500, heightMm: null })).toBeNull();
    expect(styleLabel(["relaxed coastal", "soft Hamptons", "airy"])).toBe("Relaxed Coastal, Soft Hamptons");
    expect(styleLabel([])).toBeNull();
    const near = styleCloseness([
      { id: "a", distance: 0.4 },
      { id: "b", distance: 0.5 },
      { id: "c", distance: 0.45 },
    ]);
    expect([near.get("a"), near.get("b"), near.get("c")]).toEqual([1, 0, 0.5]);
  });
});

describe("similar for less and faster", () => {
  const base = { priceCents: 200_000, leadDays: 70, inStock: false };
  const c = (id: string, distance: number, priceCents: number | null, leadDays: number | null, available = true) => ({ id, distance, priceCents, available, ...leadTimeOf({ noted: null, supplierDays: leadDays }) });

  it("keeps lower prices only, closest first, with the saving", () => {
    const rows = similarForLess(base, [c("far", 0.3, 100_000, null), c("dearer", 0.1, 250_000, null), c("same", 0.15, 200_000, null), c("near", 0.2, 136_000, null), c("unpriced", 0.05, null, null)]);
    expect(rows.map((r) => [r.id, r.savingCents])).toEqual([
      ["near", 64_000],
      ["far", 100_000],
    ]);
    expect(savingText(64_000)).toBe("$640 less");
  });

  it("finds nothing cheaper when this product has no price", () => {
    expect(similarForLess({ ...base, priceCents: null }, [c("a", 0.1, 1, null)])).toEqual([]);
  });

  it("keeps in stock and at least two weeks quicker, from available products", () => {
    const rows = similarFaster(base, [c("stock", 0.3, 1, 0), c("week", 0.1, 1, 63), c("three", 0.2, 1, 49), c("gone", 0.05, 1, 0, false), c("unknown", 0.15, 1, null)]);
    expect(rows.map((r) => [r.id, soonerText(r.soonerDays)])).toEqual([
      ["three", "3 weeks sooner"],
      ["stock", "In stock"],
    ]);
  });

  it("only offers in stock products when this one's lead time is unknown, and nothing quicker than in stock", () => {
    expect(similarFaster({ ...base, leadDays: null }, [c("stock", 0.3, 1, 0), c("short", 0.1, 1, 7)]).map((r) => r.id)).toEqual(["stock"]);
    expect(similarFaster({ priceCents: 1, leadDays: 0, inStock: true }, [c("stock", 0.3, 1, 0)])).toEqual([]);
  });

  it("caps each row at six", () => {
    const many = Array.from({ length: 9 }, (_, i) => c(`p${i}`, i / 10, 1000, 0));
    expect(similarForLess(base, many)).toHaveLength(6);
    expect(similarFaster(base, many)).toHaveLength(6);
  });

  it("reads lead times noted on a product", () => {
    expect(leadDaysFromText("6 to 8 weeks")).toBe(56);
    expect(leadDaysFromText("4-6 wks")).toBe(42);
    expect(leadDaysFromText("10 days")).toBe(10);
    expect(leadDaysFromText("In stock now")).toBe(0);
    expect(leadDaysFromText("call us")).toBeNull();
    expect(leadTimeOf({ noted: null, supplierDays: 28 })).toEqual({ leadDays: 28, inStock: false });
    expect(leadTimeOf({ noted: "ready to ship", supplierDays: 28 })).toEqual({ leadDays: 0, inStock: true });
  });
});

describe("search suggestions with fuller rows", () => {
  const light = (id: string, supplierName: string, extra: object = {}) => ({ id, name: "Blacksmith Wall Light", image: null, supplierName, price: 49_100, imageUrl: "https://cdn.example.com/a/blacksmith-black.jpg?v=2", ...extra });

  it("treats the same name and picture at two suppliers as one product", () => {
    expect(sameProduct(light("a", "Light Co"), light("b", "Lighterior", { imageUrl: "https://other.example.com/blacksmith-black.jpg" }))).toBe(true);
    expect(sameProduct(light("a", "Light Co"), light("b", "Light Co"))).toBe(false);
    // Each supplier puts its own prefix on the maker's file name.
    expect(sameProduct(light("a", "Light Co", { imageUrl: "https://a/lightco-blacksmith1-obk.jpg?v=1" }), light("b", "Lighterior", { imageUrl: "https://b/lighterior-qn-blacksmith1-obk_off.jpg?v=2" }))).toBe(true);
    expect(sameProduct(light("a", "Light Co", { imageUrl: "https://a/lightco-blacksmith1-obk.jpg" }), light("b", "Lighterior", { imageUrl: "https://b/lighterior-harbour-white.jpg" }))).toBe(false);
    expect(sameProduct(light("a", "Light Co", { widthMm: 100, depthMm: 100, heightMm: 300 }), light("b", "Lighterior", { imageUrl: "https://x/y.jpg", widthMm: 120, depthMm: 100, heightMm: 300 }))).toBe(false);
  });

  it("shows one row with the other supplier as Also at, and See All at the foot", () => {
    const merged = mergeSameProduct([light("a", "Light Co"), light("b", "Lighterior")]);
    expect(merged).toHaveLength(1);
    const list = buildCatalogueSuggestions({ types: [], suppliers: [], brands: [], colours: [], materials: [], products: [light("a", "Light Co"), light("b", "Lighterior")], total: 214 }, "blacksmith");
    expect(list.map((s) => s.id)).toEqual(["product:a", "all:blacksmith"]);
    expect(list[0].product?.alsoAt).toEqual({ id: "b", supplierName: "Lighterior", price: "$491" });
    expect(list[1]).toMatchObject({ label: "See All 214 Results", footer: true });
    expect(readSuggestion("all:blacksmith")).toEqual({ kind: "all", value: "blacksmith" });
  });
});
