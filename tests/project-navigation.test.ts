import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { owningPage, pageSections, projectNavigation, showsSetMenus } from "@/lib/projects/navigation";

// Every page of a project sits in exactly one area of the project navigation, whichever branch added it. A new
// folder under the project needs a place in lib/projects/navigation.ts before this passes.

const root = "app/(app)/projects/[projectId]";
// Slots such as @menurow draw part of a page and are not pages of their own.
const folders = readdirSync(root).filter((name) => !name.startsWith("@") && statSync(join(root, name)).isDirectory());
const counts = { showCosts: true, itemsToChoose: 12, itemsTotal: 66, unreadMessages: 1, unreadMail: 4, openAlerts: 5, overdueTasks: 6, approvalsWaiting: 3, rooms: { total: 14, rendered: 3 } };
const groups = projectNavigation("/projects/p1", counts);
const pages = groups.flatMap((g) => g.pages);
const area = (key: string) => groups.find((g) => g.key === key)!;
const names = (key: string) => area(key).pages.map((p) => p.label);
const page = (label: string) => pages.find((p) => p.label === label)!;

// The route file for an address under the project, such as /projects/p1/renders: app/(app)/projects/[projectId]/renders/page.tsx.
const routeFile = (href: string) => join(root, href.replace(/^\/projects\/p1/, ""), "page.tsx");

