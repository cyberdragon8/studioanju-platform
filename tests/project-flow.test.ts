import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// A stand-in database for advanceStage: the select returns the current stage, the update reports whether a row moved.
const fake = vi.hoisted(() => ({ stage: "brief" as string | null, moved: true, updates: [] as unknown[], audits: [] as unknown[] }));
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (fake.stage ? [{ stage: fake.stage }] : []) }) }) }),
    update: () => ({
      set: (values: unknown) => ({
        where: () => ({
          returning: async () => {
            fake.updates.push(values);
            return fake.moved ? [{ id: "p1" }] : [];
          },
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/db/audit", () => ({ audit: async (entry: unknown) => void fake.audits.push(entry) }));

import { describeActivity, groupByDay, type ActivityContext, type ActivityEntry } from "@/lib/projects/activity-text";
import { nextStep, tallyApprovals, type NextStepInput } from "@/lib/projects/next-step";
import { advanceStage, isForward, stagesBefore } from "@/lib/projects/stage";
import { addDays, arrivalCheck, lateSelections, todayInBrisbane } from "@/lib/selection/lead-time";

const ctx: ActivityContext = { projectId: "p1", rooms: [{ id: "r1", name: "Lounge" }], labels: { pres1: "Concept Review", req1: "Oak and Co" }, canSeeCosts: true };
const entry = (action: string, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({ id: "a1", action, targetType: "project", targetId: "p1", meta: null, createdAt: new Date("2026-12-16T01:00:00Z"), actor: "Mark Smith", ...extra });

describe("activity sentences", () => {
  it("says who chose which scheme for which room, and links to the selections", () => {
    const item = describeActivity(entry("schemes.chosen", { meta: { scheme: "Warm Minimal", pieces: 6, roomId: "r1" } }), ctx);
    expect(item.text).toBe("Mark chose the Warm Minimal scheme for the Lounge");
    expect(item.href).toBe("/projects/p1/schedule");
    expect(item.linkLabel).toBe("View Selections");
  });

  it("names presentations and suppliers from their ids", () => {
    expect(describeActivity(entry("presentation.published", { targetType: "presentation", targetId: "pres1" }), ctx)).toMatchObject({ text: "Mark published the presentation Concept Review for the client", href: "/projects/p1/presentations/pres1" });
    expect(describeActivity(entry("order.request_sent", { targetType: "supplier_request", targetId: "req1", meta: { kind: "order" } }), ctx).text).toBe("Mark sent an order to Oak and Co");
    expect(describeActivity(entry("order.request_sent", { targetType: "supplier_request", targetId: "gone", meta: { kind: "availability" } }), ctx).text).toBe("Mark sent a stock check to a supplier");
  });

  it("explains automatic stage moves", () => {
    expect(describeActivity(entry("project.stage_auto", { meta: { from: "brief", to: "selection", reason: "scheme_chosen" } }), ctx).text).toBe("The project moved on to Design because a room scheme was chosen");
    expect(describeActivity(entry("project.stage_auto", { actor: null, meta: { to: "approved", reason: "all_approved" } }), ctx).text).toBe("The project moved on to Presentation because the client approved every item in a presentation");
    expect(describeActivity(entry("project.stage_changed", { meta: { stage: "ordering" } }), ctx).text).toBe("Mark set the stage to Ordering");
    // Stage changes read with the six steps, never the stored names.
    expect(describeActivity(entry("project.stage_changed", { meta: { stage: "concept" } }), ctx).text).toBe("Mark set the stage to Design");
    expect(describeActivity(entry("project.stage_changed", { meta: { stage: "complete" } }), ctx).text).toBe("Mark set the stage to Handover");
  });

  it("uses plain counts and never shows money", () => {
    const item = describeActivity(entry("schedule.optimised", { meta: { minFit: 60, changes: 3, marginCents: 312000 } }), ctx);
    expect(item.text).toBe("Mark applied the best margin within budget, changing 3 selections");
    expect(item.text).not.toMatch(/\$|3,120|312000/);
    expect(describeActivity(entry("schedule.items_added", { meta: { count: 1 } }), ctx).text).toBe("Mark added 1 item to the selections");
    expect(describeActivity(entry("inspiration.concepts_generated", { meta: { count: 4 } }), ctx).text).toBe("Mark made 4 concept images");
  });

  it("only links to ordering and invoices for people who may see costs", () => {
    const designer = { ...ctx, canSeeCosts: false };
    const item = describeActivity(entry("invoice.created", { targetType: "invoice", targetId: "inv1" }), designer);
    expect(item.text).toBe("Mark created an invoice");
    expect(item.href).toBeNull();
    expect(describeActivity(entry("invoice.created", { targetType: "invoice", targetId: "inv1" }), ctx).href).toBe("/projects/p1/money");
  });

  it("gives unknown actions and missing people a generic sentence", () => {
    expect(describeActivity(entry("widget.frobbed_twice", { actor: null }), ctx)).toMatchObject({ text: "Someone made a change: widget frobbed twice", href: null });
  });

  it("finds rooms by name for scheme requests", () => {
    expect(describeActivity(entry("schemes.proposed", { meta: { room: "Lounge" } }), ctx)).toMatchObject({ text: "Mark asked for schemes for the Lounge", href: "/projects/p1/rooms/r1/schemes" });
    expect(describeActivity(entry("schemes.proposed", { meta: { room: "Attic" } }), ctx)).toMatchObject({ text: "Mark asked for schemes for the Attic", href: null });
  });
});

describe("groupByDay", () => {
  it("groups newest first by Brisbane day and names today and yesterday", () => {
    const now = new Date("2026-12-18T02:00:00Z"); // 12pm on 18 December in Brisbane
    const at = (iso: string, id: string) => ({ id, text: id, href: null, linkLabel: null, at: new Date(iso) });
    const days = groupByDay(
      [
        at("2026-12-18T01:00:00Z", "a"),
        // 6am on 18 December in Brisbane, though still the 17th in UTC.
        at("2026-12-17T20:00:00Z", "b"),
        at("2026-12-17T03:00:00Z", "c"),
        at("2026-12-14T03:00:00Z", "d"),
      ],
      now,
    );
    expect(days.map((d) => d.title)).toEqual(["Today", "Yesterday", "Monday 14 December 2026"]);
    expect(days.map((d) => d.items.map((i) => i.id))).toEqual([["a", "b"], ["c"], ["d"]]);
  });
});

describe("advanceStage", () => {
  beforeEach(() => {
    fake.stage = "brief";
    fake.moved = true;
    fake.updates = [];
    fake.audits = [];
  });

  it("knows the order of the stages", () => {
    expect(isForward("brief", "selection")).toBe(true);
    expect(isForward("ordering", "selection")).toBe(false);
    expect(isForward("selection", "selection")).toBe(false);
    expect(isForward("nonsense", "approved")).toBe(false);
    expect(stagesBefore("presentation")).toEqual(["brief", "concept", "selection"]);
    expect(stagesBefore("brief")).toEqual([]);
  });

  it("moves forward and records why", async () => {
    expect(await advanceStage("s1", "p1", "selection", { userId: "u1", reason: "scheme_chosen" })).toBe(true);
    expect(fake.updates).toEqual([expect.objectContaining({ stage: "selection" })]);
    expect(fake.audits).toEqual([{ studioId: "s1", userId: "u1", action: "project.stage_auto", targetType: "project", targetId: "p1", meta: { from: "brief", to: "selection", reason: "scheme_chosen" } }]);
  });

  it("never moves backwards or sideways", async () => {
    fake.stage = "ordering";
    expect(await advanceStage("s1", "p1", "selection")).toBe(false);
    fake.stage = "presentation";
    expect(await advanceStage("s1", "p1", "presentation")).toBe(false);
    expect(fake.updates).toEqual([]);
    expect(fake.audits).toEqual([]);
  });

  it("records nothing when the stage changed in the meantime, or the project is gone", async () => {
    fake.moved = false;
    expect(await advanceStage("s1", "p1", "approved")).toBe(false);
    expect(fake.audits).toEqual([]);
    fake.stage = null;
    expect(await advanceStage("s1", "p1", "approved")).toBe(false);
  });
});

const base: NextStepInput = {
  projectId: "p1",
  hasBudget: true,
  rooms: [{ id: "r1", name: "Lounge", hasChosenScheme: true, selectedCount: 3 }],
  inspirationCount: 4,
  itemsWithoutSelection: 0,
  readyRenders: 1,
  publishedPresentations: 1,
  approvals: { items: 3, approved: 3, declined: 0, waiting: 0 },
  ordersSent: 1,
  invoices: 1,
  canSeeCosts: true,
};

describe("nextStep", () => {
  it("walks through the project in order", () => {
    expect(nextStep({ ...base, hasBudget: false, rooms: [] })).toMatchObject({ key: "budget", title: "Add the Budget", href: "/projects/p1/edit" });
    expect(nextStep({ ...base, rooms: [] })).toMatchObject({ key: "rooms", title: "Add Rooms", href: "/projects/p1/rooms" });
    expect(nextStep({ ...base, inspirationCount: 0 })?.title).toBe("Add Inspiration");
    expect(nextStep({ ...base, rooms: [...base.rooms, { id: "r2", name: "Main Bedroom", hasChosenScheme: false, selectedCount: 0 }] })).toMatchObject({ title: "Propose Schemes for Main Bedroom", href: "/projects/p1/rooms/r2/schemes" });
    expect(nextStep({ ...base, itemsWithoutSelection: 2 })).toMatchObject({ title: "Finish Selections", text: "2 items still need a product selected." });
    expect(nextStep({ ...base, readyRenders: 0 })?.title).toBe("Make a Render");
    expect(nextStep({ ...base, publishedPresentations: 0 })?.title).toBe("Create a Presentation");
    expect(nextStep({ ...base, approvals: { items: 3, approved: 1, declined: 0, waiting: 2 } })?.title).toBe("2 Items Waiting on the Client");
    expect(nextStep({ ...base, approvals: { items: 3, approved: 2, declined: 0, waiting: 1 } })?.title).toBe("1 Item Waiting on the Client");
    expect(nextStep({ ...base, ordersSent: 0 })).toMatchObject({ title: "Check Stock and Order", href: "/projects/p1/orders" });
    expect(nextStep({ ...base, invoices: 0 })).toMatchObject({ title: "Invoice the Client", href: "/projects/p1/money" });
    expect(nextStep(base)).toBeNull();
  });

  it("does not ask for schemes in a room already furnished by hand", () => {
    expect(nextStep({ ...base, rooms: [{ id: "r1", name: "Lounge", hasChosenScheme: false, selectedCount: 2 }] })).toBeNull();
  });

  it("does not send people who cannot see costs to ordering or invoices", () => {
    expect(nextStep({ ...base, ordersSent: 0, canSeeCosts: false })).toBeNull();
  });
});

describe("tallyApprovals", () => {
  const t = (iso: string) => new Date(iso);
  it("uses each item's latest answer, falling back to its section, counting each item once", () => {
    const items = [
      { presentationId: "a", sectionId: "s1", slotId: "sofa" },
      { presentationId: "a", sectionId: "s1", slotId: "rug" },
      { presentationId: "a", sectionId: "s2", slotId: "bed" },
      { presentationId: "b", sectionId: "s3", slotId: "sofa" },
    ];
    const decisions = [
      { sectionId: "s1", slotId: "sofa", decision: "declined" as const, createdAt: t("2026-12-01T00:00:00Z") },
      { sectionId: "s1", slotId: "sofa", decision: "approved" as const, createdAt: t("2026-12-02T00:00:00Z") },
      { sectionId: "s1", slotId: null, decision: "approved" as const, createdAt: t("2026-12-01T00:00:00Z") },
    ];
    expect(tallyApprovals(items, decisions)).toEqual({ items: 3, approved: 2, declined: 0, waiting: 1 });
    // A later answer on the same item in another presentation wins.
    expect(tallyApprovals(items, [...decisions, { sectionId: "s3", slotId: "sofa", decision: "declined", createdAt: t("2026-12-03T00:00:00Z") }])).toEqual({ items: 3, approved: 1, declined: 1, waiting: 1 });
  });
  it("counts nothing when nothing is shown", () => {
    expect(tallyApprovals([], [])).toEqual({ items: 0, approved: 0, declined: 0, waiting: 0 });
  });
});

describe("lead times", () => {
  it("adds calendar days across months and years", () => {
    expect(addDays("2026-12-18", 14)).toBe("2027-01-01");
    expect(addDays("2027-02-20", 10)).toBe("2027-03-02");
  });

  it("flags products that would arrive after the target date", () => {
    expect(arrivalCheck({ leadTimeDays: 42, targetDate: "2027-01-15", today: "2026-12-18" })).toEqual({ arrives: "2027-01-29", late: true, daysLate: 14 });
    expect(arrivalCheck({ leadTimeDays: 28, targetDate: "2027-01-15", today: "2026-12-18" })).toEqual({ arrives: "2027-01-15", late: false, daysLate: 0 });
    expect(arrivalCheck({ leadTimeDays: 0, targetDate: "2026-12-17", today: "2026-12-18" })?.late).toBe(true);
  });

  it("says nothing when the lead time or target date is not known", () => {
    expect(arrivalCheck({ leadTimeDays: null, targetDate: "2027-01-15", today: "2026-12-18" })).toBeNull();
    expect(arrivalCheck({ leadTimeDays: 30, targetDate: null, today: "2026-12-18" })).toBeNull();
  });

  it("counts late selections only, not late options that are not selected", () => {
    const slots = [
      { options: [{ selected: true, leadTimeDays: 90 }] },
      { options: [{ selected: false, leadTimeDays: 90 }, { selected: true, leadTimeDays: 5 }] },
      { options: [{ selected: true, leadTimeDays: null }] },
    ];
    expect(lateSelections(slots, "2027-01-15", "2026-12-18")).toBe(1);
    expect(lateSelections(slots, null, "2026-12-18")).toBe(0);
  });

  it("uses the Brisbane date", () => {
    expect(todayInBrisbane(new Date("2026-12-17T20:00:00Z"))).toBe("2026-12-18");
  });
});
