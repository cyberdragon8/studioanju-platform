import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MOCK_TRANSCRIPT, summariseMeeting, transcribeMeetingAudio } from "@/lib/ai/meeting-notes";
import { writeSwapReasons } from "@/lib/ai/swap-reasons";
import { writeWeeklySummary } from "@/lib/ai/weekly-summary";
import { describeActivity } from "@/lib/projects/activity-text";
import { applyBriefChange, draftFromAi, markDraftItem, meetingDraftSchema, mockMeetingDraft, previewBriefChange } from "@/lib/meetings/draft";
import { eligibleCandidates, lookMatch, rebalance, sizeCompatible, type RebalanceSettings, type SwapSlot } from "@/lib/pricing/rebalance";
import { cleanSwapReason, standardSwapReason } from "@/lib/selection/swap-reason";
import { acceptTaskSchema, newMeetingSchema, rebalanceSchema, taskSchema } from "@/lib/validation/assistants";
import { chaseActions, detectStuck, factsForModel, groundContent, numbersGrounded, standardContent, tidyActivity, usesGenderedPronoun, type StuckInput, type WeeklyFacts } from "@/lib/weekly/facts";
import { weeklyEmail } from "@/lib/weekly/generate";
import { brisbaneDate, daysBetween, daysSinceDate, isWeekStart, previousWeekStart, weekLabel, weekRange, weekStartOf } from "@/lib/weekly/week";

// ----- Week boundaries in Brisbane time -----

describe("weeks in Brisbane time", () => {
  it("gives the Brisbane calendar date, ten hours ahead of UTC all year", () => {
    expect(brisbaneDate(new Date("2026-12-13T13:59:59Z"))).toBe("2026-12-13");
    expect(brisbaneDate(new Date("2026-12-13T14:00:00Z"))).toBe("2026-12-14");
    // No daylight saving: the same offset in winter.
    expect(brisbaneDate(new Date("2026-06-30T14:00:00Z"))).toBe("2026-07-01");
  });

  it("starts the week on Monday, by the Brisbane calendar", () => {
    // Monday 14 December 2026.
    expect(weekStartOf(new Date("2026-12-14T00:00:00+10:00"))).toBe("2026-12-14");
    expect(weekStartOf(new Date("2026-12-16T09:30:00+10:00"))).toBe("2026-12-14");
    // Sunday night in Brisbane is still the same week.
    expect(weekStartOf(new Date("2026-12-20T23:59:59+10:00"))).toBe("2026-12-14");
    // One second later it is Monday in Brisbane, although it is still Sunday afternoon in UTC.
    expect(weekStartOf(new Date("2026-12-21T00:00:00+10:00"))).toBe("2026-12-21");
    expect(new Date("2026-12-21T00:00:00+10:00").toISOString()).toBe("2026-12-20T14:00:00.000Z");
  });

  it("reports on the week just finished when run on Monday morning", () => {
    // The cron runs at 21:00 UTC on Sunday, which is 7am Monday in Brisbane.
    const run = new Date("2026-12-20T21:00:00Z");
    expect(brisbaneDate(run)).toBe("2026-12-21");
    expect(previousWeekStart(run)).toBe("2026-12-14");
    // And across a year end.
    expect(previousWeekStart(new Date("2027-01-03T21:00:00Z"))).toBe("2026-12-28");
  });

  it("gives the moments a week starts and ends, end not included", () => {
    const { from, to } = weekRange("2026-12-14");
    expect(from.toISOString()).toBe("2026-12-13T14:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-20T14:00:00.000Z");
    expect(weekStartOf(from)).toBe("2026-12-14");
    expect(weekStartOf(new Date(to.getTime() - 1))).toBe("2026-12-14");
    expect(weekStartOf(to)).toBe("2026-12-21");
  });

  it("knows a Monday from any other day", () => {
    expect(isWeekStart("2026-12-14")).toBe(true);
    expect(isWeekStart("2026-12-15")).toBe(false);
    expect(isWeekStart("not a date")).toBe(false);
  });

  it("labels a week plainly, without dashes", () => {
    expect(weekLabel("2026-12-14")).toBe("14 to 20 Dec 2026");
    expect(weekLabel("2026-11-30")).toBe("30 Nov to 6 Dec 2026");
    expect(weekLabel("2026-12-28")).toBe("28 Dec 2026 to 3 Jan 2027");
  });

  it("counts whole Brisbane days", () => {
    expect(daysBetween(new Date("2026-12-14T23:00:00+10:00"), new Date("2026-12-15T01:00:00+10:00"))).toBe(1);
    expect(daysBetween(new Date("2026-12-15T01:00:00+10:00"), new Date("2026-12-15T23:00:00+10:00"))).toBe(0);
    expect(daysBetween(new Date("2026-12-20T00:00:00+10:00"), new Date("2026-12-14T00:00:00+10:00"))).toBe(0);
    expect(daysSinceDate("2026-12-10", new Date("2026-12-19T08:00:00+10:00"))).toBe(9);
    expect(daysSinceDate("2026-12-25", new Date("2026-12-19T08:00:00+10:00"))).toBe(0);
  });
});

// ----- Stuck item detection -----

const now = new Date("2026-12-19T09:00:00+10:00");
const quiet: StuckInput = { projectId: "p1", now, presentations: [], unanswered: null, invoices: [], orders: [], supplyProblems: [], tasks: [] };

