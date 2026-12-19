import { describe, expect, it } from "vitest";
import { inboxPathForMail } from "@/lib/inbox/redirects";
import { buildNeedsYou } from "@/lib/inbox/needs-you";
import type { InboxItem } from "@/lib/inbox/group";
import {
  approvalShift,
  DEFAULT_LEAD_TIME_DAYS,
  deliveryUpdateFrom,
  itemOrderBys,
  leadTimeFor,
  orderByDate,
  orderByState,
  orderSoon,
  planFromTemplate,
  planningRisks,
  projectStatus,
  scheduleOrderBy,
  type PlanInput,
  type PlanItem,
} from "@/lib/planning/rules";
import type { AttentionItem } from "@/lib/tasks/attention-items";
import { standardResidentialTemplate } from "@/lib/tasks/templates";

const item = (over: Partial<PlanItem> & { id: string }): PlanItem => ({ name: `Item ${over.id}`, roomName: "Living", productName: `Product ${over.id}`, leadTimeDays: 28, shiftDays: 0, ordered: false, ...over });
const plan = (over: Partial<PlanInput> = {}): PlanInput => ({ installDate: "2027-06-30", defaultLeadDays: DEFAULT_LEAD_TIME_DAYS, today: "2027-03-01", items: [], lines: [], ...over });

describe("order by dates", () => {
  it("counts back from installation by the supplier's lead time", () => {
    expect(orderByDate({ installDate: "2027-06-30", leadTimeDays: 28 })).toBe("2027-06-02");
  });

  it("falls back to the studio default when the supplier has no lead time, and the default is eight weeks", () => {
    expect(DEFAULT_LEAD_TIME_DAYS).toBe(56);
    expect(leadTimeFor(null, 56)).toBe(56);
    expect(leadTimeFor(0, 56)).toBe(0);
    expect(leadTimeFor(14, 56)).toBe(14);
  });

  it("moves later by a recorded shift", () => {
    expect(orderByDate({ installDate: "2027-06-30", leadTimeDays: 28, shiftDays: 5 })).toBe("2027-06-07");
  });

  it("has no date without an installation day", () => {
    expect(orderByDate({ installDate: null, leadTimeDays: 28 })).toBeNull();
    expect(itemOrderBys(plan({ installDate: null, items: [item({ id: "a" })] }))).toEqual([]);
  });

  it("is soon within 7 days, and passed once the day has gone", () => {
    expect(orderByState("2027-03-08", "2027-03-01")).toBe("soon");
    expect(orderByState("2027-03-01", "2027-03-01")).toBe("soon");
    expect(orderByState("2027-03-09", "2027-03-01")).toBe("later");
    expect(orderByState("2027-02-28", "2027-03-01")).toBe("passed");
  });

  it("lists only items not yet ordered, soonest first", () => {
    const list = itemOrderBys(plan({ items: [item({ id: "slow", leadTimeDays: 84 }), item({ id: "done", ordered: true }), item({ id: "fast", leadTimeDays: 7 }), item({ id: "default", leadTimeDays: null })] }));
    expect(list.map((o) => [o.item.id, o.date])).toEqual([
      ["slow", "2027-04-07"],
      ["default", "2027-05-05"],
      ["fast", "2027-06-23"],
    ]);
  });

  it("shows on the schedule as a date, Today, Was, Ordered or nothing", () => {
    const planning = { installDate: "2027-06-30", defaultLeadDays: 56, today: "2027-06-02" };
    expect(scheduleOrderBy({ chosen: false, ordered: false, leadTimeDays: 28, planning }).state).toBe("none");
    expect(scheduleOrderBy({ chosen: true, ordered: true, leadTimeDays: 28, planning }).text).toBe("Ordered");
    expect(scheduleOrderBy({ chosen: true, ordered: false, leadTimeDays: 28, planning }).text).toBe("Today");
    expect(scheduleOrderBy({ chosen: true, ordered: false, leadTimeDays: 14, planning })).toMatchObject({ date: "2027-06-16", state: "later" });
    expect(scheduleOrderBy({ chosen: true, ordered: false, leadTimeDays: 56, planning })).toMatchObject({ date: "2027-05-05", state: "passed" });
    expect(scheduleOrderBy({ chosen: true, ordered: false, leadTimeDays: 28, planning: { ...planning, installDate: null } }).text).toBe("");
  });
});

