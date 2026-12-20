import { describe, expect, it } from "vitest";
import { daysBetween, overviewNextStep, phaseFor, phases, waitingOnYou, type OverviewFacts } from "@/lib/projects/overview";

// The project front page: the stage bar, the one next step for each stage, and what is waiting on the studio.

const room = (id: string, name: string, extra: Partial<OverviewFacts["rooms"][number]> = {}) => ({ id, name, hasSize: true, hasChosenScheme: true, selectedCount: 3, ...extra });
const facts = (extra: Partial<OverviewFacts> = {}): OverviewFacts => ({
  projectId: "p1",
  stage: "brief",
  canSeeCosts: true,
  hasBudget: true,
  rooms: [room("r1", "Living Room")],
  inspirationCount: 4,
  itemsWithoutSelection: 0,
  readyRenders: 1,
  publishedPresentations: 1,
  approvals: { items: 3, approved: 3, declined: 0, waiting: 0 },
  ordersSent: 1,
  deliveries: { outstanding: 0, undated: 0, complete: false },
  installBooked: false,
  finalInvoiceSent: false,
  ...extra,
});
const step = (extra: Partial<OverviewFacts>) => overviewNextStep(facts(extra));

describe("stage bar", () => {
  it("has the six stages the studio talks about", () => {
    expect(phases.map((p) => p.label)).toEqual(["Brief", "Design", "Presentation", "Ordering", "Installation", "Handover"]);
  });

  it("maps each project stage to one of them", () => {
    expect(phaseFor("brief")).toBe("brief");
    expect(phaseFor("concept")).toBe("design");
    expect(phaseFor("selection")).toBe("design");
    expect(phaseFor("presentation")).toBe("presentation");
    expect(phaseFor("approved")).toBe("presentation");
    expect(phaseFor("ordering")).toBe("ordering");
    expect(phaseFor("ordering", true)).toBe("installation");
    expect(phaseFor("complete")).toBe("handover");
    expect(phaseFor("something new")).toBe("brief");
  });
});

describe("next step, by stage", () => {
  it("brief: rooms and sizes, then the budget, then inspiration, then schemes", () => {
    expect(step({ rooms: [] })).toMatchObject({ key: "rooms", title: "Add the Rooms and Their Sizes", href: "/projects/p1/rooms", learn: "project-setup" });
    expect(step({ rooms: [room("r1", "Study", { hasSize: false }), room("r2", "Den", { hasSize: false })] })).toMatchObject({ key: "sizes", text: expect.stringContaining("2 rooms have no size") });
    expect(step({ hasBudget: false })).toMatchObject({ key: "budget", href: "/projects/p1/edit" });
    expect(step({ inspirationCount: 0 })).toMatchObject({ key: "inspiration", action: "Add Inspiration", href: "/projects/p1/inspiration", learn: "inspiration" });
    expect(step({ rooms: [room("r1", "Study", { hasChosenScheme: false, selectedCount: 0 })] })).toMatchObject({ key: "schemes", title: "Propose Schemes for the Study", href: "/projects/p1/rooms/r1/schemes" });
    expect(step({})).toBeNull();
  });

  it("design: schemes for an empty room, then products for empty items, then the presentation", () => {
    const design = { stage: "selection" };
    expect(step({ ...design, rooms: [room("r1", "Study", { hasChosenScheme: false, selectedCount: 0 })] })?.key).toBe("schemes");
    expect(step({ ...design, itemsWithoutSelection: 12 })).toMatchObject({ key: "selections", title: "Choose Products for 12 Items", href: "/projects/p1/schedule" });
    expect(step({ ...design, itemsWithoutSelection: 1 })?.title).toBe("Choose Products for 1 Item");
    expect(step({ ...design, publishedPresentations: 0 })).toMatchObject({ key: "presentation", title: "Send the Presentation", learn: "presentations" });
    expect(step({ ...design, stage: "concept", inspirationCount: 0 })?.key).toBe("inspiration");
  });

  it("presentation: send it, then follow up approvals, then order what was approved", () => {
    const pres = { stage: "presentation", ordersSent: 0 };
    expect(step({ ...pres, publishedPresentations: 0 })?.key).toBe("presentation");
    expect(step({ ...pres, approvals: { items: 5, approved: 2, declined: 0, waiting: 3 } })).toMatchObject({ key: "approvals", title: "Follow Up 3 Approvals", href: "/projects/p1/approvals" });
    expect(step({ ...pres, stage: "approved" })).toMatchObject({ key: "order", title: "Order the Approved Pieces", href: "/projects/p1/orders" });
    // Ordering shows trade cost, so it is never suggested to someone who cannot see costs.
    expect(step({ ...pres, stage: "approved", canSeeCosts: false })).toBeNull();
  });

  it("ordering: order, then confirm delivery dates", () => {
    const ordering = { stage: "ordering" };
    expect(step({ ...ordering, ordersSent: 0 })?.key).toBe("order");
    expect(step({ ...ordering, deliveries: { outstanding: 4, undated: 2, complete: false } })).toMatchObject({ key: "dates", title: "Confirm Delivery Dates", href: "/projects/p1/receiving", text: expect.stringContaining("2 items on order have") });
    expect(step({ ...ordering, deliveries: { outstanding: 4, undated: 0, complete: false } })).toBeNull();
  });

  it("installation: book it once everything has arrived, then hand over", () => {
    const arrived = { stage: "ordering", deliveries: { outstanding: 0, undated: 0, complete: true } };
    expect(step(arrived)).toMatchObject({ key: "install", title: "Book the Installation", href: "/projects/p1/calendar" });
    expect(step({ ...arrived, installBooked: true })).toMatchObject({ key: "handover", href: "/projects/p1/edit" });
  });

  it("handover: send the final invoice, then nothing", () => {
    expect(step({ stage: "complete" })).toMatchObject({ key: "invoice", title: "Send the Final Invoice", href: "/projects/p1/money", learn: "finance" });
    expect(step({ stage: "complete", finalInvoiceSent: true })).toBeNull();
    expect(step({ stage: "complete", canSeeCosts: false })).toBeNull();
  });

  it("writes plain titles: Title Case, no dashes", () => {
    const all = [
      step({ rooms: [] }),
      step({ stage: "selection", itemsWithoutSelection: 3 }),
      step({ stage: "presentation", approvals: { items: 2, approved: 0, declined: 0, waiting: 2 } }),
      step({ stage: "ordering", deliveries: { outstanding: 1, undated: 1, complete: false } }),
      step({ stage: "complete" }),
    ];
    for (const s of all) {
      expect(s).not.toBeNull();
      expect(`${s!.title} ${s!.text} ${s!.action}`).not.toMatch(/[–—]/);
      for (const word of s!.action.split(" ")) expect(word[0], s!.action).toBe(word[0].toUpperCase());
    }
  });
});