describe("stuck item detection", () => {
  it("finds nothing stuck on a quiet project", () => {
    expect(detectStuck(quiet)).toEqual([]);
  });

  it("flags an invoice the day after it was due, with what is outstanding", () => {
    const due = (dueDate: string, outstandingCents = 220000) => detectStuck({ ...quiet, invoices: [{ id: "i1", title: "Deposit Invoice", dueDate, outstandingCents }] });
    expect(due("2026-12-19")).toEqual([]);
    expect(due("2026-12-25")).toEqual([]);
    const [item] = due("2026-12-10");
    expect(item).toMatchObject({ id: "invoice:i1", kind: "invoice", days: 9, href: "/projects/p1/money" });
    expect(item.text).toBe("Deposit Invoice is 9 days overdue, with $2,200 outstanding");
    expect(due("2026-12-18")[0].text).toContain("1 day overdue");
    // Fully paid invoices are never stuck.
    expect(due("2026-12-01", 0)).toEqual([]);
  });

  it("flags client messages with no reply after a day, counted from the oldest", () => {
    const at = (oldestAt: string, count = 2) => detectStuck({ ...quiet, unanswered: { count, oldestAt: new Date(oldestAt) } });
    expect(at("2026-12-19T07:00:00+10:00")).toEqual([]);
    expect(at("2026-12-18T22:00:00+10:00")[0]).toMatchObject({ kind: "message", days: 1, text: "2 client messages have had no reply for 1 day" });
    expect(at("2026-12-16T10:00:00+10:00", 1)[0].text).toBe("1 client message has had no reply for 3 days");
    expect(at("2026-12-16T10:00:00+10:00", 0)).toEqual([]);
  });

  it("flags items waiting on the client two days after a presentation was published", () => {
    const published = (publishedAt: string, waiting = 4) => detectStuck({ ...quiet, presentations: [{ id: "pr1", title: "Living Room Concepts", publishedAt: new Date(publishedAt), waiting }] });
    expect(published("2026-12-18T09:00:00+10:00")).toEqual([]);
    expect(published("2026-12-12T09:00:00+10:00", 0)).toEqual([]);
    expect(published("2026-12-12T09:00:00+10:00")[0]).toMatchObject({ kind: "decision", days: 7, href: "/projects/p1/presentations/pr1", text: "4 items in Living Room Concepts have waited 7 days for the client's decision" });
    expect(published("2026-12-17T09:00:00+10:00", 1)[0].text).toBe("1 item in Living Room Concepts has waited 2 days for the client's decision");
  });

  it("flags an order past its lead time only when something is not delivered and the lead time is known", () => {
    const order = (over: Partial<StuckInput["orders"][number]>) => detectStuck({ ...quiet, orders: [{ requestId: "r1", supplierName: "Timber Supplier", poNumber: "PO-12", sentAt: new Date("2026-11-19T09:00:00+10:00"), leadTimeDays: 21, undelivered: 2, ...over }] });
    expect(order({})[0]).toMatchObject({ kind: "order", days: 9, text: "Order PO-12 with Timber Supplier is 9 days past its expected delivery, with 2 items not marked delivered" });
    expect(order({ leadTimeDays: 30 })).toEqual([]);
    expect(order({ leadTimeDays: null })).toEqual([]);
    expect(order({ undelivered: 0 })).toEqual([]);
  });

  it("lists supply problems once each and overdue tasks", () => {
    const stuck = detectStuck({
      ...quiet,
      supplyProblems: [
        { requestId: "r1", supplierName: "Rug Supplier", productName: "Wool Rug", status: "backordered" },
        { requestId: "r1", supplierName: "Rug Supplier", productName: "Wool Rug", status: "backordered" },
        { requestId: "r2", supplierName: "Lamp Supplier", productName: "Brass Lamp", status: "unavailable" },
      ],
      tasks: [
        { id: "t1", title: "Send samples", dueDate: "2026-12-15" },
        { id: "t2", title: "Book the painter", dueDate: null },
        { id: "t3", title: "Confirm tiles", dueDate: "2026-12-30" },
      ],
    });
    expect(stuck.map((s) => s.kind)).toEqual(["supply", "supply", "task"]);
    expect(stuck.map((s) => s.text)).toContain("Lamp Supplier cannot supply Brass Lamp");
    expect(stuck.at(-1)).toMatchObject({ days: 4, text: 'The task "Send samples" was due 4 days ago' });
  });

  it("orders by what matters most, then the longest wait", () => {
    const stuck = detectStuck({
      ...quiet,
      tasks: [{ id: "t1", title: "Send samples", dueDate: "2026-11-01" }],
      unanswered: { count: 1, oldestAt: new Date("2026-12-17T09:00:00+10:00") },
      invoices: [
        { id: "a", title: "Deposit Invoice", dueDate: "2026-12-15", outstandingCents: 1000 },
        { id: "b", title: "Progress Invoice", dueDate: "2026-12-01", outstandingCents: 1000 },
      ],
    });
    expect(stuck.map((s) => s.id)).toEqual(["invoice:b", "invoice:a", "message:thread", "task:t1"]);
  });
});

describe("what to chase next", () => {
  const open = { itemsToChoose: 0, openTasks: 0 };

  it("always gives three actions with links, filling from the project's next steps", () => {
    const none = chaseActions("p1", [], open);
    expect(none).toHaveLength(3);
    expect(none.every((a) => a.href.startsWith("/projects/p1"))).toBe(true);
    const withOpen = chaseActions("p1", [], { itemsToChoose: 3, openTasks: 1 });
    expect(withOpen.map((a) => a.id)).toEqual(["next:selections", "next:tasks", "next:update"]);
    expect(withOpen[0].text).toBe("Choose products for the 3 items still without a selection");
    expect(withOpen[1].text).toBe("Work through the 1 open task");
  });

  it("takes the worst of each kind before a second of the same kind", () => {
    const stuck = detectStuck({
      ...quiet,
      invoices: [
        { id: "a", title: "Deposit Invoice", dueDate: "2026-12-15", outstandingCents: 1000 },
        { id: "b", title: "Progress Invoice", dueDate: "2026-12-01", outstandingCents: 1000 },
      ],
      unanswered: { count: 2, oldestAt: new Date("2026-12-16T09:00:00+10:00") },
      tasks: [{ id: "t1", title: "Send samples", dueDate: "2026-12-10" }],
    });
    const actions = chaseActions("p1", stuck, open);
    expect(actions.map((a) => a.id)).toEqual(["invoice:b", "message:thread", "task:t1"]);
    expect(actions[0]).toMatchObject({ text: "Chase payment of Progress Invoice, 18 days overdue", href: "/projects/p1/money", linkLabel: "Open Money" });
    // With only invoices stuck, the second invoice is used before any filler.
    const onlyInvoices = chaseActions("p1", stuck.filter((s) => s.kind === "invoice"), open);
    expect(onlyInvoices.map((a) => a.id)).toEqual(["invoice:b", "invoice:a", "next:update"]);
  });
});

// ----- Weekly wording stays on the facts -----

function factsFor(input: Partial<StuckInput> = {}, moved: Partial<WeeklyFacts["moved"]> = {}): WeeklyFacts {
  const stuck = detectStuck({ ...quiet, ...input });
  const open = { itemsToChoose: 2, openTasks: 0 };
  return {
    projectName: "Hillside Renovation",
    weekStart: "2026-12-14",
    weekLabel: weekLabel("2026-12-14"),
    asOf: now.toISOString(),
    moved: { activity: ["Dana chose a product for the Sofa"], activityCount: 1, clientMessages: 0, studioMessages: 0, approvals: 0, declines: 0, ordersSent: 0, supplierReplies: 0, invoicesRaised: 0, paymentsReceived: 0, paymentsCents: 0, tasksDone: 0, meetings: 0, ...moved },
    stuck,
    chase: chaseActions("p1", stuck, open),
    open,
  };
}

