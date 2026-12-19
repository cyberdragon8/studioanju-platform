import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import { buildEntries } from "@/lib/deliveries/calendar";
import { filterItems, type InboxItem } from "@/lib/inbox/group";
import { attentionCounts, attentionOrder, type AttentionItem } from "@/lib/tasks/attention-items";
import { applyBoardMoves, boardColumns, groupMyTasks, groupTasks, moveOnBoard, myBucket, sortTasks, workload } from "@/lib/tasks/group";
import { addDays, diffDays, effectiveStatus, findMentions, initialsOf, isOverdue, linkHref, parseTags, type PhaseView, type TaskView } from "@/lib/tasks/model";
import { canDeleteComment, canListTasksOf, canManageTemplates, canSeeStudioTasks, canUseTasks } from "@/lib/tasks/permissions";
import { movedBy, phaseMovedBy, phaseSpan, shiftDependents, shiftPhaseTasks, wouldLoop, type Dated } from "@/lib/tasks/schedule";
import { phaseKey, resolveTemplate, standardResidentialTemplate, templateSummary, toTemplate } from "@/lib/tasks/templates";
import { barBox, draggedDates, daysFromPixels, timelineRange, timelineTicks } from "@/lib/tasks/timeline";
import { stages } from "@/lib/validation/projects";
import { bulkSchema, checkTaskFile, phaseSchema, quickTaskSchema, taskFormSchema, taskPatchSchema, templateContentSchema, templateSchema, emptyTask, type TemplateContent } from "@/lib/validation/tasks";

const task = (over: Partial<TaskView> & { id: string }): TaskView => ({
  projectId: "p1",
  projectName: "Hillside House",
  title: `Task ${over.id}`,
  notes: null,
  status: "todo",
  priority: "normal",
  assigneeId: null,
  owner: null,
  startDate: null,
  dueDate: null,
  phaseId: null,
  phaseName: null,
  tags: [],
  dependsOnId: null,
  sortOrder: 0,
  subtasksDone: 0,
  subtasksTotal: 0,
  links: [],
  fromMeeting: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});
const dated = (id: string, startDate: string | null, dueDate: string | null, dependsOnId: string | null = null, extra: Partial<Dated> = {}): Dated => ({ id, startDate, dueDate, dependsOnId, ...extra });

describe("dates", () => {
  it("adds and counts whole days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(diffDays("2026-12-30", "2027-01-02")).toBe(3);
    expect(diffDays("2027-01-02", "2026-12-30")).toBe(-3);
  });
});

describe("relative dates from a template", () => {
  const content: TemplateContent = {
    phases: [
      {
        name: "Brief",
        stage: "brief",
        startOffsetDays: 0,
        lengthDays: 14,
        tasks: [
          { title: "Hold the briefing meeting", notes: "", anchor: "phase", offsetDays: 3, durationDays: 0, priority: "high", assignee: { kind: "designer" }, subtasks: ["Agree the budget"], tags: [] },
          { title: "Send the welcome pack", notes: "Within a week", anchor: "project", offsetDays: 7, durationDays: 2, priority: "normal", assignee: { kind: "person", userId: "u-admin" }, subtasks: [], tags: ["client"] },
        ],
      },
      {
        name: "Concept",
        stage: "concept",
        startOffsetDays: 14,
        lengthDays: 21,
        tasks: [
          { title: "Build the moodboard", notes: "", anchor: "phase", offsetDays: 7, durationDays: 5, priority: "normal", assignee: { kind: "person", userId: "u-gone" }, subtasks: [], tags: [] },
          { title: "Think about art", notes: "", anchor: "phase", offsetDays: null, durationDays: 0, priority: "low", assignee: { kind: "none" }, subtasks: [], tags: [] },
        ],
      },
      { name: "Styling Day", stage: null, startOffsetDays: null, lengthDays: null, tasks: [{ title: "Book the stylist", notes: "", anchor: "phase", offsetDays: 2, durationDays: 0, priority: "normal", assignee: { kind: "designer" }, subtasks: [], tags: [] }] },
    ],
  };
  const input = { start: "2027-02-01", designerId: "u-designer", teamIds: ["u-designer", "u-admin"] };

  it("counts a phase from the project start and gives it an end", () => {
    const [brief, concept] = resolveTemplate(content, input);
    expect([brief.plannedStart, brief.plannedEnd]).toEqual(["2027-02-01", "2027-02-15"]);
    expect([concept.plannedStart, concept.plannedEnd]).toEqual(["2027-02-15", "2027-03-08"]);
  });

  it("counts a task's due date from its phase or from the project", () => {
    const [brief, concept] = resolveTemplate(content, input);
    expect(brief.tasks[0].dueDate).toBe("2027-02-04");
    expect(brief.tasks[1].dueDate).toBe("2027-02-08");
    // Seven days into a phase that starts fourteen days in.
    expect(concept.tasks[0].dueDate).toBe("2027-02-22");
  });

  it("starts a task its duration before it is due, and leaves a single day task without a start", () => {
    const [brief, concept] = resolveTemplate(content, input);
    expect(brief.tasks[0].startDate).toBeNull();
    expect(brief.tasks[1].startDate).toBe("2027-02-06");
    expect(concept.tasks[0].startDate).toBe("2027-02-17");
  });

  it("gives no dates to a task with no offset", () => {
    const concept = resolveTemplate(content, input)[1];
    expect([concept.tasks[1].startDate, concept.tasks[1].dueDate]).toEqual([null, null]);
  });

  it("uses a phase start the project already has in place of the template's", () => {
    const concept = resolveTemplate(content, { ...input, phaseStarts: new Map([["stage:concept", "2027-04-01"]]) })[1];
    expect(concept.plannedStart).toBe("2027-04-01");
    expect(concept.plannedEnd).toBe("2027-04-22");
    expect(concept.tasks[0].dueDate).toBe("2027-04-08");
  });

  it("counts from the project start for a task in a phase with no dates", () => {
    const styling = resolveTemplate(content, input)[2];
    expect(styling.plannedStart).toBeNull();
    expect(styling.tasks[0].dueDate).toBe("2027-02-03");
  });

  it("turns the project designer into a person, keeps a named person on the team and drops one who has left", () => {
    const [brief, concept] = resolveTemplate(content, input);
    expect(brief.tasks[0].assigneeId).toBe("u-designer");
    expect(brief.tasks[1].assigneeId).toBe("u-admin");
    expect(concept.tasks[0].assigneeId).toBeNull();
    expect(concept.tasks[1].assigneeId).toBeNull();
    expect(resolveTemplate(content, { ...input, designerId: null })[0].tasks[0].assigneeId).toBeNull();
  });

  it("crosses a month and a year end correctly", () => {
    const [brief] = resolveTemplate(content, { ...input, start: "2026-12-28" });
    expect(brief.tasks[0].dueDate).toBe("2026-12-31");
    expect(brief.tasks[1].dueDate).toBe("2027-01-04");
  });

  it("matches phases by stage, or by name for a studio's own phase", () => {
    expect(phaseKey({ stage: "brief", name: "Anything" })).toBe("stage:brief");
    expect(phaseKey({ stage: null, name: "  Styling Day " })).toBe("name:styling day");
  });
});

