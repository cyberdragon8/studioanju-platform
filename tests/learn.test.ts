import { describe, expect, it } from "vitest";
import { getArticle } from "@/content/help/registry";
import { allSteps, journey, modules, modulesFor } from "@/content/learn/modules";
import { anchorExists, runLearnCheck } from "@/lib/learn/check";
import { checkLessonText, fleschKincaidGrade, sentences, syllables, words } from "@/lib/learn/readability";
import { byStep, moduleProgress, overallProgress, stepState } from "@/lib/learn/progress";
import { fillRoute, matchRoute, routeParams, stepsForRoute } from "@/lib/learn/routes";
import { keyWords, lessonMatches } from "@/lib/learn/search";

describe("readability", () => {
  it("counts syllables in everyday words", () => {
    expect(syllables("cat")).toBe(1);
    expect(syllables("click")).toBe(1);
    expect(syllables("project")).toBe(2);
    expect(syllables("make")).toBe(1);
    expect(syllables("budget")).toBe(2);
    expect(syllables("presentation")).toBe(4);
  });

  it("counts words and sentences", () => {
    expect(words("Click New Project.")).toEqual(["Click", "New", "Project"]);
    expect(words("It's the client's.")).toEqual(["Its", "the", "clients"]);
    expect(sentences("One. Two! Three?")).toBe(3);
    expect(sentences("No full stop")).toBe(1);
  });

  it("scores simple text low and dense text high", () => {
    expect(fleschKincaidGrade("Click New Project to start.")).toBeLessThan(4);
    expect(fleschKincaidGrade("")).toBe(0);
    const dense = "Comprehensive organisational documentation necessitates considerable administrative consideration regarding implementation responsibilities.";
    expect(fleschKincaidGrade(dense)).toBeGreaterThan(12);
  });

  it("flags long captions, dashes and hard reading", () => {
    expect(checkLessonText("Click New Lead to add an enquiry by hand.")).toEqual([]);
    expect(checkLessonText("One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.").map((p) => p.kind)).toContain("too-long");
    expect(checkLessonText("Add a room — then a sofa.").map((p) => p.kind)).toContain("dash");
    expect(checkLessonText("Click Save.", "Then go on – quickly.").map((p) => p.kind)).toContain("dash");
    expect(checkLessonText("Administrative documentation necessitates organisational consideration.").map((p) => p.kind)).toContain("grade");
  });
});

describe("lesson registry", () => {
  it("has thirteen modules with unique step ids", () => {
    expect(modules).toHaveLength(13);
    const ids = allSteps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of allSteps) expect(s.id).toBe(`${s.module}.${s.slug}`);
  });

  it("links every step to a real help article and keeps captions plain", () => {
    for (const s of allSteps) {
      expect(getArticle(s.help), s.id).toBeDefined();
      expect(checkLessonText(s.caption, s.line), s.id).toEqual([]);
    }
  });

  it("opens a real module from every journey stage", () => {
    expect(journey).toHaveLength(12);
    for (const j of journey) {
      const m = modules.find((x) => x.id === j.module);
      expect(m, j.stage).toBeDefined();
      if (j.step) expect(m!.steps.some((s) => s.slug === j.step), j.stage).toBe(true);
    }
  });

  it("keeps Finance and Team from designers", () => {
    const designer = modulesFor("designer").map((m) => m.id);
    expect(designer).not.toContain("finance");
    expect(designer).not.toContain("team");
    expect(designer).toContain("getting-around");
    expect(modulesFor("studio_admin").map((m) => m.id)).toContain("finance");
    expect(modulesFor("client")).toEqual([]);
    for (const m of modulesFor("designer")) for (const s of m.steps) expect(s.roles).toContain("designer");
  });
});