describe("weekly summary wording", () => {
  const facts = factsFor({ invoices: [{ id: "i1", title: "Deposit Invoice", dueDate: "2026-12-10", outstandingCents: 220000 }] }, { clientMessages: 3, approvals: 4, paymentsReceived: 1, paymentsCents: 550000 });

  it("writes a standard summary straight from the facts", () => {
    const content = standardContent(facts);
    expect(content.source).toBe("standard");
    expect(content.headline).toBe("1 thing needs attention on Hillside Renovation");
    expect(content.moved).toBe("3 messages came in from the client, the client approved 4 items and 1 payment of $5,500 came in. 1 change was made on the project.");
    expect(content.stuck).toBe("Deposit Invoice is 9 days overdue, with $2,200 outstanding.");
    expect(content.chase).toHaveLength(3);
    expect(standardContent(factsFor({}, { activity: [], activityCount: 0 }))).toMatchObject({ headline: "A quiet week on Hillside Renovation", moved: "Nothing was recorded on this project this week.", stuck: "Nothing is stuck." });
    for (const text of [content.headline, content.moved, content.stuck, ...content.chase.map((c) => c.text)]) expect(/[–—]/.test(text)).toBe(false);
  });

  it("accepts wording whose figures all come from the facts", () => {
    expect(numbersGrounded("The Deposit Invoice is 9 days overdue with $2,200 outstanding.", facts)).toBe(true);
    expect(numbersGrounded("Four approvals came in and nothing else changed.", facts)).toBe(true);
    expect(numbersGrounded("The client approved 4 items and paid $5,500.", facts)).toBe(true);
  });

  it("rejects wording with a figure that is not in the facts, such as a total the model worked out", () => {
    expect(numbersGrounded("The client owes $7,700 in total.", facts)).toBe(false);
    expect(numbersGrounded("The invoice is 10 days overdue.", facts)).toBe(false);
    expect(numbersGrounded("5 approvals came in.", facts)).toBe(false);
  });

  it("keeps grounded sentences, replaces ungrounded ones, and never lets the model change the links", () => {
    const standard = standardContent(facts);
    const content = groundContent(
      {
        headline: "Payment is the thing to chase — 9 days overdue",
        moved: "A strong week with 12 approvals.",
        stuck: "The Deposit Invoice has $2,200 outstanding, 9 days overdue.",
        chase: [
          { id: "invoice:i1", text: "Ring the client about the Deposit Invoice today" },
          { id: "made:up", text: "Do something that was never in the facts" },
        ],
      },
      facts,
    );
    expect(content.source).toBe("ai");
    expect(content.headline).toBe("Payment is the thing to chase, 9 days overdue");
    expect(content.moved).toBe(standard.moved);
    expect(content.stuck).toBe("The Deposit Invoice has $2,200 outstanding, 9 days overdue.");
    expect(content.chase.map((c) => c.id)).toEqual(facts.chase.map((c) => c.id));
    expect(content.chase[0].text).toBe("Ring the client about the Deposit Invoice today");
    expect(content.chase[1].text).toBe(standard.chase[1].text);
    expect(groundContent({ headline: "", moved: "", stuck: "", chase: [] }, facts)).toEqual(standard);
  });

  it("never lets a summary call a person he or she, and falls back to the standard wording when it does", () => {
    for (const text of ["He also made 3 changes.", "Sam sent her the update.", "His order is late.", "She approved it."]) expect(usesGenderedPronoun(text)).toBe(true);
    for (const text of ["Sam also made 3 changes.", "They approved it.", "The Shelf in the Hero Image arrived.", "Theme and hearth chosen."]) expect(usesGenderedPronoun(text)).toBe(false);
    const standard = standardContent(facts);
    const content = groundContent({ headline: "She had a busy week", moved: "Dana chose a product. He also made 1 change.", stuck: "The Deposit Invoice is 9 days overdue.", chase: [{ id: "invoice:i1", text: "Ask him about the Deposit Invoice" }] }, facts);
    expect(content.headline).toBe(standard.headline);
    expect(content.moved).toBe(standard.moved);
    expect(content.stuck).toBe("The Deposit Invoice is 9 days overdue.");
    expect(content.chase[0].text).toBe(standard.chase[0].text);
    for (const text of [standard.headline, standard.moved, standard.stuck, ...standard.chase.map((c) => c.text)]) expect(usesGenderedPronoun(text)).toBe(false);
  });

  it("names each change once and never leaves a target empty", () => {
    expect(tidyActivity(["Dana saved the style profile for the Lounge", "Dana saved the style profile", "Dana saved the style profile for the Lounge.", "Dana chose a product for the Sofa"])).toEqual(["Dana saved the style profile for the Lounge", "Dana chose a product for the Sofa"]);
    expect(tidyActivity(["Dana saved the style profile for the Lounge", "Dana saved the style profile for the whole project"])).toHaveLength(2);
    expect(tidyActivity(["Dana added a task", "Dana added a task: Book the painter", "  "])).toEqual(["Dana added a task: Book the painter"]);
    const doubled = factsFor({}, { activity: ["Dana saved the style profile for the Lounge", "Dana saved the style profile", "Dana saved the style profile for the Lounge"] });
    expect(factsForModel(doubled).activity).toEqual(["Dana saved the style profile for the Lounge"]);
  });

  it("builds one email for several projects, stuck projects first, with the way to turn it off", () => {
    const calm = factsFor({}, {});
    const email = weeklyEmail({
      firstName: "Dana",
      weekStart: "2026-12-14",
      origin: "https://app.example.test",
      projects: [
        { id: "p2", name: "Calm Cottage", facts: { ...calm, projectName: "Calm Cottage" }, content: standardContent({ ...calm, projectName: "Calm Cottage" }) },
        { id: "p1", name: "Hillside Renovation", facts, content: standardContent(facts) },
      ],
    });
    expect(email.subject).toBe("Your Projects This Week: 14 to 20 Dec 2026");
    expect(email.text.indexOf("Hillside Renovation")).toBeLessThan(email.text.indexOf("Calm Cottage"));
    expect(email.text).toContain("One project has something waiting.");
    expect(email.text).toContain("https://app.example.test/projects/p1/money");
    expect(email.text).toContain("https://app.example.test/settings/notifications");
    expect(email.html).toContain("Chase Next");
    expect(/[–—]/.test(email.text)).toBe(false);
  });
});