describe("at risk", () => {
  it("flags goods on order expected after installation, worst first, and leaves delivered goods alone", () => {
    const risks = planningRisks(
      plan({
        lines: [
          { id: "l1", requestId: "r1", slotId: "s1", productName: "Sofa", expectedDeliveryDate: "2027-07-03", delivered: false },
          { id: "l2", requestId: "r1", slotId: "s2", productName: "Rug", expectedDeliveryDate: "2027-07-20", delivered: false },
          { id: "l3", requestId: "r1", slotId: "s3", productName: "Lamp", expectedDeliveryDate: "2027-07-20", delivered: true },
          { id: "l4", requestId: "r1", slotId: "s4", productName: "Chair", expectedDeliveryDate: "2027-06-30", delivered: false },
        ],
      }),
    );
    expect(risks.map((r) => [r.text, r.days])).toEqual([
      ["Rug arrives after installation", 20],
      ["Sofa arrives after installation", 3],
    ]);
    expect(risks[0]).toMatchObject({ kind: "delivery", lineId: "l2", requestId: "r1" });
  });

  it("flags an item not yet ordered that would arrive late even ordered today", () => {
    const risks = planningRisks(plan({ today: "2027-06-10", items: [item({ id: "a", name: "Sofa", leadTimeDays: 28 })] }));
    expect(risks).toHaveLength(1);
    expect(risks[0]).toMatchObject({ kind: "order", slotId: "a", text: "Sofa would arrive after installation", days: 8 });
  });

  it("does not flag an item still in time", () => {
    expect(planningRisks(plan({ items: [item({ id: "a" })] }))).toEqual([]);
  });

  it("lists items to order soon without repeating ones already at risk", () => {
    const input = plan({ today: "2027-05-30", items: [item({ id: "soon", leadTimeDays: 28 }), item({ id: "late", leadTimeDays: 84 }), item({ id: "later", leadTimeDays: 7 })] });
    expect(orderSoon(input).map((o) => o.item.id)).toEqual(["soon"]);
    expect(planningRisks(input).map((r) => r.slotId)).toEqual(["late"]);
  });

  it("says On Track or At Risk with the reason and the next three deadlines", () => {
    const deadlines = [
      { key: "a", date: "2027-02-01", label: "Past", kind: "task" as const },
      { key: "b", date: "2027-03-05", label: "Order Sofa", kind: "order_by" as const },
      { key: "c", date: "2027-03-02", label: "Brief", kind: "task" as const },
      { key: "d", date: "2027-06-30", label: "Installation", kind: "milestone" as const },
      { key: "e", date: "2027-07-01", label: "Target Completion", kind: "milestone" as const },
    ];
    const onTrack = projectStatus({ installDate: "2027-06-30", risks: [], deadlines, today: "2027-03-01" });
    expect(onTrack).toMatchObject({ state: "on_track", label: "On Track", reason: null });
    expect(onTrack.next.map((d) => d.key)).toEqual(["c", "b", "d"]);
    const risks = planningRisks(plan({ lines: [{ id: "l1", requestId: "r", slotId: null, productName: "Sofa", expectedDeliveryDate: "2027-07-05", delivered: false }, { id: "l2", requestId: "r", slotId: null, productName: "Rug", expectedDeliveryDate: "2027-07-02", delivered: false }] }));
    expect(projectStatus({ installDate: "2027-06-30", risks, deadlines, today: "2027-03-01" })).toMatchObject({ state: "at_risk", label: "At Risk", reason: "Sofa arrives after installation, and 1 more item" });
    expect(projectStatus({ installDate: null, risks: [], deadlines: [], today: "2027-03-01" }).state).toBe("no_date");
  });
});