describe("project navigation", () => {
  it("has a working page behind every link in the menu, its panels and the area pages", () => {
    const hrefs = [...groups.map((g) => g.href), ...pages.map((p) => p.href)];
    for (const href of hrefs) expect(existsSync(routeFile(href)), `${href} has no page`).toBe(true);
  });

  it("gives every area its own page, at a stable address", () => {
    expect(groups.map((g) => g.href)).toEqual(["/projects/p1", "/projects/p1/design", "/projects/p1/client", "/projects/p1/finances", "/projects/p1/delivery", "/projects/p1/project"]);
  });

  it("says when nothing is waiting, in sage, on pages that can be waiting on the studio", () => {
    const none = projectNavigation("/projects/p1", { showCosts: true, itemsToChoose: 0, unreadMessages: 0, unreadMail: 0, openAlerts: 0, overdueTasks: 0, approvalsWaiting: 0 }).flatMap((g) => g.pages);
    expect(none.find((p) => p.key === "approvals")?.clearText).toBe("No approvals waiting");
    expect(none.find((p) => p.key === "tasks")?.clearText).toBe("No tasks overdue");
    expect(none.find((p) => p.key === "approvals")?.countHint).toMatch(/\.$/);
    const allChosen = projectNavigation("/projects/p1", { ...counts, itemsToChoose: 0 }).flatMap((g) => g.pages);
    expect(allChosen.find((p) => p.key === "selections")).toMatchObject({ clearText: "All 66 items chosen" });
    expect(page("Approvals").clearText).toBeUndefined();
    const rendered = projectNavigation("/projects/p1", { ...counts, rooms: { total: 4, rendered: 4 } }).flatMap((g) => g.pages);
    expect(rendered.find((p) => p.key === "progress")).toMatchObject({ clearText: "All rooms rendered" });
    expect(none.find((p) => p.key === "selections")?.clearText).toBeUndefined();
    expect(none.find((p) => p.key === "progress")?.clearText).toBeUndefined();
  });

  it("puts the pages of an area in small sets, in the order the work is done", () => {
    const sets = (key: string) => pageSections(area(key).pages).map((s) => `${s.name}: ${s.pages.map((p) => p.label).join(", ")}`);
    expect(sets("design")).toEqual([
      "The Space: Brief, Rooms, Progress, Floor Plans, Site Photos",
      "The Look: Inspiration, Moodboard, Schemes",
      "The Products: Selections, Finishes, Samples, Fit Check",
      "See It: Renders, Photo Tour, 3D View",
    ]);
    expect(sets("client")).toEqual(["Share: Presentations, Proposal and Agreement, Approvals", "Talk: Portal, Messages, Project Mail, Meeting Notes"]);
    expect(sets("delivery")).toEqual(["Order: Orders, Price Alerts", "On Site: Deliveries, Calendar, Site Visits"]);
    expect(pageSections(area("budget").pages)).toHaveLength(1);
  });

  it("shows the sets of a bigger area as dropdowns, and the pages of a small one as buttons", () => {
    expect(showsSetMenus(area("design").pages)).toBe(true);
    expect(showsSetMenus(area("client").pages)).toBe(true);
    expect(showsSetMenus(area("delivery").pages)).toBe(true);
    expect(showsSetMenus(area("budget").pages)).toBe(false);
    expect(showsSetMenus(area("project").pages)).toBe(false);
    const noCosts = projectNavigation("/projects/p1", { ...counts, showCosts: false });
    expect(showsSetMenus(noCosts.find((g) => g.key === "delivery")!.pages)).toBe(false);
  });

  it("keeps the rooms rendered words beside Progress, out of the Design area's total", () => {
    expect(page("Progress").ownLine).toBe(true);
  });

  it("puts room Progress right after Rooms, at its own address", () => {
    expect(page("Progress").href).toBe("/projects/p1/progress");
    expect(existsSync(routeFile("/projects/p1/progress"))).toBe(true);
  });

  it("has the six areas in the order of a project's life, each with an icon", () => {
    expect(groups.map((g) => g.label)).toEqual(["Overview", "Design", "Client", "Budget", "Delivery", "Project"]);
    for (const g of groups) expect(g.icon, g.label).toBeTruthy();
  });

  it("puts every page in the area it belongs to", () => {
    expect(names("overview")).toEqual(["Overview"]);
    expect(names("design")).toEqual(["Brief", "Rooms", "Progress", "Floor Plans", "Site Photos", "Inspiration", "Moodboard", "Schemes", "Selections", "Finishes", "Samples", "Fit Check", "Renders", "Photo Tour", "3D View"]);
    expect(names("client")).toEqual(["Presentations", "Proposal and Agreement", "Approvals", "Portal", "Messages", "Project Mail", "Meeting Notes"]);
    expect(names("delivery")).toEqual(["Orders", "Price Alerts", "Deliveries", "Calendar", "Site Visits"]);
    expect(names("budget")).toEqual(["Budget", "Invoices and Bills", "Variations", "Time"]);
    expect(names("project")).toEqual(["Details", "Tasks", "Timeline", "Import", "Team", "Activity"]);
  });

  it("gives every page a unique key, name, address, icon and a line about it", () => {
    for (const field of ["key", "label", "href"] as const) expect(new Set(pages.map((p) => p[field])).size, field).toBe(pages.length);
    for (const p of pages) {
      expect(p.icon, p.label).toBeTruthy();
      expect(p.description.length, p.label).toBeGreaterThan(10);
      expect(p.href.startsWith("/projects/p1"), p.label).toBe(true);
      expect(/\bAI\b/.test(`${p.label} ${p.description}`), p.label).toBe(false);
      expect(/[–—]/.test(`${p.label} ${p.description}`), p.label).toBe(false);
    }
  });

  it("places every folder under a project in exactly one page or area", () => {
    const claimed = [...pages.flatMap((p) => p.match), ...groups.flatMap((g) => g.match)];
    expect(new Set(claimed).size, "a folder is claimed by two pages").toBe(claimed.length);
    for (const folder of folders) expect(claimed, `${folder} has no place in the project navigation`).toContain(folder);
    for (const name of claimed.filter((m) => m && !m.includes("/"))) expect(folders, `${name} is in the navigation but has no folder`).toContain(name);
  });

  it("keeps every older address working under its new page", () => {
    const owner = (folder: string) => pages.find((p) => p.match.includes(folder))?.label;
    expect(statSync(join(root, "mail", "log")).isDirectory()).toBe(true);
    expect(owner("mail")).toBe("Project Mail");
    expect(owner("tasks")).toBe("Tasks");
    expect(owner("timeline")).toBe("Timeline");
    expect(owner("schemes")).toBe("Schemes");
    expect(owner("visit")).toBe("Site Visits");
    expect(owner("edit")).toBe("Details");
    expect(owner("proposal")).toBe("Proposal and Agreement");
    expect(owner("calendar")).toBe("Calendar");
    expect(owner("receiving")).toBe("Deliveries");
    expect(owner("settings")).toBe("Details");
    expect(owner("money")).toBe("Invoices and Bills");
    expect(owner("documents")).toBe("Import");
    expect(owner("")).toBe("Overview");
  });

  it("shows what needs the studio as words, never a bare number", () => {
    expect(page("Selections")).toMatchObject({ count: 12, countShort: "54 of 66 items chosen", countText: "54 of 66 items chosen", countTab: "54 of 66 chosen", countHint: "Items in the Selections schedule with a product chosen." });
    expect(page("Approvals")).toMatchObject({ count: 3, countShort: "3 approvals waiting" });
    expect(page("Tasks")).toMatchObject({ count: 6, countShort: "6 tasks overdue", countText: "6 tasks overdue" });
    expect(page("Project Mail")).toMatchObject({ countShort: "4 unread", countText: "4 unread conversations" });
    expect(page("Price Alerts")).toMatchObject({ countShort: "5 changes to check" });
    expect(page("Messages")).toMatchObject({ countShort: "1 unread", countText: "1 unread message" });
    expect(page("Progress")).toMatchObject({ count: 11, countShort: "3 of 14 rooms rendered", countText: "3 of 14 rooms rendered" });
    for (const p of pages.filter((p) => p.countShort)) {
      expect(p.countShort, p.label).toMatch(/^\d+ [a-z]/);
      // Every status has a one sentence tooltip on what it counts.
      expect(p.countHint, p.label).toMatch(/^[A-Z].+\.$/);
    }
  });

  it("shows nothing beside a page when nothing is waiting, and plain totals never", () => {
    const none = projectNavigation("/projects/p1", { showCosts: true, itemsToChoose: 0, unreadMessages: 0, unreadMail: 0, openAlerts: 0, overdueTasks: 0, approvalsWaiting: 0 }).flatMap((g) => g.pages);
    for (const p of none) expect(p.count, p.label).toBeUndefined();
    expect(page("Rooms").count).toBeUndefined();
    expect(page("Import").count).toBeUndefined();
    expect(projectNavigation("/projects/p1", { ...counts, overdueTasks: 1 }).flatMap((g) => g.pages).find((p) => p.key === "tasks")?.countText).toBe("1 task overdue");
  });

  it("puts the one project Timeline right after Tasks, with the plan's status beside it", () => {
    expect(page("Timeline")).toMatchObject({ href: "/projects/p1/timeline", icon: "timeline" });
    expect(existsSync(routeFile("/projects/p1/timeline"))).toBe(true);
    expect(page("Timeline").count).toBeUndefined();
    expect(page("Timeline").clearText).toBeUndefined();
    const timeline = (plan: { state: "on_track" | "at_risk" | "no_date"; risks: number }) => projectNavigation("/projects/p1", { ...counts, plan }).flatMap((g) => g.pages).find((p) => p.key === "timeline")!;
    expect(timeline({ state: "on_track", risks: 0 })).toMatchObject({ clearText: "On Track" });
    expect(timeline({ state: "at_risk", risks: 2 })).toMatchObject({ count: 2, countShort: "At Risk", countText: "At risk, 2 items may arrive after installation", ownLine: true });
    expect(timeline({ state: "no_date", risks: 0 }).clearText).toBeUndefined();
    expect(timeline({ state: "no_date", risks: 0 }).count).toBeUndefined();
  });

  it("keeps Orders and Invoices for people who see costs", () => {
    const without = projectNavigation("/projects/p1", { ...counts, showCosts: false }).flatMap((g) => g.pages).map((p) => p.label);
    expect(without).not.toContain("Orders");
    expect(without).not.toContain("Invoices and Bills");
    expect(without).toContain("Budget");
    expect(without).toContain("Time");
    expect(without).toContain("Deliveries");
  });

  it("highlights the page that owns a deeper address", () => {
    expect(owningPage(pages, ["rooms", "r1", "schemes"])).toBe("schemes");
    expect(owningPage(pages, ["rooms", "r1"])).toBe("rooms");
    expect(owningPage(pages, ["calendar"])).toBe("calendar");
    expect(owningPage(pages, ["proposal"])).toBe("proposal");
    expect(owningPage(pages, ["plans", "x1", "view"])).toBe("view3d");
    expect(owningPage(pages, ["plans", "x1"])).toBe("plans");
    expect(owningPage(pages, [])).toBe("overview");
  });

  it("opens the Budget page straight from the Budget area's tab, and keeps its page of tiles", () => {
    expect(area("budget").primary).toBe("/projects/p1/budget");
    expect(area("budget").href).toBe("/projects/p1/finances");
    expect(page("Budget").href).toBe(area("budget").primary);
  });

  it("matches menu names to page titles, and has no Settings page", () => {
    expect(pages.map((p) => p.label)).not.toContain("Settings");
    expect(pages.map((p) => p.label)).not.toContain("Supplier Mail");
    expect(page("Project Mail").description).toBe("Email with everyone on the project.");
    expect(page("Messages").description).toBe("Chat in the portal.");
    expect(page("Site Visits").description).toBe("Measures, notes and checklists.");
    expect(page("Import").description).toBe("Bring in a proposal or specification.");
    expect(page("3D View").href).toBe("/projects/p1/3d");
  });
});