// ----- Brief change application -----

describe("applying a brief change", () => {
  const add = (text: string, target: "brief" | "scope" | "constraints" | "room" = "brief") => ({ mode: "add" as const, find: "", text, target });
  const replace = (find: string, text: string, target: "brief" | "scope" | "constraints" | "room" = "brief") => ({ mode: "replace" as const, find, text, target });

  it("adds a paragraph to the brief and a line to a list", () => {
    expect(applyBriefChange(null, add("More storage in the living areas."))).toEqual({ next: "More storage in the living areas.", applied: "added" });
    expect(applyBriefChange("A calm family home.", add("More storage in the living areas."))).toEqual({ next: "A calm family home.\n\nMore storage in the living areas.", applied: "added" });
    expect(applyBriefChange("Paint the hallway", add("Replace the hallway light", "scope"))).toEqual({ next: "Paint the hallway\nReplace the hallway light", applied: "added" });
    expect(applyBriefChange("Dog friendly fabrics", add("No glass tables", "constraints")).next).toBe("Dog friendly fabrics\nNo glass tables");
  });

  it("does not add what the text already says", () => {
    expect(applyBriefChange("A calm family home.\n\nMore storage in the living areas.", add("more storage  in the living areas."))).toEqual({ next: "A calm family home.\n\nMore storage in the living areas.", applied: "unchanged" });
    expect(applyBriefChange("Anything", add("   "))).toEqual({ next: "Anything", applied: "unchanged" });
  });

  it("replaces the first place the old words appear, whatever the spacing or capitals", () => {
    const current = "The clients want a white kitchen with brass handles.\n\nKeep the timber floor.";
    expect(applyBriefChange(current, replace("a white kitchen", "a sage green kitchen"))).toEqual({ next: "The clients want a sage green kitchen with brass handles.\n\nKeep the timber floor.", applied: "replaced" });
    expect(applyBriefChange(current, replace("A  White\nKitchen", "a sage green kitchen")).applied).toBe("replaced");
    expect(applyBriefChange("white, white, white", replace("white", "cream")).next).toBe("cream, white, white");
  });

  it("removes words when the replacement is empty, and tidies what is left", () => {
    expect(applyBriefChange("Paint the hallway\nReplace the hallway light\nNew rug", replace("Replace the hallway light", "", "scope"))).toEqual({ next: "Paint the hallway\n\nNew rug", applied: "replaced" });
    expect(applyBriefChange("Only this", replace("Only this", ""))).toEqual({ next: null, applied: "replaced" });
  });

  it("adds instead when the words to replace are no longer there, so an accepted change is never lost", () => {
    expect(applyBriefChange("The clients want a cream kitchen.", replace("a white kitchen", "A sage green kitchen."))).toEqual({ next: "The clients want a cream kitchen.\n\nA sage green kitchen.", applied: "added" });
    expect(applyBriefChange("Nothing to do with it.", replace("a white kitchen", ""))).toEqual({ next: "Nothing to do with it.", applied: "unchanged" });
  });

  it("treats special characters in the old words as plain text", () => {
    expect(applyBriefChange("Budget is $40,000 (ex GST).", replace("$40,000 (ex GST)", "$45,000 (ex GST)")).next).toBe("Budget is $45,000 (ex GST).");
  });

  it("never grows past the field's limit", () => {
    expect(applyBriefChange("a".repeat(1990), add("b".repeat(50), "room"), 2000).next).toHaveLength(2000);
  });

  it("shows the before and after for review", () => {
    expect(previewBriefChange("A calm family home.", add("More storage."))).toEqual({ before: "A calm family home.", after: "A calm family home.\n\nMore storage.", applied: "added" });
    expect(previewBriefChange(null, add("More storage."))).toEqual({ before: "", after: "More storage.", applied: "added" });
  });
});

