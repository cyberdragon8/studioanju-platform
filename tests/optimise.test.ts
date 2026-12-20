import { describe, expect, it } from "vitest";
import { optimise, type OptOption, type OptRoom } from "@/lib/pricing/optimise";

const opt = (id: string, sell: number, margin: number, fit = 80): OptOption => ({ id, sellCents: sell, marginCents: margin, fit });

// Tries every combination. Ranks plans the same way: most slots filled, then margin, then fit.
function bruteForce(rooms: OptRoom[], budget: number | null, minFit: number) {
  const slots = rooms.flatMap((room) => room.slots.map((slot) => ({ room, slot })));
  let best = { filled: -1, margin: -1 };
  const walk = (i: number, spendByRoom: Map<string, number>, total: number, filled: number, margin: number) => {
    if (budget != null && total > budget) return;
    if (i === slots.length) {
      if (filled > best.filled || (filled === best.filled && margin > best.margin)) best = { filled, margin };
      return;
    }
    const { room, slot } = slots[i];
    const locked = slot.lockedOptionId ? slot.options.filter((o) => o.id === slot.lockedOptionId) : null;
    if (!locked) walk(i + 1, spendByRoom, total, filled, margin);
    for (const o of locked ?? slot.options.filter((x) => x.fit >= minFit)) {
      const cost = o.sellCents * slot.quantity;
      const roomSpend = (spendByRoom.get(room.id) ?? 0) + cost;
      if (room.budgetCents != null && roomSpend > room.budgetCents) continue;
      walk(i + 1, new Map(spendByRoom).set(room.id, roomSpend), total + cost, filled + 1, margin + o.marginCents * slot.quantity);
    }
  };
  walk(0, new Map(), 0, 0, 0);
  return best;
}

describe("optimise", () => {
  it("picks the higher margin option when both fit the budget", () => {
    const rooms: OptRoom[] = [{ id: "r", budgetCents: null, slots: [{ id: "sofa", quantity: 1, lockedOptionId: null, options: [opt("a", 3000, 300), opt("b", 3500, 1400)] }] }];
    expect(optimise(rooms, 5000).choices).toEqual({ sofa: "b" });
  });

  it("trades down on one item so every slot can be filled", () => {
    const rooms: OptRoom[] = [
      {
        id: "r",
        budgetCents: null,
        slots: [
          { id: "sofa", quantity: 1, lockedOptionId: null, options: [opt("s-cheap", 2000, 200), opt("s-dear", 4000, 1600)] },
          { id: "rug", quantity: 1, lockedOptionId: null, options: [opt("r-cheap", 1000, 100), opt("r-dear", 2500, 1000)] },
        ],
      },
    ];
    const result = optimise(rooms, 5000);
    expect(result.choices).toEqual({ sofa: "s-dear", rug: "r-cheap" });
    expect(result.sellCents).toBe(5000);
    expect(result.marginCents).toBe(1700);
    expect(result.unfilled).toEqual([]);
  });

  it("never exceeds the project budget or a room budget", () => {
    const rooms: OptRoom[] = [
      { id: "living", budgetCents: 3000, slots: [{ id: "sofa", quantity: 1, lockedOptionId: null, options: [opt("a", 2900, 500), opt("b", 3100, 2000)] }] },
      { id: "dining", budgetCents: 4000, slots: [{ id: "chairs", quantity: 4, lockedOptionId: null, options: [opt("c", 900, 300), opt("d", 1100, 500)] }] },
    ];
    const result = optimise(rooms, 6500);
    expect(result.choices).toEqual({ sofa: "a", chairs: "c" });
    expect(result.sellCents).toBeLessThanOrEqual(6500);
  });

  it("keeps locked choices and works around them", () => {
    const rooms: OptRoom[] = [
      {
        id: "r",
        budgetCents: null,
        slots: [
          { id: "sofa", quantity: 1, lockedOptionId: "s-cheap", options: [opt("s-cheap", 2000, 100), opt("s-dear", 2100, 1500)] },
          { id: "rug", quantity: 1, lockedOptionId: null, options: [opt("r1", 1000, 100), opt("r2", 3000, 1200)] },
        ],
      },
    ];
    expect(optimise(rooms, 5000).choices).toEqual({ sofa: "s-cheap", rug: "r2" });
  });

  it("reports when locked items alone are over budget", () => {
    const rooms: OptRoom[] = [{ id: "r", budgetCents: null, slots: [{ id: "sofa", quantity: 1, lockedOptionId: "a", options: [opt("a", 9000, 100)] }] }];
    expect(optimise(rooms, 5000).feasible).toBe(false);
  });

  it("leaves out options below the minimum style fit, and leaves a slot empty rather than break the budget", () => {
    const rooms: OptRoom[] = [
      {
        id: "r",
        budgetCents: null,
        slots: [
          { id: "sofa", quantity: 1, lockedOptionId: null, options: [opt("poor-fit", 1000, 900, 40), opt("good-fit", 1000, 200, 85)] },
          { id: "art", quantity: 1, lockedOptionId: null, options: [opt("too-dear", 9000, 4000, 90)] },
        ],
      },
    ];
    const result = optimise(rooms, 5000, 60);
    expect(result.choices).toEqual({ sofa: "good-fit" });
    expect(result.unfilled).toEqual(["art"]);
  });

  it("uses style fit to break a tie on margin", () => {
    const rooms: OptRoom[] = [{ id: "r", budgetCents: null, slots: [{ id: "lamp", quantity: 1, lockedOptionId: null, options: [opt("a", 500, 200, 70), opt("b", 500, 200, 95)] }] }];
    expect(optimise(rooms, 1000).choices).toEqual({ lamp: "b" });
  });

  it("matches an exhaustive search on many random small cases", () => {
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let round = 0; round < 150; round++) {
      const rooms: OptRoom[] = Array.from({ length: 1 + rand(2) }, (_, r) => ({
        id: `room${r}`,
        budgetCents: rand(3) === 0 ? null : 400 + rand(900),
        slots: Array.from({ length: 1 + rand(3) }, (_, s) => {
          const options = Array.from({ length: 1 + rand(3) }, (_, o) => opt(`r${r}s${s}o${o}`, 50 + rand(500), rand(250), 40 + rand(60)));
          return { id: `r${r}s${s}`, quantity: 1 + rand(2), lockedOptionId: rand(8) === 0 ? options[0].id : null, options };
        }),
      }));
      // Budgets under 2,000 cents keep the grid at one cent, so the answer must be exactly optimal.
      const budget = 600 + rand(1300);
      const minFit = rand(2) ? 60 : 0;
      const expected = bruteForce(rooms, budget, minFit);
      const actual = optimise(rooms, budget, minFit);
      if (expected.filled < 0) {
        expect(actual.feasible, `round ${round}`).toBe(false);
        continue;
      }
      expect(Object.keys(actual.choices).length, `round ${round} filled`).toBe(expected.filled);
      expect(actual.marginCents, `round ${round} margin`).toBe(expected.margin);
      expect(actual.sellCents, `round ${round} budget`).toBeLessThanOrEqual(budget);
    }
  });

  it("stays within budget on realistic amounts where spend is rounded to a grid", () => {
    const rooms: OptRoom[] = [
      {
        id: "living",
        budgetCents: 40_000_00,
        slots: ["sofa", "rug", "table", "lamp", "chair"].map((id, i) => ({ id, quantity: i === 4 ? 2 : 1, lockedOptionId: null, options: [opt(`${id}1`, 3_499_00 + i * 777_00, 1_200_00 + i * 91_00), opt(`${id}2`, 7_899_00 + i * 333_00, 3_100_00), opt(`${id}3`, 12_450_00, 5_000_00)] })),
      },
    ];
    const result = optimise(rooms, 110_000_00);
    expect(result.sellCents).toBeLessThanOrEqual(40_000_00);
    expect(result.unfilled).toEqual([]);
  });
});

