import { describe, expect, it } from "vitest";
import { bannerState, bannerText, latestRound, nightOf, plainProblem, roundKeyOf, whenText, type RoundRun } from "@/lib/scraping/rounds";
import { advanceSlot, chooseRunsToStart, cleanSlot, describeSchedule, nextSlotTime, slotOf, staggerSlots } from "@/lib/scraping/schedule";

// Brisbane is UTC+10 all year. 2026-12-20 is a Sunday.
const bne = (local: string) => new Date(`${local}+10:00`);

describe("time slots", () => {
  it("reads a slot from a time in Brisbane", () => {
    expect(slotOf(bne("2026-12-21T02:15:00"))).toEqual({ minute: 135, weekday: 1 });
    expect(slotOf(bne("2026-12-20T22:00:00"))).toEqual({ minute: 1320, weekday: 0 });
  });

  it("finds the next weekly slot, this week or next", () => {
    const sundayNight = { minute: 22 * 60 + 15, weekday: 0 };
    expect(nextSlotTime("weekly", sundayNight, bne("2026-12-20T09:00:00"))).toEqual(bne("2026-12-20T22:15:00"));
    expect(nextSlotTime("weekly", sundayNight, bne("2026-12-20T22:15:00"))).toEqual(bne("2026-12-27T22:15:00"));
    expect(nextSlotTime("weekly", { minute: 135, weekday: 1 }, bne("2026-12-20T23:00:00"))).toEqual(bne("2026-12-21T02:15:00"));
  });

  it("finds the next nightly slot and ignores the day", () => {
    expect(nextSlotTime("daily", { minute: 135, weekday: 4 }, bne("2026-12-20T09:00:00"))).toEqual(bne("2026-12-21T02:15:00"));
    expect(nextSlotTime("off", { minute: 135, weekday: 4 }, bne("2026-12-20T09:00:00"))).toBeNull();
  });

  it("moves on by whole periods so a late start never drifts the slot", () => {
    const slot = bne("2026-12-21T02:15:00");
    expect(advanceSlot("weekly", slot, bne("2026-12-21T02:20:00"))).toEqual(bne("2026-12-28T02:15:00"));
    // Missed for three weeks: still on Monday 2:15 am.
    expect(advanceSlot("weekly", slot, bne("2027-01-12T10:00:00"))).toEqual(bne("2027-01-18T02:15:00"));
    expect(advanceSlot("daily", slot, bne("2026-12-21T02:20:00"))).toEqual(bne("2026-12-22T02:15:00"));
    expect(advanceSlot("off", slot, bne("2026-12-21T02:20:00"))).toBeNull();
  });

  it("rounds slots to fifteen minutes", () => {
    expect(cleanSlot({ minute: 137, weekday: 8 })).toEqual({ minute: 135, weekday: 1 });
  });

  it("describes a schedule in plain words, with the early hours as the night before", () => {
    expect(describeSchedule("weekly", { minute: 135, weekday: 1 })).toBe("Weekly, Sunday night at 2:15 am");
    expect(describeSchedule("weekly", { minute: 22 * 60, weekday: 0 })).toBe("Weekly, Sunday at 10 pm");
    expect(describeSchedule("daily", { minute: 135, weekday: 0 })).toBe("Nightly at 2:15 am");
    expect(describeSchedule("off", { minute: 0, weekday: 0 })).toBe("Only When You Ask");
  });
});