describe("the standard residential template", () => {
  it("fits the template rules and has steps for every stage", () => {
    expect(templateContentSchema.safeParse(standardResidentialTemplate).success).toBe(true);
    expect(standardResidentialTemplate.phases.map((p) => p.stage)).toEqual(stages.map((s) => s.value));
    for (const phase of standardResidentialTemplate.phases) expect(phase.tasks.length, phase.name).toBeGreaterThanOrEqual(3);
  });

  it("keeps every task inside its phase and in date order of the phases", () => {
    const phases = resolveTemplate(standardResidentialTemplate, { start: "2027-01-04", designerId: "u1", teamIds: ["u1"] });
    for (const phase of phases) {
      for (const t of phase.tasks) {
        expect(t.dueDate! >= phase.plannedStart!, `${t.title} is due before ${phase.name} starts`).toBe(true);
        expect(t.dueDate! <= phase.plannedEnd!, `${t.title} is due after ${phase.name} ends`).toBe(true);
        expect(t.assigneeId).toBe("u1");
      }
    }
    for (let i = 1; i < phases.length; i++) expect(phases[i].plannedStart! >= phases[i - 1].plannedStart!).toBe(true);
  });

  it("has no dashes in its wording and sums up in a line", () => {
    expect(/[–—]/.test(JSON.stringify(standardResidentialTemplate))).toBe(false);
    expect(templateSummary(standardResidentialTemplate)).toMatch(/^7 phases, \d+ tasks$/);
    expect(templateSummary({ phases: [{ name: "One", stage: null, startOffsetDays: null, lengthDays: null, tasks: [] }] })).toBe("1 phase, 0 tasks");
  });
});

describe("saving a project as a template", () => {
  const phases = [
    { id: "ph1", name: "Brief", stage: "brief", plannedStart: "2027-02-01", plannedEnd: "2027-02-15" },
    { id: "ph2", name: "Defects", stage: null, plannedStart: null, plannedEnd: null },
    { id: "ph3", name: "Concept", stage: "concept", plannedStart: null, plannedEnd: null },
  ];
  const tasks = [
    { title: "Site measure", notes: null, startDate: "2027-02-03", dueDate: "2027-02-05", priority: "normal" as const, assigneeId: "u-designer", phaseId: "ph1", subtasks: ["Measure"], tags: ["site"] },
    { title: "Fix the scuffed wall", notes: "Hallway", startDate: null, dueDate: "2027-06-01", priority: "high" as const, assigneeId: "u-admin", phaseId: "ph2", subtasks: [], tags: [] },
    { title: "Loose end", notes: null, startDate: null, dueDate: null, priority: "low" as const, assigneeId: null, phaseId: null, subtasks: [], tags: [] },
  ];
  const content = toTemplate(phases, tasks, { startDate: "2027-02-01", designerId: "u-designer" });

  it("turns dates into days and the designer into the project designer", () => {
    const [brief, defects] = content.phases;
    expect(brief).toMatchObject({ name: "Brief", stage: "brief", startOffsetDays: 0, lengthDays: 14 });
    expect(brief.tasks[0]).toMatchObject({ anchor: "phase", offsetDays: 4, durationDays: 2, assignee: { kind: "designer" }, subtasks: ["Measure"], tags: ["site"] });
    expect(defects).toMatchObject({ name: "Defects", stage: null, startOffsetDays: null });
    expect(defects.tasks[0]).toMatchObject({ anchor: "project", offsetDays: 120, assignee: { kind: "person", userId: "u-admin" }, notes: "Hallway" });
  });

  it("leaves out an empty undated phase and keeps tasks in no phase", () => {
    expect(content.phases.map((p) => p.name)).toEqual(["Brief", "Defects", "Other Tasks"]);
    expect(content.phases[2].tasks[0]).toMatchObject({ title: "Loose end", offsetDays: null, assignee: { kind: "none" } });
    expect(templateContentSchema.safeParse(content).success).toBe(true);
  });

  it("gives the same dates back when applied to a project starting the same day", () => {
    const [brief] = resolveTemplate(content, { start: "2027-02-01", designerId: "u-other", teamIds: ["u-other", "u-admin"] });
    expect(brief.tasks[0]).toMatchObject({ startDate: "2027-02-03", dueDate: "2027-02-05", assigneeId: "u-other" });
    // A project starting four weeks later gets everything four weeks later.
    const later = resolveTemplate(content, { start: "2027-03-01", designerId: "u-other", teamIds: ["u-other"] });
    expect(later[0].tasks[0].dueDate).toBe("2027-03-05");
    expect(later[1].tasks[0].dueDate).toBe("2027-06-29");
  });
});