import { addToTotals, againstBudget, emptyTotals, marginBps, optionFigures } from "@/lib/selection/figures";

describe("schedule figures", () => {
  const base = { tradeCents: null, brand: null, category: null, supplierDiscountBps: 4000, rules: [] };
  it("sells at retail and reports margin before GST", () => {
    // $5,500 retail at 40% off costs $3,300. Before GST that is $5,000 less $3,000.
    expect(optionFigures({ ...base, retailCents: 550_000 })).toEqual({ sellCents: 550_000, costCents: 330_000, marginExGstCents: 200_000, basis: "supplier_discount", productCostCents: 330_000 });
  });
  it("has no figures without a price", () => {
    expect(optionFigures({ ...base, retailCents: null })).toMatchObject({ sellCents: null, costCents: null, marginExGstCents: null });
  });
  it("compares against the budget on the budget's own GST basis", () => {
    expect(againstBudget(110_000, true)).toBe(110_000);
    expect(againstBudget(110_000, false)).toBe(100_000);
  });
  it("totals quantities and gives the margin rate on sales before GST", () => {
    const totals = emptyTotals();
    addToTotals(totals, optionFigures({ ...base, retailCents: 550_000 }), 2);
    addToTotals(totals, optionFigures({ ...base, retailCents: null }), 5);
    expect(totals).toEqual({ items: 2, sellCents: 1_100_000, costCents: 660_000, marginExGstCents: 400_000, sellExGstCents: 1_000_000, unpriced: 1 });
    expect(marginBps(totals)).toBe(4000);
    expect(marginBps(emptyTotals())).toBeNull();
  });
});

import { sellPrice } from "@/lib/selection/figures";

describe("client price policies", () => {
  const base = { retailCents: 200_000, costCents: 120_000, overrideCents: null };
  it("sells at retail by default", () => {
    expect(sellPrice({ ...base, policy: { policy: "retail", adjustBps: 0 } })).toBe(200_000);
  });
  it("marks up from trade cost, which can land under or over retail", () => {
    expect(sellPrice({ ...base, policy: { policy: "markup", adjustBps: 3000 } })).toBe(156_000);
    expect(sellPrice({ ...base, policy: { policy: "markup", adjustBps: 10000 } })).toBe(240_000);
    expect(sellPrice({ ...base, costCents: null, policy: { policy: "markup", adjustBps: 3000 } })).toBeNull();
  });
  it("discounts from retail", () => {
    expect(sellPrice({ ...base, policy: { policy: "discount", adjustBps: 1000 } })).toBe(180_000);
    expect(sellPrice({ ...base, retailCents: null, policy: { policy: "discount", adjustBps: 1000 } })).toBeNull();
  });
  it("lets an exact item price win over any policy", () => {
    expect(sellPrice({ ...base, overrideCents: 175_000, policy: { policy: "markup", adjustBps: 3000 } })).toBe(175_000);
  });
  it("carries the policy through to margin before GST", () => {
    // Cost $3,300 (40% off $5,500), sold at cost plus 30% = $4,290. Before GST: $3,900 less $3,000.
    const f = optionFigures({ retailCents: 550_000, tradeCents: null, brand: null, category: null, supplierDiscountBps: 4000, rules: [], policy: { policy: "markup", adjustBps: 3000 } });
    expect(f).toMatchObject({ sellCents: 429_000, costCents: 330_000, marginExGstCents: 90_000 });
  });
});