describe("staggering the Sunday night window", () => {
  const suppliers = Array.from({ length: 44 }, (_, i) => ({ id: `s${i}`, name: `Supplier ${String(i).padStart(2, "0")}`, pageByPage: i % 6 === 0 }));
  const plan = staggerSlots(suppliers);

  it("keeps every slot between 10 pm Sunday and 5 am Monday", () => {
    for (const { slot } of plan) {
      const sundayLate = slot.weekday === 0 && slot.minute >= 22 * 60;
      const mondayEarly = slot.weekday === 1 && slot.minute < 5 * 60;
      expect(sundayLate || mondayEarly).toBe(true);
    }
  });

  it("never puts more than three in one slot", () => {
    const counts = new Map<string, number>();
    for (const { slot } of plan) counts.set(`${slot.weekday}:${slot.minute}`, (counts.get(`${slot.weekday}:${slot.minute}`) ?? 0) + 1);
    expect(plan).toHaveLength(44);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(3);
  });

  it("spaces page by page suppliers through the night", () => {
    const heavy = plan.filter((p) => suppliers.find((s) => s.id === p.id)!.pageByPage).map((p) => p.slot);
    const offsets = heavy.map((s) => (s.weekday === 0 ? s.minute - 22 * 60 : s.minute + 120));
    expect(new Set(offsets).size).toBe(offsets.length);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(5 * 60);
  });
});

describe("choosing runs to start", () => {
  const waiting = [
    { id: "r1", supplierId: "a" },
    { id: "r2", supplierId: "b" },
    { id: "r3", supplierId: "b" },
    { id: "r4", supplierId: "c" },
    { id: "r5", supplierId: "d" },
  ];

  it("fills up to three places, oldest first", () => {
    expect(chooseRunsToStart(waiting, [], 0, 3).map((r) => r.id)).toEqual(["r1", "r2", "r4"]);
    expect(chooseRunsToStart(waiting, ["x"], 2, 3).map((r) => r.id)).toEqual(["r1"]);
    expect(chooseRunsToStart(waiting, ["x", "y", "z"], 3, 3)).toEqual([]);
  });

  it("never starts a supplier that already has a run going", () => {
    expect(chooseRunsToStart(waiting, ["a"], 1, 3).map((r) => r.id)).toEqual(["r2", "r4"]);
  });
});

const run = (over: Partial<RoundRun>): RoundRun => ({
  id: Math.random().toString(36).slice(2),
  supplierId: "a",
  supplierName: "Supplier A",
  trigger: "schedule",
  status: "succeeded",
  startedAt: bne("2026-12-20T22:00:00"),
  finishedAt: bne("2026-12-20T22:30:00"),
  productsNew: 0,
  productsChanged: 0,
  productsUnchanged: 0,
  pricesChanged: 0,
  discontinued: 0,
  pagesFetched: 10,
  fullRefresh: false,
  error: null,
  ...over,
});