describe("routes", () => {
  it("matches the most specific pattern", () => {
    const patterns = ["/projects/[projectId]", "/projects/new", "/projects/[projectId]/schedule"];
    expect(matchRoute("/projects/new", patterns)).toBe("/projects/new");
    expect(matchRoute("/projects/abc", patterns)).toBe("/projects/[projectId]");
    expect(matchRoute("/projects/abc/schedule", patterns)).toBe("/projects/[projectId]/schedule");
    expect(matchRoute("/elsewhere", patterns)).toBeNull();
  });

  it("fills params and reports missing ones", () => {
    expect(routeParams("/projects/[projectId]/rooms/[roomId]/schemes")).toEqual(["projectId", "roomId"]);
    expect(fillRoute("/projects/[projectId]/schedule", { projectId: "p1" })).toBe("/projects/p1/schedule");
    expect(fillRoute("/projects/[projectId]/rooms/[roomId]/schemes", { projectId: "p1" })).toBeNull();
  });

  it("finds the steps for a page by role", () => {
    expect(stepsForRoute("/finance", "designer")).toEqual([]);
    expect(stepsForRoute("/finance", "studio_admin").length).toBeGreaterThan(0);
  });
});

describe("learn check", () => {
  const mod = (target: string, route = "/a", pending = false) => ({
    id: "m",
    title: "M",
    summary: "A short one.",
    icon: "x",
    roles: ["studio_admin" as const],
    minutes: 1,
    pendingCapture: pending,
    steps: [{ id: "m.s", slug: "s", module: "m", title: "S", roles: ["studio_admin" as const], route, target, caption: "Click Save.", help: "h", version: 1, capture: { state: "", themes: ["light" as const], kind: "still" as const } }],
  });
  const base = { routes: ["/a", "/b"], exempt: { "/b": "reason" }, helpSlugs: ["h"] };

  it("finds literal and template anchors", () => {
    const sources = [
      { path: "a.tsx", text: `<div data-guide="x.y" />` },
      { path: "b.tsx", text: "<a data-guide={`nav.${item.icon}`} />" },
      { path: "nav.tsx", text: "const icons = {\n  leads: Handshake,\n}" },
    ];
    expect(anchorExists("x.y", sources)).toBe(true);
    expect(anchorExists("nav.leads", sources)).toBe(true);
    expect(anchorExists("nav.nothing", sources)).toBe(false);
    expect(anchorExists("x.z", sources)).toBe(false);
  });

  it("passes a sound registry and fails a missing anchor, page or help article", () => {
    const sources = [{ path: "a.tsx", text: `<div data-guide="x.y" />` }];
    expect(runLearnCheck({ ...base, modules: [mod("x.y")], sources }).errors).toEqual([]);
    expect(runLearnCheck({ ...base, modules: [mod("x.gone")], sources }).errors.join()).toMatch(/anchor "x.gone"/);
    expect(runLearnCheck({ ...base, routes: ["/a", "/b", "/c"], modules: [mod("x.y")], sources }).errors.join()).toMatch(/\/c: signed in page with no Learn step/);
    expect(runLearnCheck({ ...base, helpSlugs: [], modules: [mod("x.y")], sources }).errors.join()).toMatch(/help article/);
  });

  it("does not check the anchors of a module pending capture", () => {
    expect(runLearnCheck({ ...base, modules: [mod("wizard.not.yet", "/a", true)], sources: [] }).errors).toEqual([]);
  });
});

describe("progress", () => {
  const mod = modules.find((m) => m.id === "leads")!;
  const rec = (stepId: string, completedVersion = 1) => ({ stepId, completedVersion, completedAt: new Date("2026-12-19T00:00:00Z") });

  it("starts new, then in progress, then done", () => {
    expect(moduleProgress(mod, byStep([])).state).toBe("new");
    const some = moduleProgress(mod, byStep([rec(mod.steps[0].id)]));
    expect(some.state).toBe("started");
    expect(some.next.id).toBe(mod.steps[1].id);
    const all = moduleProgress(mod, byStep(mod.steps.map((s) => rec(s.id, s.version))));
    expect(all.state).toBe("done");
    expect(all.fraction).toBe(1);
  });

  it("marks a step updated when its version went up after it was finished", () => {
    const changed = { ...mod, steps: mod.steps.map((s, i) => (i === 1 ? { ...s, version: s.version + 1 } : s)) };
    const p = moduleProgress(changed, byStep(mod.steps.map((s) => rec(s.id, s.version))));
    expect(p.state).toBe("updated");
    expect(p.updated.map((s) => s.id)).toEqual([mod.steps[1].id]);
    expect(stepState(changed.steps[1], rec(mod.steps[1].id, 1))).toBe("updated");
    expect(stepState(changed.steps[0], rec(mod.steps[0].id, 1))).toBe("done");
    expect(p.fraction).toBe(1);
  });

  it("adds up progress across modules", () => {
    const list = modulesFor("designer");
    const first = list[0];
    const o = overallProgress(list, byStep(first.steps.map((s) => rec(s.id, s.version))));
    expect(o.modulesDone).toBe(1);
    expect(o.steps).toBe(first.steps.length);
  });
});