describe("tasks that come after another", () => {
  const tasks = [dated("a", "2027-02-01", "2027-02-05"), dated("b", "2027-02-08", "2027-02-10", "a"), dated("c", null, "2027-02-15", "b"), dated("d", "2027-02-01", "2027-02-02"), dated("e", null, null, "a")];

  it("moves everything after a task by the same number of days, down the chain", () => {
    const moved = shiftDependents(tasks, "a", 3);
    expect(Object.fromEntries(moved)).toEqual({ b: { startDate: "2027-02-11", dueDate: "2027-02-13" }, c: { startDate: null, dueDate: "2027-02-18" } });
  });

  it("moves earlier as well as later", () => {
    expect(shiftDependents(tasks, "a", -7).get("b")).toEqual({ startDate: "2027-02-01", dueDate: "2027-02-03" });
  });

  it("leaves the moved task, unrelated tasks and undated tasks alone", () => {
    const moved = shiftDependents(tasks, "a", 3);
    expect(moved.has("a")).toBe(false);
    expect(moved.has("d")).toBe(false);
    expect(moved.has("e")).toBe(false);
  });

  it("moves nothing when the task did not move", () => {
    expect(shiftDependents(tasks, "a", 0).size).toBe(0);
    expect(shiftDependents(tasks, "c", 5).size).toBe(0);
  });

  it("keeps a finished task's dates but still moves what comes after it", () => {
    const withDone = [dated("a", null, "2027-02-05"), dated("b", null, "2027-02-10", "a", { done: true }), dated("c", null, "2027-02-15", "b")];
    const moved = shiftDependents(withDone, "a", 2);
    expect(moved.has("b")).toBe(false);
    expect(moved.get("c")).toEqual({ startDate: null, dueDate: "2027-02-17" });
  });

  it("does not run for ever when old data loops", () => {
    const loop = [dated("a", null, "2027-02-05", "c"), dated("b", null, "2027-02-10", "a"), dated("c", null, "2027-02-15", "b")];
    expect([...shiftDependents(loop, "a", 1).keys()].sort()).toEqual(["b", "c"]);
  });

  it("measures a move on the due date, or the start when there is no due date", () => {
    expect(movedBy({ startDate: "2027-02-01", dueDate: "2027-02-05" }, { startDate: "2027-02-01", dueDate: "2027-02-09" })).toBe(4);
    expect(movedBy({ startDate: "2027-02-01", dueDate: null }, { startDate: "2027-02-04", dueDate: null })).toBe(3);
    // Pulling only the start does not move the tasks that follow.
    expect(movedBy({ startDate: "2027-02-01", dueDate: "2027-02-05" }, { startDate: "2027-01-28", dueDate: "2027-02-05" })).toBe(0);
    expect(movedBy({ startDate: null, dueDate: null }, { startDate: null, dueDate: "2027-02-05" })).toBe(0);
  });

  it("refuses a task that would wait on itself, directly or through others", () => {
    expect(wouldLoop(tasks, "a", "a")).toBe(true);
    expect(wouldLoop(tasks, "a", "b")).toBe(true);
    expect(wouldLoop(tasks, "a", "c")).toBe(true);
    expect(wouldLoop(tasks, "d", "c")).toBe(false);
    expect(wouldLoop(tasks, "c", "d")).toBe(false);
  });
});