describe("meeting drafts", () => {
  const raw = {
    summary: "  Talked through the kitchen.  ",
    decisions: ["Keep the timber floor", "keep the timber floor", ""],
    briefChanges: [
      { target: "room", roomName: "living room", mode: "add", find: "", text: "More storage beside the fireplace.", reason: "Asked for by the client." },
      { target: "room", roomName: "Study", mode: "replace", find: "old desk", text: "A built in desk.", reason: "" },
      { target: "scope", roomName: "", mode: "replace", find: "", text: "Paint the hallway", reason: "" },
      { target: "nonsense", roomName: "", mode: "add", find: "", text: "Lighter colours overall.", reason: "" },
      { target: "brief", roomName: "", mode: "add", find: "", text: "   ", reason: "" },
    ],
    tasks: [
      { title: "Send fabric samples", owner: "Dana", dueDate: "2026-12-24" },
      { title: "Book the painter", owner: "", dueDate: "next Friday" },
      { title: "x", owner: "", dueDate: "" },
    ],
    questions: ["Is the rug staying?"],
  };
  const draft = draftFromAi(raw, { rooms: ["Living Room", "Kitchen"] });

  it("cleans what the model returns and starts everything as pending", () => {
    expect(meetingDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.summary).toBe("Talked through the kitchen.");
    expect(draft.decisions).toEqual(["Keep the timber floor"]);
    expect(draft.briefChanges.map((c) => c.status)).toEqual(["pending", "pending", "pending", "pending"]);
    expect(draft.briefChanges.map((c) => c.id)).toEqual(["b1", "b2", "b3", "b4"]);
    expect(draft.tasks).toEqual([
      { id: "t1", title: "Send fabric samples", owner: "Dana", dueDate: "2026-12-24", status: "pending" },
      { id: "t2", title: "Book the painter", owner: "", dueDate: null, status: "pending" },
    ]);
  });

  it("matches rooms by name, and keeps a change for an unknown room as a brief addition that names it", () => {
    expect(draft.briefChanges[0]).toMatchObject({ target: "room", roomName: "Living Room", mode: "add" });
    expect(draft.briefChanges[1]).toMatchObject({ target: "brief", roomName: null, mode: "add", find: "", text: "Study: A built in desk." });
    // A replace with nothing to find is an addition. An unknown target goes to the brief.
    expect(draft.briefChanges[2]).toMatchObject({ target: "scope", mode: "add", text: "Paint the hallway" });
    expect(draft.briefChanges[3]).toMatchObject({ target: "brief", text: "Lighter colours overall." });
  });

  it("marks one item without touching the others", () => {
    const next = markDraftItem(draft, "briefChanges", "b2", "accepted");
    expect(next.briefChanges.map((c) => c.status)).toEqual(["pending", "accepted", "pending", "pending"]);
    expect(draft.briefChanges[1].status).toBe("pending");
    expect(markDraftItem(draft, "tasks", "t2", "rejected").tasks.map((t) => t.status)).toEqual(["pending", "rejected"]);
    expect(markDraftItem(draft, "tasks", "nope", "accepted")).toEqual(draft);
  });

  it("builds a deterministic draft from the notes when AI is mocked", () => {
    const text = "We walked the house.\nDecision: Keep the timber dining table\nTask: Order fabric samples\nLiving Room: Add built in shelving beside the fireplace\nScope: Paint the hallway\nShould the hallway runner stay?";
    const mock = mockMeetingDraft({ text, rooms: ["Living Room"], heldOn: "2026-12-14", defaultOwner: "Dana Designer" });
    expect(mock).toEqual(mockMeetingDraft({ text, rooms: ["Living Room"], heldOn: "2026-12-14", defaultOwner: "Dana Designer" }));
    expect(mock.summary).toBe("Talked through the project with the client. We walked the house.");
    expect(mock.decisions).toEqual(["Keep the timber dining table"]);
    expect(mock.tasks).toEqual([{ id: "t1", title: "Order fabric samples", owner: "Dana Designer", dueDate: "2026-12-21", status: "pending" }]);
    expect(mock.briefChanges.map((c) => [c.target, c.roomName, c.text])).toEqual([
      ["room", "Living Room", "Add built in shelving beside the fireplace"],
      ["scope", null, "Paint the hallway"],
    ]);
    expect(mock.questions).toEqual(["Should the hallway runner stay?"]);
    // Notes with nothing labelled still give something to review.
    const bare = mockMeetingDraft({ text: "A short chat.", rooms: [], heldOn: "2026-12-14", defaultOwner: "Dana Designer" });
    expect(bare.briefChanges).toHaveLength(1);
    expect(bare.tasks).toHaveLength(1);
  });

  it("validates the forms with clear messages", () => {
    expect(newMeetingSchema.safeParse({ title: "Kitchen Walk Through", kind: "site_visit", source: "notes", notes: "Some notes" }).success).toBe(true);
    expect(newMeetingSchema.safeParse({ title: "K", kind: "site_visit", source: "notes", notes: "" }).error?.issues[0].message).toBe("Give the meeting a title, like Kitchen Walk Through");
    expect(newMeetingSchema.safeParse({ title: "Kitchen", kind: "podcast", source: "notes", notes: "" }).success).toBe(false);
    expect(taskSchema.safeParse({ title: "Send samples", owner: "", dueDate: "" }).success).toBe(true);
    expect(taskSchema.safeParse({ title: "Send samples", owner: "", dueDate: "24/12/2026" }).error?.issues[0].message).toBe("Enter a valid date");
    expect(acceptTaskSchema.safeParse({ taskId: "t1", title: "", owner: "", dueDate: "" }).error?.issues[0].message).toBe("Say what needs doing");
  });
});

// ----- Swap selection optimiser -----

const slot = (id: string, currentSellCents: number, candidates: [string, number, number, number?][], over: Partial<SwapSlot> = {}): SwapSlot => ({
  id,
  roomId: "living",
  quantity: 1,
  currentSellCents,
  locked: false,
  approved: false,
  candidates: candidates.map(([cid, sellCents, look, marginBps]) => ({ id: cid, sellCents, look, marginBps: marginBps ?? 3000 })),
  ...over,
});
const picks = (result: ReturnType<typeof rebalance>) => Object.fromEntries(result.swaps.map((s) => [s.slotId, s.candidateId]));