describe("lesson search", () => {
  it("answers how do I questions with lessons", () => {
    expect(keyWords("How do I add a lead?")).toEqual(["add", "lead"]);
    expect(lessonMatches("how do I add a lead", "studio_admin").map((s) => s.id)).toContain("leads.new");
    expect(lessonMatches("passkey", "studio_admin").map((s) => s.id)).toContain("team.security");
  });

  it("keeps lessons from roles they are not for", () => {
    expect(lessonMatches("cash flow", "designer")).toEqual([]);
    expect(lessonMatches("cash flow", "studio_admin").length).toBeGreaterThan(0);
    expect(lessonMatches("anything", null)).toEqual([]);
  });
});

describe("help centre home", () => {
  it("points every task at a real article, a real Learn picture, a known icon and a Show Me tour", async () => {
    const { popularTasks, suggestedTasks } = await import("@/content/help/tasks");
    const { getStep } = await import("@/content/learn/modules");
    const { helpIcon } = await import("@/components/help/icons");
    const { taskShowMeHref } = await import("@/lib/help/show-me");
    expect(popularTasks.length).toBeGreaterThanOrEqual(8);
    expect(popularTasks.length).toBeLessThanOrEqual(12);
    for (const t of popularTasks) {
      expect(getArticle(t.article), t.article).toBeDefined();
      expect(getStep(t.picture), t.picture).toBeDefined();
      expect(helpIcon(t.icon), t.icon).toBeDefined();
      expect(taskShowMeHref(t), t.title).toMatch(/^\/learn\/go\//);
      for (const id of t.showMe ?? []) expect(getStep(id), id).toBeDefined();
    }
    expect(suggestedTasks).toHaveLength(6);
    for (const title of suggestedTasks) expect(popularTasks.map((t) => t.title)).toContain(title);
  });

  it("finds tasks, guides and lessons from plain questions", async () => {
    const { findHelp } = await import("@/lib/help/find");
    const { popularTasks } = await import("@/content/help/tasks");
    const { helpArticles } = await import("@/content/help/registry");
    const r = findHelp("how do I send a proposal", { tasks: popularTasks, articles: helpArticles, role: "studio_admin" });
    expect(r.tasks.map((t) => t.title)).toContain("Send a Proposal");
    expect(r.articles.map((a) => a.slug)).toContain("proposals");
    expect(findHelp("orders", { tasks: popularTasks, articles: helpArticles, role: "designer" }).tasks.map((t) => t.title)).toContain("Order From a Supplier");
    expect(findHelp("", { tasks: popularTasks, articles: helpArticles, role: null }).articles).toEqual([]);
  });
});

describe("help how-tos", () => {
  it("every how-to passes the reading, picture and link rules", async () => {
    const { howTos } = await import("@/content/help/howto");
    const { helpArticles } = await import("@/content/help/registry");
    const { pictures } = await import("@/content/learn/pictures");
    const r = runLearnCheck({ modules, sources: [], routes: [], exempt: {}, helpSlugs: helpArticles.map((a) => a.slug), howTos, pictures });
    // Only the how-to rules here: pages and anchors are checked by pnpm learn:check against the real source.
    expect(r.errors.filter((e) => e.startsWith("help "))).toEqual([]);
    expect(howTos.length).toBeGreaterThanOrEqual(20);
  });

  it("fails a step with no picture or a long, hard sentence", () => {
    const bad = [{ slug: "leads", purpose: "Find leads.", steps: [{ text: "Click.", picture: "" }, { text: "Comprehensive organisational documentation necessitates considerable administrative consideration regarding responsibilities.", picture: "leads.board" }], problems: [], related: ["nope"] }];
    const errors = runLearnCheck({ modules, sources: [], routes: [], exempt: {}, helpSlugs: ["leads"], howTos: bad }).errors.join("\n");
    expect(errors).toMatch(/step 1: has no picture/);
    expect(errors).toMatch(/step 2: reading grade/);
    expect(errors).toMatch(/related article "nope"/);
  });
});