describe("moving a phase", () => {
  const tasks = [dated("a", "2027-02-01", "2027-02-05", null, { phaseId: "ph1" }), dated("b", null, "2027-02-10", "a", { phaseId: "ph1" }), dated("c", null, "2027-02-12", null, { phaseId: "ph1", done: true }), dated("d", null, null, null, { phaseId: "ph1" }), dated("e", null, "2027-02-20", null, { phaseId: "ph2" })];

  it("moves the open, dated tasks in the phase once each", () => {
    expect(Object.fromEntries(shiftPhaseTasks(tasks, "ph1", 7))).toEqual({ a: { startDate: "2027-02-08", dueDate: "2027-02-12" }, b: { startDate: null, dueDate: "2027-02-17" } });
  });

  it("leaves finished tasks, undated tasks and other phases alone", () => {
    const moved = shiftPhaseTasks(tasks, "ph1", -3);
    expect(["c", "d", "e"].some((id) => moved.has(id))).toBe(false);
    expect(shiftPhaseTasks(tasks, "ph1", 0).size).toBe(0);
  });

  it("measures how far the phase moved by its start, or its end when it had no start", () => {
    expect(phaseMovedBy({ plannedStart: "2027-02-01", plannedEnd: "2027-02-14" }, { plannedStart: "2027-02-08", plannedEnd: "2027-02-28" })).toBe(7);
    expect(phaseMovedBy({ plannedStart: null, plannedEnd: "2027-02-14" }, { plannedStart: null, plannedEnd: "2027-02-10" })).toBe(-4);
    expect(phaseMovedBy({ plannedStart: null, plannedEnd: null }, { plannedStart: "2027-02-08", plannedEnd: "2027-02-28" })).toBe(0);
    expect(phaseMovedBy({ plannedStart: "2027-02-01", plannedEnd: "2027-02-14" }, { plannedStart: "2027-02-01", plannedEnd: "2027-02-20" })).toBe(0);
  });

  it("draws a phase from its planned dates, or from its tasks when it has none", () => {
    expect(phaseSpan({ plannedStart: "2027-02-01", plannedEnd: "2027-02-14" }, [])).toEqual({ start: "2027-02-01", end: "2027-02-14" });
    expect(phaseSpan({ plannedStart: null, plannedEnd: null }, [{ startDate: "2027-03-02", dueDate: "2027-03-09" }, { startDate: null, dueDate: "2027-03-20" }])).toEqual({ start: "2027-03-02", end: "2027-03-20" });
    expect(phaseSpan({ plannedStart: null, plannedEnd: null }, [{ startDate: null, dueDate: null }])).toBeNull();
  });
});

describe("My Tasks in Brisbane time", () => {
  // 3 pm Sunday 20 December in UTC is 1 am Monday 21 December in Brisbane.
  const now = new Date("2026-12-20T15:00:00Z");
  const mine = [
    task({ id: "late", dueDate: "2026-12-20" }),
    task({ id: "today", dueDate: "2026-12-21" }),
    task({ id: "sunday", dueDate: "2026-12-27" }),
    task({ id: "next-monday", dueDate: "2026-12-28" }),
    task({ id: "undated" }),
    task({ id: "finished", dueDate: "2026-12-01", status: "done" }),
    task({ id: "tuesday-high", dueDate: "2026-12-22", priority: "high", title: "B" }),
    task({ id: "tuesday", dueDate: "2026-12-22", title: "A" }),
  ];

  it("uses the Brisbane date for today, not the UTC one", () => {
    const groups = groupMyTasks(mine, now);
    expect(groups.find((g) => g.bucket === "today")!.tasks.map((t) => t.id)).toEqual(["today"]);
    expect(groups.find((g) => g.bucket === "overdue")!.tasks.map((t) => t.id)).toEqual(["late"]);
  });

  it("runs the week from Monday to Sunday", () => {
    const groups = groupMyTasks(mine, now);
    expect(groups.find((g) => g.bucket === "week")!.tasks.map((t) => t.id)).toEqual(["tuesday-high", "tuesday", "sunday"]);
    expect(groups.find((g) => g.bucket === "later")!.tasks.map((t) => t.id)).toEqual(["next-monday"]);
  });

  it("lists the groups in order, with labels, and leaves finished tasks out", () => {
    const groups = groupMyTasks(mine, now);
    expect(groups.map((g) => g.label)).toEqual(["Overdue", "Today", "This Week", "Later", "No Date"]);
    expect(groups.flatMap((g) => g.tasks).some((t) => t.id === "finished")).toBe(false);
  });

  it("leaves out groups with nothing in them", () => {
    expect(groupMyTasks([task({ id: "x" })], now).map((g) => g.bucket)).toEqual(["none"]);
    expect(groupMyTasks([], now)).toEqual([]);
  });

  it("has nothing left in This Week on a Sunday", () => {
    // 9 am Sunday 27 December in Brisbane.
    const sunday = new Date("2026-12-26T23:00:00Z");
    const groups = groupMyTasks([task({ id: "a", dueDate: "2026-12-27" }), task({ id: "b", dueDate: "2026-12-28" }), task({ id: "c", dueDate: "2026-12-26" })], sunday);
    expect(groups.map((g) => [g.bucket, g.tasks.map((t) => t.id)])).toEqual([["overdue", ["c"]], ["today", ["a"]], ["later", ["b"]]]);
  });

  it("sorts one date into the right group", () => {
    expect(myBucket(null, "2026-12-21", "2026-12-27")).toBe("none");
    expect(myBucket("2026-12-20", "2026-12-21", "2026-12-27")).toBe("overdue");
    expect(myBucket("2026-12-21", "2026-12-21", "2026-12-27")).toBe("today");
    expect(myBucket("2026-12-27", "2026-12-21", "2026-12-27")).toBe("week");
    expect(myBucket("2026-12-28", "2026-12-21", "2026-12-27")).toBe("later");
  });
});