describe("late approvals", () => {
  it("moves the order by date and expected deliveries by the delay, through the dependency rule", () => {
    const shift = approvalShift({
      orderBy: "2027-05-01",
      approvedOn: "2027-05-06",
      lines: [
        { id: "l1", expectedDeliveryDate: "2027-06-20", delivered: false },
        { id: "l2", expectedDeliveryDate: "2027-06-25", delivered: true },
        { id: "l3", expectedDeliveryDate: null, delivered: false },
      ],
    });
    expect(shift.delayDays).toBe(5);
    expect(shift.orderBy).toBe("2027-05-06");
    expect([...shift.lines]).toEqual([["l1", "2027-06-25"]]);
  });

  it("moves nothing for an approval on time or with no order by date", () => {
    expect(approvalShift({ orderBy: "2027-05-01", approvedOn: "2027-05-01", lines: [] })).toMatchObject({ delayDays: 0, orderBy: "2027-05-01" });
    expect(approvalShift({ orderBy: "2027-05-01", approvedOn: "2027-04-20", lines: [] }).delayDays).toBe(0);
    expect(approvalShift({ orderBy: null, approvedOn: "2027-04-20", lines: [] }).delayDays).toBe(0);
  });

  it("puts a late approved item at risk once its date has moved", () => {
    const install = "2027-06-30";
    const orderBy = orderByDate({ installDate: install, leadTimeDays: 28 })!;
    const shift = approvalShift({ orderBy, approvedOn: "2027-06-09", lines: [] });
    const risks = planningRisks(plan({ installDate: install, today: "2027-06-09", items: [item({ id: "a", name: "Sofa", shiftDays: shift.delayDays })] }));
    expect(shift.delayDays).toBe(7);
    expect(risks[0]).toMatchObject({ slotId: "a", days: 7 });
    expect(risks[0].detail).toContain("approval came 7 days late");
  });
});

describe("signed proposal to phases", () => {
  it("fits the template's phases between the start and the target, with the milestones inside them", () => {
    const planned = planFromTemplate(standardResidentialTemplate, { start: "2027-01-04", target: "2027-04-04" });
    expect(planned.targetCompletion).toBe("2027-04-04");
    expect(planned.phases.map((p) => p.stage)).toEqual(["brief", "concept", "selection", "presentation", "approved", "ordering", "complete"]);
    expect(planned.phases[0].plannedStart).toBe("2027-01-04");
    const starts = planned.phases.map((p) => p.plannedStart!);
    expect([...starts].sort()).toEqual(starts);
    for (const p of planned.phases) expect(p.plannedEnd! <= "2027-04-04").toBe(true);
    expect(planned.installation > planned.phases.find((p) => p.stage === "ordering")!.plannedStart!).toBe(true);
    expect(planned.installation <= planned.targetCompletion).toBe(true);
  });

  it("uses the template's own length when there is no target, with installation on the install task", () => {
    const planned = planFromTemplate(standardResidentialTemplate, { start: "2027-01-04", target: null });
    // The standard template runs 154 days, and Install and Styling Day is 3 days into its last phase (day 140).
    expect(planned.targetCompletion).toBe("2027-06-07");
    expect(planned.installation).toBe("2027-05-27");
    expect(planned.phases.find((p) => p.stage === "complete")?.plannedStart).toBe("2027-05-24");
  });

  it("gives the same plan every time, so running it twice changes nothing", () => {
    expect(planFromTemplate(standardResidentialTemplate, { start: "2027-01-04", target: "2027-05-01" })).toEqual(planFromTemplate(standardResidentialTemplate, { start: "2027-01-04", target: "2027-05-01" }));
  });
});

