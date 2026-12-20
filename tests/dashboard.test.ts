import { describe, expect, it } from "vitest";
import { boardGroups, nextDeadline, type BoardProject } from "@/lib/dashboard/board";
import { pickView, stepView, tabNote, viewHref, viewsFor } from "@/lib/dashboard/sections";

describe("dashboard tabs", () => {
  it("offers Money only to people who may see Finance", () => {
    expect(viewsFor({ seesMoney: true })).toEqual(["today", "projects", "money", "studio"]);
    expect(viewsFor({ seesMoney: false })).toEqual(["today", "projects", "studio"]);
  });

  it("opens the section in the address, and Today for anything else", () => {
    const all = viewsFor({ seesMoney: true });
    expect(pickView("projects", all)).toBe("projects");
    expect(pickView("MONEY", all)).toBe("money");
    expect(pickView(["studio", "money"], all)).toBe("studio");
    expect(pickView(undefined, all)).toBe("today");
    expect(pickView("reports", all)).toBe("today");
    // A designer who follows a link to Money lands on Today.
    expect(pickView("money", viewsFor({ seesMoney: false }))).toBe("today");
  });

  it("keeps Today as the plain dashboard address", () => {
    expect(viewHref("today")).toBe("/dashboard");
    expect(viewHref("money")).toBe("/dashboard?view=money");
  });

  it("moves between tabs with the arrow keys, wrapping at the ends", () => {
    const views = viewsFor({ seesMoney: false });
    expect(stepView("today", "ArrowRight", views)).toBe("projects");
    expect(stepView("studio", "ArrowRight", views)).toBe("today");
    expect(stepView("today", "ArrowLeft", views)).toBe("studio");
    expect(stepView("projects", "End", views)).toBe("studio");
    expect(stepView("studio", "Home", views)).toBe("today");
    expect(stepView("today", "Enter", views)).toBeNull();
  });

  it("shows a quiet note only when something needs action", () => {
    const calm = { today: 0, atRisk: 0, overdueInvoices: 0 };
    expect(tabNote("today", calm)).toBeNull();
    expect(tabNote("projects", calm)).toBeNull();
    expect(tabNote("money", calm)).toBeNull();
    const busy = { today: 3, atRisk: 2, overdueInvoices: 1 };
    expect(tabNote("today", busy)).toBe("3 to do");
    expect(tabNote("projects", busy)).toBe("2 at risk");
    expect(tabNote("money", busy)).toBe("1 overdue");
    expect(tabNote("studio", busy)).toBeNull();
  });
});

describe("the Projects section", () => {
  const today = "2026-12-18";
  const project = (id: string, stage: string, extra: Partial<BoardProject> = {}): BoardProject => ({ id, name: id, stage, clientName: null, targetDate: null, designer: null, nextTask: null, ...extra });

  it("takes the sooner of the next task and the target date", () => {
    expect(nextDeadline({ targetDate: "2027-02-01", nextTask: { title: "Measure up", dueDate: "2026-12-21" } }, today)).toEqual({ on: "2026-12-21", what: "Measure up" });
    expect(nextDeadline({ targetDate: "2026-12-20", nextTask: { title: "Measure up", dueDate: "2026-12-21" } }, today)).toEqual({ on: "2026-12-20", what: "Target Date" });
    expect(nextDeadline({ targetDate: "2026-12-01", nextTask: null }, today)).toBeNull();
  });

  it("groups running projects by stage and counts those at risk or late", () => {
    const board = boardGroups(
      [
        project("Late Job", "concept", { targetDate: "2026-12-10" }),
        project("Soon Job", "selection", { targetDate: "2027-01-05" }),
        project("Calm Job", "selection", { targetDate: "2027-06-01" }),
        project("Done Job", "complete"),
      ],
      today,
    );
    expect(board.total).toBe(3);
    expect(board.atRisk).toBe(2);
    // Grouped by the six steps, less Handover. Concept and Selection are both Design.
    expect(board.groups.map((g) => g.label)).toEqual(["Brief", "Design", "Presentation", "Ordering", "Installation"]);
    const design = board.groups.find((g) => g.stage === "design")!;
    expect(design.rows.map((r) => [r.name, r.statusLabel])).toEqual([
      ["Soon Job", "At Risk"],
      ["Calm Job", "On Track"],
      ["Late Job", "Late"],
    ]);
  });

  it("puts a project in Ordering under Installation once everything has arrived", () => {
    const board = boardGroups([project("Waiting Job", "ordering"), { ...project("Arrived Job", "ordering"), arrived: true }], today);
    expect(board.groups.find((g) => g.stage === "ordering")!.rows.map((r) => r.name)).toEqual(["Waiting Job"]);
    expect(board.groups.find((g) => g.stage === "installation")!.rows.map((r) => r.name)).toEqual(["Arrived Job"]);
  });
});