describe("overdue", () => {
  it("is past due and not done", () => {
    expect(isOverdue({ dueDate: "2026-12-20", status: "todo" }, "2026-12-21")).toBe(true);
    expect(isOverdue({ dueDate: "2026-12-20", status: "waiting" }, "2026-12-21")).toBe(true);
  });

  it("is never a task due today, a finished task or one with no date", () => {
    expect(isOverdue({ dueDate: "2026-12-21", status: "todo" }, "2026-12-21")).toBe(false);
    expect(isOverdue({ dueDate: "2026-12-20", status: "done" }, "2026-12-21")).toBe(false);
    expect(isOverdue({ dueDate: null, status: "todo" }, "2026-12-21")).toBe(false);
  });

  it("reads tasks saved before statuses existed", () => {
    expect(effectiveStatus({ status: "todo", done: true })).toBe("done");
    expect(effectiveStatus({ status: "todo", done: false })).toBe("todo");
    expect(effectiveStatus({ status: "waiting", done: false })).toBe("waiting");
    // The two never disagree: done wins, and a status of done without the flag reads as to do.
    expect(effectiveStatus({ status: "in_progress", done: true })).toBe("done");
    expect(effectiveStatus({ status: "done", done: false })).toBe("todo");
    expect(effectiveStatus({ status: "nonsense", done: false })).toBe("todo");
  });
});

describe("the board", () => {
  const cards = [
    task({ id: "a", status: "todo", sortOrder: 2 }),
    task({ id: "b", status: "todo", sortOrder: 1 }),
    task({ id: "c", status: "todo", sortOrder: 0, dueDate: "2027-01-10" }),
    task({ id: "d", status: "todo", sortOrder: 0, dueDate: "2027-01-05" }),
    task({ id: "e", status: "todo", sortOrder: 0 }),
    task({ id: "f", status: "in_progress", sortOrder: 1 }),
    task({ id: "g", status: "done", sortOrder: 1 }),
  ];
  const ids = (list: TaskView[], status: string) => boardColumns(list).find((c) => c.status === status)!.tasks.map((t) => t.id);

  it("has a column for every status in order", () => {
    expect(boardColumns(cards).map((c) => c.label)).toEqual(["To Do", "In Progress", "Waiting", "Done"]);
    expect(ids(cards, "waiting")).toEqual([]);
  });

  it("orders a column by its saved place, with cards never placed falling in by due date", () => {
    expect(ids(cards, "todo")).toEqual(["d", "c", "e", "b", "a"]);
  });

  it("moves a card to another column at a given place", () => {
    const moves = moveOnBoard(cards, "a", "in_progress", 0);
    expect(moves).toEqual([{ id: "a", status: "in_progress", sortOrder: 1 }, { id: "f", status: "in_progress", sortOrder: 2 }]);
    const after = applyBoardMoves(cards, moves);
    expect(ids(after, "in_progress")).toEqual(["a", "f"]);
    expect(ids(after, "todo")).toEqual(["d", "c", "e", "b"]);
  });

  it("moves a card within its column and numbers the column so the order lasts", () => {
    const after = applyBoardMoves(cards, moveOnBoard(cards, "a", "todo", 1));
    expect(ids(after, "todo")).toEqual(["d", "a", "c", "e", "b"]);
    expect(boardColumns(after).find((c) => c.status === "todo")!.tasks.map((t) => t.sortOrder)).toEqual([1, 2, 3, 4, 5]);
  });

  it("puts a card last when the place is past the end, and first in an empty column", () => {
    expect(ids(applyBoardMoves(cards, moveOnBoard(cards, "d", "todo", 99)), "todo")).toEqual(["c", "e", "b", "a", "d"]);
    expect(moveOnBoard(cards, "a", "waiting", 5)).toEqual([{ id: "a", status: "waiting", sortOrder: 1 }]);
  });

  it("changes nothing for a card that is not there, and nothing more than needed for one already in place", () => {
    expect(moveOnBoard(cards, "zzz", "done", 0)).toEqual([]);
    const placed = [task({ id: "x", status: "todo", sortOrder: 1 }), task({ id: "y", status: "todo", sortOrder: 2 })];
    expect(moveOnBoard(placed, "y", "todo", 1)).toEqual([{ id: "y", status: "todo", sortOrder: 2 }]);
  });
});

describe("the list", () => {
  const phases: PhaseView[] = [
    { id: "ph2", name: "Concept", stage: "concept", plannedStart: null, plannedEnd: null, sortOrder: 10, current: true },
    { id: "ph1", name: "Brief", stage: "brief", plannedStart: null, plannedEnd: null, sortOrder: 0, current: false },
  ];
  const list = [task({ id: "a", phaseId: "ph1", dueDate: "2027-01-10", owner: "Dana Designer", priority: "low", title: "Bravo" }), task({ id: "b", phaseId: "ph2", status: "waiting", priority: "high", title: "Alpha" }), task({ id: "c", phaseId: "gone", dueDate: "2027-01-05", owner: "Edie Admin", title: "Charlie" })];

  it("groups by phase in the project's order, with tasks in no phase last", () => {
    const groups = groupTasks(list, phases, "phase");
    expect(groups.map((g) => [g.label, g.tasks.map((t) => t.id)])).toEqual([["Brief", ["a"]], ["Concept", ["b"]], ["No Phase", ["c"]]]);
    expect(groups.map((g) => g.current)).toEqual([false, true, false]);
  });

  it("gives every phase and every status a group even when empty", () => {
    expect(groupTasks([], phases, "phase").map((g) => g.label)).toEqual(["Brief", "Concept"]);
    expect(groupTasks(list, phases, "status").map((g) => [g.label, g.tasks.length])).toEqual([["To Do", 2], ["In Progress", 0], ["Waiting", 1], ["Done", 0]]);
    expect(groupTasks([], [], "phase").map((g) => g.label)).toEqual(["No Phase"]);
  });

  it("sorts by any column, with empty due dates and assignees always last", () => {
    expect(sortTasks(list, "due").map((t) => t.id)).toEqual(["c", "a", "b"]);
    expect(sortTasks(list, "due", "desc").map((t) => t.id)).toEqual(["a", "c", "b"]);
    expect(sortTasks(list, "assignee").map((t) => t.id)).toEqual(["a", "c", "b"]);
    expect(sortTasks(list, "priority").map((t) => t.id)).toEqual(["b", "c", "a"]);
    expect(sortTasks(list, "title", "desc").map((t) => t.id)).toEqual(["c", "a", "b"]);
    expect(sortTasks(list, "status").map((t) => t.id)).toEqual(["a", "c", "b"]);
  });
});

