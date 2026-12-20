import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pageSections, projectNavigation, showsSetMenus } from "@/lib/projects/navigation";

// Every page of a project sits in exactly one area of the project navigation, whichever branch added it. A new
// folder under the project needs a place in lib/projects/navigation.ts before this passes.

const root = "app/(app)/projects/[projectId]";
const folders = readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory());
const counts = { showCosts: true, itemsToChoose: 12, unreadMessages: 1, unreadMail: 4, openAlerts: 5, overdueTasks: 6, approvalsWaiting: 3, rooms: { total: 14, rendered: 3 } };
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
    expect(none.find((p) => p.key === "approvals")?.clearText).toBe("Nothing waiting");
    expect(none.find((p) => p.key === "tasks")?.clearText).toBe("None overdue");
    expect(page("Approvals").clearText).toBeUndefined();
    const rendered = projectNavigation("/projects/p1", { ...counts, rooms: { total: 4, rendered: 4 } }).flatMap((g) => g.pages);
    expect(rendered.find((p) => p.key === "progress")).toMatchObject({ clearText: "All rooms rendered" });
    expect(none.find((p) => p.key === "progress")?.clearText).toBeUndefined();
  });

  it("puts the pages of an area in small sets, in the order the work is done", () => {
    const sets = (key: string) => pageSections(area(key).pages).map((s) => `${s.name}: ${s.pages.map((p) => p.label).join(", ")}`);
    expect(sets("design")).toEqual(["Set Up: Brief, Rooms, Progress, Plans, Site Photos", "Ideas: Inspiration, Moodboard, Schemes", "Choose: Selections, Finishes, Samples, Fit Check", "Show: Renders, Photo Tour"]);
    expect(sets("client")).toEqual(["Present: Presentations, Approvals", "Talk: Portal, Messages, Meeting Notes"]);
    expect(sets("delivery")).toEqual(["Order: Orders, Supplier Mail, Price Alerts", "On Site: Deliveries, Site Visits"]);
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
    expect(names("design")).toEqual(["Brief", "Rooms", "Progress", "Plans", "Site Photos", "Inspiration", "Moodboard", "Schemes", "Selections", "Finishes", "Samples", "Fit Check", "Renders", "Photo Tour"]);
    expect(names("client")).toEqual(["Presentations", "Approvals", "Portal", "Messages", "Meeting Notes"]);
    expect(names("delivery")).toEqual(["Orders", "Supplier Mail", "Price Alerts", "Deliveries", "Site Visits"]);
    expect(names("budget")).toEqual(["Budget", "Invoices", "Variations", "Time"]);
    expect(names("project")).toEqual(["Details", "Tasks", "Timeline", "Documents", "Team", "Settings", "Activity"]);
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
    for (const name of claimed.filter(Boolean)) expect(folders, `${name} is in the navigation but has no folder`).toContain(name);
  });

  it("keeps every older address working under its new page", () => {
    const owner = (folder: string) => pages.find((p) => p.match.includes(folder))?.label;
    expect(statSync(join(root, "mail", "log")).isDirectory()).toBe(true);
    expect(owner("mail")).toBe("Supplier Mail");
    expect(owner("tasks")).toBe("Tasks");
    expect(owner("timeline")).toBe("Timeline");
    expect(owner("schemes")).toBe("Schemes");
    expect(owner("visit")).toBe("Site Visits");
    expect(owner("edit")).toBe("Details");
    expect(owner("proposal")).toBe("Approvals");
    expect(owner("calendar")).toBe("Deliveries");
    expect(owner("receiving")).toBe("Deliveries");
    expect(owner("money")).toBe("Invoices");
    expect(owner("")).toBe("Overview");
  });

  it("shows what needs the studio as words, never a bare number", () => {
    expect(page("Selections")).toMatchObject({ count: 12, countShort: "12 to choose", countText: "12 items to choose" });
    expect(page("Approvals")).toMatchObject({ count: 3, countShort: "3 waiting" });
    expect(page("Tasks")).toMatchObject({ count: 6, countShort: "6 overdue", countText: "6 overdue tasks" });
    expect(page("Supplier Mail")).toMatchObject({ countShort: "4 unread", countText: "4 unread conversations" });
    expect(page("Price Alerts")).toMatchObject({ countShort: "5 to check" });
    expect(page("Messages")).toMatchObject({ countShort: "1 unread", countText: "1 unread message" });
    expect(page("Progress")).toMatchObject({ count: 11, countShort: "3 of 14 rendered", countText: "3 of 14 rooms rendered" });
    for (const p of pages.filter((p) => p.countShort)) expect(p.countShort, p.label).toMatch(/^\d+ [a-z]/);
  });

  it("shows nothing beside a page when nothing is waiting, and plain totals never", () => {
    const none = projectNavigation("/projects/p1", { showCosts: true, itemsToChoose: 0, unreadMessages: 0, unreadMail: 0, openAlerts: 0, overdueTasks: 0, approvalsWaiting: 0 }).flatMap((g) => g.pages);
    for (const p of none) expect(p.count, p.label).toBeUndefined();
    expect(page("Rooms").count).toBeUndefined();
    expect(page("Documents").count).toBeUndefined();
    expect(projectNavigation("/projects/p1", { ...counts, overdueTasks: 1 }).flatMap((g) => g.pages).find((p) => p.key === "tasks")?.countText).toBe("1 overdue task");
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
    expect(without).not.toContain("Invoices");
    expect(without).toContain("Budget");
    expect(without).toContain("Time");
    expect(without).toContain("Deliveries");
  });
});