describe("waiting on you", () => {
  const none = { approvalsWaiting: 0, supplierReplies: 0, overdueTasks: 0, deliveriesThisWeek: 0, unreadMessages: 0 };

  it("is empty when nothing is waiting", () => {
    expect(waitingOnYou("p1", none)).toEqual([]);
  });

  it("lists each kind that has something, in words, linking to where it is dealt with", () => {
    const rows = waitingOnYou("p1", { approvalsWaiting: 3, supplierReplies: 1, overdueTasks: 2, deliveriesThisWeek: 1, unreadMessages: 0 });
    expect(rows.map((r) => r.key)).toEqual(["approvals", "supplier", "tasks", "deliveries"]);
    expect(rows[0]).toMatchObject({ label: "Client Approvals", detail: "3 items are waiting on the client", href: "/projects/p1/approvals" });
    expect(rows[1]).toMatchObject({ detail: "1 reply to read", href: "/projects/p1/mail" });
    expect(rows[2]).toMatchObject({ detail: "2 tasks are past the due date", href: "/projects/p1/tasks" });
    expect(rows[3]).toMatchObject({ detail: "1 delivery is due in the next seven days", href: "/projects/p1/calendar" });
  });

  it("counts days between two dates", () => {
    expect(daysBetween("2026-12-19", "2026-12-25")).toBe(6);
    expect(daysBetween("2026-12-19", "2026-12-18")).toBe(-1);
  });
});

describe("show me how", () => {
  it("links every next step to a real Learn module", async () => {
    const { modules } = await import("@/content/learn/modules");
    const ids = new Set(modules.map((m) => m.id));
    const steps = [
      step({ rooms: [] }),
      step({ hasBudget: false }),
      step({ inspirationCount: 0 }),
      step({ stage: "selection", itemsWithoutSelection: 2 }),
      step({ stage: "presentation", publishedPresentations: 0 }),
      step({ stage: "ordering", ordersSent: 0, approvals: { items: 1, approved: 1, declined: 0, waiting: 0 } }),
      step({ stage: "complete" }),
    ];
    for (const s of steps) expect(ids.has(s!.learn), s!.learn).toBe(true);
  });
});