describe("workload", () => {
  it("counts open, overdue and due this week for each person", () => {
    // Wednesday 23 December 2026 in Brisbane. The week ends Sunday 27.
    const now = new Date("2026-12-23T02:00:00Z");
    const people = [{ id: "u1", name: "Dana Designer" }, { id: "u2", name: "Edie Admin" }];
    const all = [
      task({ id: "a", assigneeId: "u1", dueDate: "2026-12-22" }),
      task({ id: "b", assigneeId: "u1", dueDate: "2026-12-23" }),
      task({ id: "c", assigneeId: "u1", dueDate: "2026-12-27" }),
      task({ id: "d", assigneeId: "u1", dueDate: "2026-12-28" }),
      task({ id: "e", assigneeId: "u1" }),
      task({ id: "f", assigneeId: "u1", dueDate: "2026-12-01", status: "done" }),
      task({ id: "g", assigneeId: null, dueDate: "2026-12-01" }),
    ];
    expect(workload(all, people, now)).toEqual([
      { userId: "u1", name: "Dana Designer", open: 5, overdue: 1, dueThisWeek: 2 },
      { userId: "u2", name: "Edie Admin", open: 0, overdue: 0, dueThisWeek: 0 },
    ]);
  });
});

describe("who can do what with tasks", () => {
  const admin = { role: "studio_admin" as const };
  const designer = { role: "designer" as const };
  const client = { role: "client" as const };

  it("keeps clients away from tasks altogether", () => {
    expect(canUseTasks(client)).toBe(false);
    expect(canSeeStudioTasks(client)).toBe(false);
    expect(canManageTemplates(client)).toBe(false);
    expect(canDeleteComment(client, "u-client", "u-client")).toBe(false);
    expect(canListTasksOf(client, "u-client", "u-client")).toBe(false);
    expect(canUseTasks(null)).toBe(false);
    expect(canUseTasks({ role: null })).toBe(false);
  });

  it("lets admins and designers work with tasks", () => {
    expect(canUseTasks(admin)).toBe(true);
    expect(canUseTasks(designer)).toBe(true);
    // The same permission that opens every project page.
    expect(canUseTasks(designer)).toBe(can(designer, "projects.manage"));
  });

  it("keeps Studio Tasks and template changes to studio admins", () => {
    expect(canSeeStudioTasks(admin)).toBe(true);
    expect(canSeeStudioTasks(designer)).toBe(false);
    expect(canManageTemplates(admin)).toBe(true);
    expect(canManageTemplates(designer)).toBe(false);
    expect(canSeeStudioTasks({ platformRole: "super_admin" })).toBe(true);
  });

  it("lets a person list their own tasks, and an admin anyone's", () => {
    expect(canListTasksOf(designer, "u1", "u1")).toBe(true);
    expect(canListTasksOf(designer, "u1", "u2")).toBe(false);
    expect(canListTasksOf(admin, "u1", "u2")).toBe(true);
  });

  it("lets a comment be deleted by its author or an admin only", () => {
    expect(canDeleteComment(designer, "u1", "u1")).toBe(true);
    expect(canDeleteComment(designer, "u1", "u2")).toBe(false);
    expect(canDeleteComment(designer, "u1", null)).toBe(false);
    expect(canDeleteComment(admin, "u1", "u2")).toBe(true);
  });
});

describe("mentions", () => {
  const team = [{ id: "u1", name: "Dana Designer" }, { id: "u2", name: "Edie Admin" }, { id: "u3", name: "Dana Draft" }, { id: "u4", name: "Parker Manager" }];

  it("finds a full name, whatever the capitals", () => {
    expect(findMentions("Can you check this @dana designer?", team)).toEqual(["u1"]);
    expect(findMentions("@Edie Admin and @Parker Manager, see above", team)).toEqual(["u2", "u4"]);
  });

  it("finds a first name only when one person has it", () => {
    expect(findMentions("@Edie can you chase this", team)).toEqual(["u2"]);
    expect(findMentions("@Dana can you chase this", team)).toEqual([]);
  });

  it("needs the @ sign and a whole name", () => {
    expect(findMentions("Edie Admin said so", team)).toEqual([]);
    expect(findMentions("@Edieson is not on the team", team)).toEqual([]);
    expect(findMentions("email edie@example.com", team)).toEqual([]);
    expect(findMentions("", team)).toEqual([]);
  });

  it("names each person once", () => {
    expect(findMentions("@Edie @Edie Admin @edie", team)).toEqual(["u2"]);
  });
});