describe("supplier replies", () => {
  it("reads a new date from a reply about delivery", () => {
    expect(deliveryUpdateFrom("Hi, the sofa is now on back order. New ETA 20 March.", "2027-02-10")).toEqual({ date: "2027-03-20", basis: "date", backorder: true, words: "20 Mar" });
  });

  it("rolls a date with no year into next year when it has passed", () => {
    expect(deliveryUpdateFrom("Delivery expected 5/1", "2027-11-20")?.date).toBe("2028-01-05");
  });

  it("reads a lead time when there is no date, using the longer end of a range", () => {
    expect(deliveryUpdateFrom("Out of stock, lead time is 4 to 6 weeks", "2027-02-10")).toMatchObject({ date: "2027-03-24", basis: "lead_time", backorder: true });
  });

  it("ignores replies that are not about delivery or give no date", () => {
    expect(deliveryUpdateFrom("Thanks, invoice attached for 20 March.", "2027-02-10")).toBeNull();
    expect(deliveryUpdateFrom("We will deliver soon.", "2027-02-10")).toBeNull();
  });
});

describe("mail moved into the inbox", () => {
  it("sends every /mail address to the Email tab, keeping the query", () => {
    expect(inboxPathForMail("/mail")).toBe("/inbox/email");
    expect(inboxPathForMail("/mail/")).toBe("/inbox/email");
    expect(inboxPathForMail("/mail", "?view=drafts&thread=abc")).toBe("/inbox/email?view=drafts&thread=abc");
    expect(inboxPathForMail("/mail/contacts")).toBe("/inbox/email/contacts");
    expect(inboxPathForMail("/mail/contacts", "?x=1")).toBe("/inbox/email/contacts?x=1");
    expect(inboxPathForMail("/mail/something-else", "?view=all")).toBe("/inbox/email?view=all");
  });

  it("leaves other addresses alone", () => {
    expect(inboxPathForMail("/projects/p1/mail")).toBeNull();
    expect(inboxPathForMail("/mailbox")).toBeNull();
    expect(inboxPathForMail("/inbox/email")).toBeNull();
  });
});

describe("needs you", () => {
  const now = new Date("2027-03-10T00:00:00Z");
  const feed = (id: string, kind: InboxItem["kind"], at: string, problem = false): InboxItem => ({ id, kind, title: id, detail: "", projectName: "Hillside House", at, href: "/", problem });
  const attention = (id: string, kind: AttentionItem["kind"], days: number): AttentionItem => ({ id, kind, title: id, detail: "", projectName: "Hillside House", href: "/", days });

  it("keeps only what waits on someone, urgent first, then newest", () => {
    const result = buildNeedsYou({
      feed: [feed("mail", "mail", "2027-03-09T00:00:00Z"), feed("render", "render", "2027-03-09T10:00:00Z"), feed("declined", "decision", "2027-03-01T00:00:00Z", true), feed("enquiry", "enquiry", "2027-03-08T00:00:00Z"), feed("own-task", "task", "2027-03-09T00:00:00Z", true)],
      drafts: [{ id: "t1", subject: "Re: Delivery", projectName: null, lastMessageAt: "2027-03-09T12:00:00Z", draftCount: 2 }],
      attention: [attention("task:1", "overdue", 4), attention("risk:1", "at_risk", 3), attention("order-by:1", "order_by", 0), attention("approval:1", "approval", 5)],
      now,
    });
    expect(result.urgent.map((i) => i.id)).toEqual(["attention:risk:1", "attention:task:1", "declined"]);
    expect(result.rest.map((i) => i.id)).toEqual(["draft:t1", "mail", "enquiry"]);
    expect(result.rest[0]).toMatchObject({ title: "2 Drafts to Approve", href: "/inbox/email?view=drafts&thread=t1", projectName: "No Project" });
    expect(result.urgent[0].title).toBe("At Risk: risk:1");
  });
});