describe("update rounds", () => {
  it("puts Sunday night and the early hours of Monday in one night", () => {
    expect(nightOf(bne("2026-12-20T22:00:00"))).toBe("2026-12-20");
    expect(nightOf(bne("2026-12-21T04:45:00"))).toBe("2026-12-20");
    expect(nightOf(bne("2026-12-21T13:00:00"))).toBe("2026-12-21");
    expect(roundKeyOf("schedule", bne("2026-12-21T02:15:00"))).toBe("night:2026-12-20");
    expect(roundKeyOf("update_all:abc", bne("2026-12-21T02:15:00"))).toBe("all:abc");
    expect(roundKeyOf("retry:night:2026-12-20", bne("2026-12-22T09:00:00"))).toBe("night:2026-12-20");
    expect(roundKeyOf("manual", bne("2026-12-21T02:15:00"))).toBeNull();
  });

  it("adds up the latest round and lists failed suppliers", () => {
    const runs = [
      run({ supplierId: "old", supplierName: "Old", startedAt: bne("2026-12-13T22:00:00") }),
      run({ supplierId: "a", supplierName: "RJ Living", status: "failed", error: "The supplier's site could not be reached." }),
      run({ supplierId: "b", supplierName: "Space", startedAt: bne("2026-12-21T01:00:00"), finishedAt: bne("2026-12-21T02:14:00"), productsNew: 312, pricesChanged: 87, discontinued: 15 }),
      run({ supplierId: "c", supplierName: "Hand", trigger: "manual", startedAt: bne("2026-12-22T10:00:00") }),
    ];
    const round = latestRound(runs)!;
    expect(round.key).toBe("night:2026-12-20");
    expect(round.suppliers).toBe(2);
    expect(round.productsNew).toBe(312);
    expect(round.failed.map((f) => f.name)).toEqual(["RJ Living"]);
    expect(round.finishedAt).toEqual(bne("2026-12-21T02:14:00"));
    expect(bannerState(round)).toBe("failed");
  });

  it("lets a retry replace the run it retried", () => {
    const runs = [
      run({ supplierId: "a", supplierName: "RJ Living", status: "failed" }),
      run({ supplierId: "a", supplierName: "RJ Living", trigger: "retry:night:2026-12-20", startedAt: bne("2026-12-21T09:00:00"), finishedAt: bne("2026-12-21T09:10:00"), pricesChanged: 3 }),
    ];
    const round = latestRound(runs)!;
    expect(round.suppliers).toBe(1);
    expect(round.failed).toEqual([]);
    expect(round.pricesChanged).toBe(3);
    expect(bannerState(round)).toBe("clean");
  });

  it("treats the newest Update All as the latest round", () => {
    const runs = [run({ supplierId: "a" }), run({ supplierId: "a", trigger: "update_all:x1", status: "running", finishedAt: null, startedAt: bne("2026-12-22T10:00:00") }), run({ supplierId: "b", trigger: "update_all:x1", status: "waiting", finishedAt: null, startedAt: bne("2026-12-22T10:00:00") })];
    const round = latestRound(runs)!;
    expect(round.key).toBe("all:x1");
    expect(round.kind).toBe("update_all");
    expect(round.finishedAt).toBeNull();
    expect(bannerState(round)).toBe("running");
  });
});

describe("the catalogue banner", () => {
  const now = bne("2026-12-21T08:00:00");

  it("is green with the totals when the round finished cleanly", () => {
    const round = latestRound([run({ supplierId: "a", finishedAt: bne("2026-12-21T02:14:00"), productsNew: 312, productsChanged: 30, productsUnchanged: 840, pricesChanged: 87, discontinued: 15 })])!;
    expect(bannerState(round)).toBe("clean");
    expect(bannerText(round, now)).toBe("Catalogue updated 2:14 am today. 1 supplier: 312 new, 30 changed, 840 unchanged, 87 price changes, 15 possibly discontinued.");
    expect(round.full).toBe(false);
  });

  it("names the suppliers that failed", () => {
    const round = latestRound([
      run({ supplierId: "a", supplierName: "RJ Living", status: "failed", finishedAt: bne("2026-12-21T02:14:00") }),
      run({ supplierId: "b", supplierName: "Living Edge", status: "failed" }),
      run({ supplierId: "c", supplierName: "Space", status: "failed" }),
    ])!;
    expect(bannerText(round, now)).toBe("Last update 2:14 am today. 3 suppliers failed: Living Edge, RJ Living and Space.");
  });

  it("shows progress while running", () => {
    const round = latestRound([run({ supplierId: "a" }), run({ supplierId: "b", status: "running", finishedAt: null }), run({ supplierId: "c", status: "waiting", finishedAt: null })])!;
    expect(bannerText(round, now)).toBe("Updating 1 of 3 suppliers, 1 running.");
  });

  it("says so when there has been no update", () => {
    expect(bannerState(null)).toBe("none");
    expect(bannerText(null, now)).toMatch(/^No catalogue updates yet/);
  });

  it("names the day for an update earlier in the week", () => {
    expect(whenText(bne("2026-12-21T02:14:00"), bne("2026-12-23T09:00:00"))).toBe("Monday 2:14 am");
  });

  it("puts errors in plain words", () => {
    expect(plainProblem({ status: "failed", error: "Request failed with status 503" })).toBe("The supplier's site had a problem of its own.");
    expect(plainProblem({ status: "failed", error: null })).toBe("Nothing could be read from the supplier's site.");
    expect(plainProblem({ status: "succeeded", error: null })).toBeNull();
  });
});