describe("small helpers", () => {
  it("tidies tags", () => {
    expect(parseTags(" styling, Client ,, styling , urgent  ")).toEqual(["styling", "Client", "urgent"]);
    expect(parseTags("")).toEqual([]);
    expect(parseTags(Array.from({ length: 20 }, (_, i) => `t${i}`).join(","))).toHaveLength(10);
  });

  it("makes initials", () => {
    expect(initialsOf("Dana Designer")).toBe("DD");
    expect(initialsOf("Mary Jane Watson")).toBe("MW");
    expect(initialsOf("Client")).toBe("CL");
    expect(initialsOf(null)).toBe("");
  });

  it("opens each kind of linked record in the right place", () => {
    expect(linkHref("p1", "order_line", "l1", "o1")).toBe("/projects/p1/orders/o1");
    expect(linkHref("p1", "order_line", "l1", null)).toBe("/projects/p1/orders");
    expect(linkHref("p1", "selection_item", "s1")).toBe("/projects/p1/schedule");
    expect(linkHref("p1", "room", "r1")).toBe("/projects/p1/rooms");
    expect(linkHref("p1", "invoice", "i1")).toBe("/projects/p1/money");
    expect(linkHref("p1", "meeting", "m1")).toBe("/projects/p1/meetings/m1");
    expect(linkHref("p1", "mail_thread", "t1")).toBe("/projects/p1/mail?thread=t1");
  });
});

describe("form rules", () => {
  it("needs a title and a start on or before the due date", () => {
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier" }).success).toBe(true);
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "x" }).success).toBe(false);
    const backwards = taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", startDate: "2027-02-10", dueDate: "2027-02-01" });
    expect(backwards.success).toBe(false);
    expect(backwards.error?.issues[0]).toMatchObject({ path: ["startDate"], message: "The start date must be on or before the due date" });
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", startDate: "2027-02-01", dueDate: "2027-02-01" }).success).toBe(true);
  });

  it("refuses dates that do not exist and choices that are not offered", () => {
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", dueDate: "2027-02-30" }).success).toBe(false);
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", priority: "urgent" }).success).toBe(false);
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", status: "blocked" }).success).toBe(false);
    expect(taskFormSchema.safeParse({ ...emptyTask, title: "Chase the supplier", phaseId: "not-an-id" }).success).toBe(false);
  });

  it("checks the quick add line, a small change and a change to several tasks", () => {
    const projectId = "3f2b1c9e-8a47-4d5e-9b1a-2c3d4e5f6a7b";
    expect(quickTaskSchema.safeParse({ title: "Order samples", projectId, dueDate: "", phaseId: "", assigneeId: "" }).success).toBe(true);
    expect(quickTaskSchema.safeParse({ title: "Order samples", projectId: "", dueDate: "", phaseId: "", assigneeId: "" }).error?.issues[0].message).toBe("Choose a project");
    expect(quickTaskSchema.safeParse({ title: "", projectId, dueDate: "", phaseId: "", assigneeId: "" }).error?.issues[0].message).toBe("Say what needs doing");
    expect(taskPatchSchema.safeParse({ status: "waiting" }).success).toBe(true);
    expect(taskPatchSchema.safeParse({ startDate: "2027-02-10", dueDate: "2027-02-01" }).success).toBe(false);
    expect(bulkSchema.safeParse({ taskIds: [], action: "done", assigneeId: "", dueDate: "", phaseId: "" }).error?.issues[0].message).toBe("Tick at least one task");
    expect(bulkSchema.safeParse({ taskIds: [projectId], action: "done", assigneeId: "", dueDate: "", phaseId: "" }).success).toBe(true);
  });

  it("checks phases, templates and files", () => {
    expect(phaseSchema.safeParse({ name: "Defects", plannedStart: "", plannedEnd: "" }).success).toBe(true);
    expect(phaseSchema.safeParse({ name: "Defects", plannedStart: "2027-03-10", plannedEnd: "2027-03-01" }).success).toBe(false);
    expect(templateSchema.safeParse({ name: "Kitchen Renovation", description: "", content: standardResidentialTemplate }).success).toBe(true);
    expect(templateSchema.safeParse({ name: "K", description: "", content: standardResidentialTemplate }).success).toBe(false);
    expect(templateSchema.safeParse({ name: "Kitchen Renovation", description: "", content: { phases: [] } }).success).toBe(false);
    expect(checkTaskFile({ type: "application/pdf", size: 1000 })).toBeNull();
    expect(checkTaskFile({ type: "image/png", size: 1000 })).toBeNull();
    expect(checkTaskFile({ type: "application/zip", size: 1000 })).toMatch(/Attach a PDF/);
    expect(checkTaskFile({ type: "application/pdf", size: 0 })).toBe("That file is empty");
    expect(checkTaskFile({ type: "application/pdf", size: 30 * 1024 * 1024 })).toMatch(/25 MB/);
    expect(checkTaskFile({ type: "image/png", size: 20 * 1024 * 1024 })).toMatch(/15 MB/);
    expect(checkTaskFile({ type: "application/pdf", size: 20 * 1024 * 1024 })).toBeNull();
  });
});