describe("budget rebalancer: choosing swaps", () => {
  it("changes nothing when there is nothing to save", () => {
    expect(rebalance([slot("sofa", 5000, [["s1", 3000, 90]])], { targetSavingCents: 0 })).toEqual({ swaps: [], savingCents: 0, reachesTarget: true });
  });

  it("takes the one swap that reaches the target with the closest look", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 4000, 95], ["sofa-b", 3000, 60]]), slot("rug", 2000, [["rug-a", 1200, 80]])];
    // $10 is needed: the sofa swap at 95 beats the rug at 80 and the cheaper sofa at 60.
    const result = rebalance(slots, { targetSavingCents: 1000 });
    expect(picks(result)).toEqual({ sofa: "sofa-a" });
    expect(result).toMatchObject({ savingCents: 1000, reachesTarget: true });
  });

  it("prefers two close matches to one poor match", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 4200, 95], ["sofa-b", 3500, 40]]), slot("rug", 2000, [["rug-a", 1300, 92]])];
    // $15 is needed. One swap to sofa-b does it at a look of 40. Two swaps do it at 95 and 92.
    const result = rebalance(slots, { targetSavingCents: 1500 });
    expect(picks(result)).toEqual({ sofa: "sofa-a", rug: "rug-a" });
    expect(result.savingCents).toBe(1500);
  });

  it("changes as few items as it can when looks are equal", () => {
    const slots = [slot("a", 3000, [["a1", 2000, 90]]), slot("b", 3000, [["b1", 2500, 100], ["b2", 2000, 90]]), slot("c", 3000, [["c1", 2500, 100]])];
    // $10 is needed: b1 and c1 together lose nothing in look, a1 alone loses ten points.
    expect(picks(rebalance(slots, { targetSavingCents: 1000 }))).toEqual({ b: "b1", c: "c1" });
    // With equal looks throughout, one swap is better than two.
    const equal = [slot("a", 3000, [["a1", 2000, 90]]), slot("b", 3000, [["b1", 2500, 95]]), slot("c", 3000, [["c1", 2500, 95]])];
    expect(picks(rebalance(equal, { targetSavingCents: 1000 }))).toEqual({ a: "a1" });
  });

  it("counts quantity in the saving", () => {
    const slots = [slot("chairs", 1000, [["chair-a", 800, 90]], { quantity: 6 }), slot("table", 4000, [["table-a", 3000, 95]])];
    // Six chairs save $12 between them, more than the table's $10, and $11 is needed.
    const result = rebalance(slots, { targetSavingCents: 1100 });
    expect(picks(result)).toEqual({ chairs: "chair-a" });
    expect(result.savingCents).toBe(1200);
  });

  it("never proposes a product that is not cheaper", () => {
    const slots = [slot("sofa", 5000, [["dearer", 6000, 100], ["same", 5000, 100], ["cheaper", 4900, 50]])];
    const result = rebalance(slots, { targetSavingCents: 100 });
    expect(picks(result)).toEqual({ sofa: "cheaper" });
  });

  it("leaves locked items alone, even when that means falling short", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 1000, 99]], { locked: true }), slot("rug", 2000, [["rug-a", 1500, 70]])];
    const result = rebalance(slots, { targetSavingCents: 2000 });
    expect(picks(result)).toEqual({ rug: "rug-a" });
    expect(result).toMatchObject({ savingCents: 500, reachesTarget: false });
  });

  it("leaves items approved by the client alone unless they are included", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 3000, 99]], { approved: true }), slot("rug", 2000, [["rug-a", 1000, 60]])];
    expect(picks(rebalance(slots, { targetSavingCents: 1000 }))).toEqual({ rug: "rug-a" });
    expect(picks(rebalance(slots, { targetSavingCents: 1000, includeApproved: true }))).toEqual({ sofa: "sofa-a" });
  });

  it("only touches rooms in play and items not skipped", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 3000, 99]]), slot("bed", 5000, [["bed-a", 3000, 70]], { roomId: "bedroom" }), slot("lamp", 5000, [["lamp-a", 3000, 65]], { roomId: "bedroom" })];
    expect(picks(rebalance(slots, { targetSavingCents: 1000 }))).toEqual({ sofa: "sofa-a" });
    expect(picks(rebalance(slots, { targetSavingCents: 1000, roomIds: ["bedroom"] }))).toEqual({ bed: "bed-a" });
    expect(picks(rebalance(slots, { targetSavingCents: 1000, roomIds: ["bedroom"], excludeSlotIds: ["bed"] }))).toEqual({ lamp: "lamp-a" });
  });

  it("protects the minimum margin", () => {
    const slots = [slot("sofa", 5000, [["thin", 3000, 99, 1500], ["healthy", 3500, 80, 3200], ["unknown", 3000, 99, undefined]])];
    slots[0].candidates[2].marginBps = null;
    expect(picks(rebalance(slots, { targetSavingCents: 1000 }))).toEqual({ sofa: "thin" });
    expect(picks(rebalance(slots, { targetSavingCents: 1000, minMarginBps: 2500 }))).toEqual({ sofa: "healthy" });
    expect(eligibleCandidates(slots[0], { targetSavingCents: 0, minMarginBps: 2500 }).map((c) => c.id)).toEqual(["healthy"]);
    // Nothing clears a very high minimum, so nothing is proposed.
    expect(rebalance(slots, { targetSavingCents: 1000, minMarginBps: 9000 })).toEqual({ swaps: [], savingCents: 0, reachesTarget: false });
  });

  it("brings each room within its own budget when asked", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 4000, 99]]), slot("bed", 5000, [["bed-a", 4000, 60]], { roomId: "bedroom" })];
    // The project needs $10 and the living room swap looks best, but the bedroom is $10 over on its own.
    expect(picks(rebalance(slots, { targetSavingCents: 1000 }))).toEqual({ sofa: "sofa-a" });
    expect(picks(rebalance(slots, { targetSavingCents: 1000, roomMinSavingCents: { bedroom: 1000 } }))).toEqual({ bed: "bed-a" });
    // A room over budget with nothing that can change makes the target unreachable, and that is said.
    expect(rebalance(slots, { targetSavingCents: 1000, roomMinSavingCents: { kitchen: 500 } }).reachesTarget).toBe(false);
  });

  it("keeps swaps the designer already accepted and counts them towards the target", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 4500, 50]]), slot("rug", 2000, [["rug-a", 1500, 99]]), slot("lamp", 2000, [["lamp-a", 1500, 98]])];
    const result = rebalance(slots, { targetSavingCents: 1000, forced: { sofa: "sofa-a" } });
    // The accepted sofa swap saves $5, so one more $5 swap is enough, and the closest look is chosen.
    expect(picks(result)).toEqual({ sofa: "sofa-a", rug: "rug-a" });
    expect(result.savingCents).toBe(1000);
  });

  it("says so when the target cannot be reached, and offers the most that can be saved", () => {
    const slots = [slot("sofa", 5000, [["sofa-a", 4500, 90], ["sofa-b", 4000, 50]]), slot("rug", 2000, [["rug-a", 1800, 90]])];
    const result = rebalance(slots, { targetSavingCents: 5000 });
    expect(result.reachesTarget).toBe(false);
    expect(picks(result)).toEqual({ sofa: "sofa-b", rug: "rug-a" });
    expect(result.savingCents).toBe(1200);
  });

  it("orders the alternatives by look, then price", () => {
    const s = slot("sofa", 5000, [["c", 3000, 70], ["a", 4000, 90], ["b", 3500, 90], ["dear", 5500, 99]]);
    expect(eligibleCandidates(s, { targetSavingCents: 0 }).map((c) => c.id)).toEqual(["b", "a", "c"]);
  });

  it("reaches large targets without ever saving less than asked", () => {
    // Dollar amounts with odd cents, so savings do not sit neatly on the grid.
    const slots = Array.from({ length: 12 }, (_, i) => slot(`s${i}`, 250_000 + i * 1_337, [[`s${i}-a`, 190_000 + i * 911, 90 - i], [`s${i}-b`, 120_000 + i * 733, 60 - i]], { roomId: i % 2 ? "living" : "bedroom" }));
    for (const target of [123_456, 400_001, 777_777, 1_000_000]) {
      const result = rebalance(slots, { targetSavingCents: target });
      expect(result.reachesTarget, String(target)).toBe(true);
      expect(result.savingCents).toBeGreaterThanOrEqual(target);
      expect(result.savingCents).toBe(result.swaps.reduce((sum, s) => sum + s.savingCents, 0));
    }
  });

  it("finds the same answer as trying every combination", () => {
    // A small seeded generator, so the cases are the same on every run.
    let seed = 20261214;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 4294967296) * n);
    };
    const loss = (look: number) => Math.round((100 - look) * 100) + 1;

    let solved = 0;
    for (let round = 0; round < 400; round++) {
      const slots: SwapSlot[] = Array.from({ length: 2 + random(4) }, (_, i) => {
        const current = 400 + random(600);
        return {
          id: `s${i}`,
          roomId: random(2) ? "a" : "b",
          quantity: 1 + random(2),
          currentSellCents: current,
          locked: random(8) === 0,
          approved: random(8) === 0,
          candidates: Array.from({ length: random(4) }, (_, j) => ({ id: `s${i}c${j}`, sellCents: 100 + random(current + 100), look: random(101), marginBps: random(5) === 0 ? null : random(5000) })),
        };
      });
      const settings: RebalanceSettings = {
        targetSavingCents: random(900),
        roomIds: random(4) === 0 ? ["a"] : null,
        minMarginBps: random(3) === 0 ? 2000 : null,
        includeApproved: random(3) === 0,
        roomMinSavingCents: random(4) === 0 ? { b: random(300) } : {},
      };
      const result = rebalance(slots, settings);

      // Every proposed swap must be allowed, whatever else happens.
      for (const swap of result.swaps) {
        const s = slots.find((x) => x.id === swap.slotId)!;
        const c = s.candidates.find((x) => x.id === swap.candidateId)!;
        expect(s.locked).toBe(false);
        if (!settings.includeApproved) expect(s.approved).toBe(false);
        if (settings.roomIds) expect(settings.roomIds).toContain(s.roomId);
        expect(c.sellCents).toBeLessThan(s.currentSellCents);
        if (settings.minMarginBps != null) expect(c.marginBps ?? -1).toBeGreaterThanOrEqual(settings.minMarginBps);
        expect(swap.savingCents).toBe((s.currentSellCents - c.sellCents) * s.quantity);
      }
      expect(new Set(result.swaps.map((s) => s.slotId)).size).toBe(result.swaps.length);

      // Try every combination of keep or swap.
      const options = slots.map((s) => [null, ...eligibleCandidates(s, settings)]);
      const roomBIncluded = !settings.roomIds || settings.roomIds.includes("b");
      const minB = roomBIncluded ? (settings.roomMinSavingCents?.b ?? 0) : 0;
      let best: { loss: number } | null = null;
      const walk = (i: number, saving: number, savingB: number, total: number) => {
        if (i === slots.length) {
          if (saving >= Math.max(settings.targetSavingCents, minB) && savingB >= minB && (!best || total < best.loss)) best = { loss: total };
          return;
        }
        for (const c of options[i]) {
          const s = c ? (slots[i].currentSellCents - c.sellCents) * slots[i].quantity : 0;
          walk(i + 1, saving + s, savingB + (slots[i].roomId === "b" ? s : 0), total + (c ? loss(c.look) : 0));
        }
      };
      walk(0, 0, 0, 0);

      const found = best as { loss: number } | null;
      const resultLoss = result.swaps.reduce((sum, s) => sum + loss(s.look), 0);
      if (found && found.loss > 0) solved++;
      expect(result.reachesTarget, `round ${round}`).toBe(found !== null);
      if (found) {
        expect(result.savingCents, `round ${round}`).toBeGreaterThanOrEqual(settings.targetSavingCents);
        expect(resultLoss, `round ${round}`).toBe(found.loss);
      }
    }
    // Enough of the cases must really need swaps, or this test proves nothing.
    expect(solved).toBeGreaterThan(100);
  });
});