describe("the timeline", () => {
  it("covers from the Monday a week before the first date to two weeks after the last, with today inside", () => {
    const range = timelineRange(["2027-02-10", null, "2027-06-01"], "2027-03-01");
    // 10 February 2027 is a Wednesday. A week before is 3 February, and its Monday is 1 February.
    expect(range.start).toBe("2027-02-01");
    expect(range.end).toBe("2027-06-15");
    expect(range.days).toBe(diffDays(range.start, range.end) + 1);
    const early = timelineRange(["2027-06-01"], "2027-03-01");
    expect(early.start <= "2027-03-01").toBe(true);
  });

  it("is never shorter than twelve weeks", () => {
    expect(timelineRange([], "2027-03-01").days).toBe(84);
  });

  it("labels Mondays when zoomed to weeks and months when zoomed out", () => {
    const range = timelineRange([], "2027-03-01");
    const weeks = timelineTicks(range, "weeks");
    expect(weeks).toHaveLength(12);
    expect(weeks.every((t) => new Date(`${t.date}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    const months = timelineTicks(range, "months").filter((t) => t.major);
    expect(months.map((t) => t.label)).toEqual(["Mar 2027", "Apr 2027", "May 2027"]);
  });

  it("places a bar from its start day to the end of its last day", () => {
    expect(barBox({ start: "2027-02-01" }, "2027-02-03", "2027-02-05", "weeks")).toEqual({ left: 52, width: 78 });
    expect(barBox({ start: "2027-02-01" }, "2027-02-01", "2027-02-01", "months")).toEqual({ left: 0, width: 8 });
    expect(daysFromPixels(60, "weeks")).toBe(2);
    expect(daysFromPixels(-13, "months")).toBe(-2);
  });

  it("moves both dates, or one end, and never turns a bar inside out", () => {
    const dates = { startDate: "2027-02-03", dueDate: "2027-02-05" };
    expect(draggedDates(dates, "move", 4)).toEqual({ startDate: "2027-02-07", dueDate: "2027-02-09" });
    expect(draggedDates(dates, "end", 4)).toEqual({ startDate: "2027-02-03", dueDate: "2027-02-09" });
    expect(draggedDates(dates, "start", -2)).toEqual({ startDate: "2027-02-01", dueDate: "2027-02-05" });
    expect(draggedDates(dates, "start", 10)).toEqual({ startDate: "2027-02-05", dueDate: "2027-02-05" });
    expect(draggedDates(dates, "end", -10)).toEqual({ startDate: "2027-02-03", dueDate: "2027-02-03" });
    expect(draggedDates(dates, "move", 0)).toBe(dates);
    // A task with only a due date moves whichever way it is dragged.
    expect(draggedDates({ startDate: null, dueDate: "2027-02-05" }, "end", 3)).toEqual({ startDate: null, dueDate: "2027-02-08" });
  });
});

describe("tasks on the calendar and in the inbox", () => {
  it("shows a task on the day it is due, late when that day has passed", () => {
    const entries = buildEntries({ events: [], lines: [], tasks: [{ id: "t1", projectId: "p1", title: "Chase the chairs", dueDate: "2027-02-01", owner: "Dana Designer" }, { id: "t2", projectId: "p1", title: "Book the stylist", dueDate: "2027-02-10", owner: null }], projectNames: new Map([["p1", "Hillside House"]]), today: "2027-02-05" });
    expect(entries.map((e) => [e.key, e.type, e.date, e.late, e.taskId])).toEqual([["task:t1", "task", "2027-02-01", true, "t1"], ["task:t2", "task", "2027-02-10", false, "t2"]]);
    expect(entries[0]).toMatchObject({ title: "Chase the chairs", detail: "Due, with Dana Designer", projectName: "Hillside House", eventId: null, startTime: null });
    expect(entries[1].detail).toBe("Due, with nobody assigned");
  });

  it("leaves the calendar as it was when no tasks are passed", () => {
    expect(buildEntries({ events: [], lines: [], projectNames: new Map(), today: "2027-02-05" })).toEqual([]);
  });

  it("finds task items under the Tasks filter in the inbox", () => {
    const items: InboxItem[] = [{ id: "task-overdue:1", kind: "task", title: "Task Overdue: Chase the chairs", detail: "", projectName: "Hillside House", at: "2027-02-01T00:00:00Z", href: "/projects/p1/tasks/1" }, { id: "m", kind: "message", title: "Message", detail: "", projectName: "Hillside House", at: "2027-02-01T00:00:00Z", href: "/" }];
    expect(filterItems(items, "task").map((i) => i.id)).toEqual(["task-overdue:1"]);
  });
});

describe("needs attention", () => {
  const item = (id: string, kind: AttentionItem["kind"], days: number): AttentionItem => ({ id, kind, title: id, detail: "", projectName: "Hillside House", href: "/", days });

  it("lists overdue first, then due today, approvals and suppliers, longest waiting first", () => {
    const sorted = attentionOrder([item("s", "supplier", 9), item("t", "today", 0), item("o1", "overdue", 2), item("a", "approval", 5), item("o2", "overdue", 6)]);
    expect(sorted.map((i) => i.id)).toEqual(["o2", "o1", "t", "a", "s"]);
  });

  it("counts each kind", () => {
    expect(attentionCounts([item("a", "overdue", 1), item("b", "overdue", 2), item("c", "supplier", 3)])).toEqual({ overdue: 2, at_risk: 0, today: 0, order_by: 0, approval: 0, supplier: 1 });
  });
});