describe("budget rebalancer: size and look", () => {
  it("keeps a swap close to the current size and inside the room", () => {
    const sofa = { widthMm: 2400, depthMm: 950 };
    expect(sizeCompatible(sofa, { widthMm: 2300, depthMm: 900 }, 4000)).toBe(true);
    // Up to a tenth larger is fine. More is not.
    expect(sizeCompatible(sofa, { widthMm: 2640, depthMm: 950 }, 4000)).toBe(true);
    expect(sizeCompatible(sofa, { widthMm: 2700, depthMm: 950 }, 4000)).toBe(false);
    expect(sizeCompatible(sofa, { widthMm: 2400, depthMm: 1100 }, 4000)).toBe(false);
    // An armchair is not a replacement for a sofa.
    expect(sizeCompatible(sofa, { widthMm: 1440, depthMm: 900 }, 4000)).toBe(true);
    expect(sizeCompatible(sofa, { widthMm: 900, depthMm: 900 }, 4000)).toBe(false);
    // It must fit the room's longest wall.
    expect(sizeCompatible({ widthMm: null, depthMm: null }, { widthMm: 3200, depthMm: 900 }, 3000)).toBe(false);
    // A size that is not listed is not held against it.
    expect(sizeCompatible(sofa, { widthMm: null, depthMm: null }, 4000)).toBe(true);
    expect(sizeCompatible({ widthMm: null, depthMm: null }, { widthMm: 2000, depthMm: 900 }, null)).toBe(true);
  });

  it("scores how alike two looks are from 0 to 100", () => {
    expect(lookMatch([1, 0, 0], [1, 0, 0])).toBe(100);
    expect(lookMatch([1, 0, 0], [0, 1, 0])).toBe(0);
    expect(lookMatch([1, 1, 0], [1, 0, 0])).toBe(71);
    expect(lookMatch([1, 0], [-1, 0])).toBe(0);
    expect(lookMatch(null, [1, 0])).toBe(0);
    expect(lookMatch([1, 0], [1, 0, 0])).toBe(0);
    expect(lookMatch([0, 0], [1, 0])).toBe(0);
  });

  it("writes a reason from what the two products share, without any figure", () => {
    const current = { name: "Linen Sofa Large", productType: "sofa", colour: "Oatmeal", materials: "Linen, Oak", styleTags: ["relaxed", "natural"], lookDescription: null };
    const proposed = { name: "Linen Sofa Compact", productType: "sofa", colour: "oatmeal", materials: "linen and pine", styleTags: ["natural", "coastal"], lookDescription: null };
    const reason = standardSwapReason(current, proposed);
    expect(reason).toBe("Keeps the same natural feel, linen like the current piece and the same oatmeal colour, for less.");
    expect(standardSwapReason({ ...current, colour: null, materials: null, styleTags: [] }, proposed)).toBe("A close match in style to the current piece, for less.");
    expect(/\d/.test(reason)).toBe(false);
  });

  it("throws away an AI reason that carries a number, a price or a percentage", () => {
    expect(cleanSwapReason("  Same oatmeal linen and a similar low profile.  ")).toBe("Same oatmeal linen and a similar low profile.");
    expect(cleanSwapReason("Similar look — slightly slimmer arms.")).toBe("Similar look, slightly slimmer arms.");
    expect(cleanSwapReason("Saves $800 and looks the same.")).toBeNull();
    expect(cleanSwapReason("A 3 seater in the same linen.")).toBeNull();
    expect(cleanSwapReason("About ten percent cheaper, 10% in fact.")).toBeNull();
    expect(cleanSwapReason("")).toBeNull();
    expect(cleanSwapReason("x".repeat(200))).toBeNull();
  });

  it("validates the rebalance form", () => {
    const base = { targetSaving: "1500", roomIds: [], minMargin: "", includeApproved: false, keepRoomBudgets: true, keep: [], skipSlotIds: [] };
    expect(rebalanceSchema.safeParse(base).success).toBe(true);
    expect(rebalanceSchema.safeParse({ ...base, minMargin: "27.5" }).success).toBe(true);
    expect(rebalanceSchema.safeParse({ ...base, targetSaving: "" }).error?.issues[0].message).toBe("Enter how much to save, like 1500");
    expect(rebalanceSchema.safeParse({ ...base, targetSaving: "lots" }).success).toBe(false);
    expect(rebalanceSchema.safeParse({ ...base, minMargin: "95" }).error?.issues[0].message).toBe("Enter a percentage between 0 and 90, like 25");
    expect(rebalanceSchema.safeParse({ ...base, roomIds: ["not-an-id"] }).success).toBe(false);
  });
});

// ----- AI_MOCK=1 gives deterministic output -----

describe("with AI mocked", () => {
  beforeEach(() => {
    vi.stubEnv("AI_MOCK", "1");
    vi.stubEnv("NODE_ENV", "test");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("transcribes to a fixed transcript and drafts from it", async () => {
    expect(await transcribeMeetingAudio(Buffer.from("audio"))).toBe(MOCK_TRANSCRIPT);
    const input = { projectName: "Hillside Renovation", kind: "Client Call", heldOn: "2026-12-14", weekday: "Monday", brief: null, scope: null, constraints: null, rooms: [{ name: "Living Room", notes: null }], team: ["Dana Designer"], defaultOwner: "Dana Designer", notes: "Living Room: A larger rug", transcript: MOCK_TRANSCRIPT };
    const draft = await summariseMeeting(input);
    expect(draft).toEqual(await summariseMeeting(input));
    expect(draft.decisions).toEqual(["Keep the timber dining table."]);
    expect(draft.tasks[0]).toMatchObject({ title: "Send fabric samples to the client.", owner: "Dana Designer", dueDate: "2026-12-21" });
    expect(draft.briefChanges.map((c) => c.target)).toEqual(["room", "brief"]);
  });

  it("writes the weekly summary and swap reasons with the standard wording", async () => {
    const facts = factsFor({ unanswered: { count: 1, oldestAt: new Date("2026-12-16T09:00:00+10:00") } });
    expect(await writeWeeklySummary(facts)).toEqual(standardContent(facts));
    const a = { name: "Wool Rug", productType: "rug", colour: "Cream", materials: "Wool", styleTags: ["natural"], lookDescription: null };
    const b = { name: "Jute Rug", productType: "rug", colour: "Cream", materials: "Jute", styleTags: ["natural"], lookDescription: null };
    expect(await writeSwapReasons([{ item: "Floor Rug", current: a, proposed: b }])).toEqual(["Keeps the same natural feel and the same cream colour, for less."]);
    expect(await writeSwapReasons([])).toEqual([]);
  });
});

// ----- Activity entries -----

describe("activity entries for the assistants", () => {
  const ctx = { projectId: "p1", rooms: [{ id: "r1", name: "Living Room" }], labels: {}, canSeeCosts: true };
  const entry = (action: string, meta: Record<string, unknown>) => describeActivity({ id: "a1", action, targetType: "project", targetId: "p1", meta, createdAt: now, actor: "Dana Designer" }, ctx);

  it("says which part of the brief a meeting changed, and links to the meeting", () => {
    expect(entry("meeting.brief_change_accepted", { meetingId: "m1", target: "room", room: "Living Room" })).toMatchObject({ text: "Dana updated the notes for the Living Room from a meeting", href: "/projects/p1/meetings/m1", linkLabel: "View Meeting" });
    expect(entry("meeting.brief_change_accepted", { meetingId: "m1", target: "scope" }).text).toBe("Dana updated the scope of work from a meeting");
    expect(entry("meeting.brief_change_accepted", { meetingId: "m1", target: "brief" }).text).toBe("Dana updated the design brief from a meeting");
  });

  it("describes meetings, tasks and a rebalance in plain words, with no money", () => {
    expect(entry("meeting.created", { meetingId: "m1", source: "notes" }).text).toBe("Dana wrote up a meeting");
    expect(entry("meeting.created", { meetingId: "m1", source: "recording" }).text).toBe("Dana recorded a meeting");
    expect(entry("meeting.task_accepted", { title: "Order fabric samples" })).toMatchObject({ text: "Dana added a task from a meeting: Order fabric samples", href: "/projects/p1/tasks" });
    expect(entry("meeting.audio_deleted", {}).text).toBe("Dana deleted a meeting recording");
    expect(entry("task.done", { title: "Book the painter" }).text).toBe("Dana finished a task: Book the painter");
    expect(entry("schedule.rebalanced", { swaps: 2 })).toMatchObject({ text: "Dana rebalanced the budget, swapping 2 products", href: "/projects/p1/schedule" });
    expect(entry("schedule.rebalanced", { swaps: 1 }).text).toBe("Dana rebalanced the budget, swapping 1 product");
  });

  it("says whose style profile was saved: a room, the whole project, or a room since removed", () => {
    expect(entry("inspiration.profile_saved", { roomId: "r1" }).text).toBe("Dana saved the style profile for the Living Room");
    expect(entry("inspiration.profile_saved", { roomId: null }).text).toBe("Dana saved the style profile for the whole project");
    expect(entry("inspiration.profile_saved", { roomId: "gone" }).text).toBe("Dana saved the style profile for a room");
    expect(entry("inspiration.key_image_added", { itemId: "i1", roomId: null }).text).toBe("Dana added an image to the style profile for the whole project");
    expect(entry("inspiration.key_image_removed", { itemId: "i1", roomId: "r1" }).text).toBe("Dana took an image off the style profile for the Living Room");
  });
});
