import { describe, expect, it } from "vitest";
import { daysByPhase, isOnPhase, phaseFor, phaseFromParam, phaseLabel, phases, pickablePhases, stageForPhase, stageForTemplatePhase, stagesForPhase, stepLabel, storedStages } from "@/lib/projects/steps";
import { averagePhaseDays, timedPhases } from "@/lib/reports/figures";
import { stageLabel, stages } from "@/lib/validation/projects";

describe("one list of stages", () => {
  it("shows the six steps in order", () => {
    expect(phases.map((p) => p.label)).toEqual(["Brief", "Design", "Presentation", "Ordering", "Installation", "Handover"]);
  });

  it("maps every stored stage to a step", () => {
    expect(storedStages.map((s) => phaseFor(s))).toEqual(["brief", "design", "design", "presentation", "presentation", "ordering", "handover"]);
    expect(phaseFor("something else")).toBe("brief");
    // The stored list here matches the database enum list.
    expect([...storedStages]).toEqual(stages.map((s) => s.value));
  });

  it("works out Installation from deliveries", () => {
    expect(phaseFor("ordering", false)).toBe("ordering");
    expect(phaseFor("ordering", true)).toBe("installation");
    // Only a project in Ordering moves on to Installation.
    expect(phaseFor("selection", true)).toBe("design");
    expect(phaseFor("complete", true)).toBe("handover");
    expect(isOnPhase("ordering", "installation", true)).toBe(true);
  });

  it("labels stored stages with the step names only", () => {
    expect(stepLabel("concept")).toBe("Design");
    expect(stageLabel("selection")).toBe("Design");
    expect(stageLabel("approved")).toBe("Presentation");
    expect(stageLabel("complete")).toBe("Handover");
    expect(stageLabel("ordering", true)).toBe("Installation");
    const shown = new Set<string>(storedStages.map((s) => stageLabel(s)));
    for (const old of ["Concept", "Selection", "Approved", "Complete"]) expect(shown.has(old)).toBe(false);
  });

  it("saves the right stage for each step, and never one for Installation", () => {
    expect(stageForPhase).toEqual({ brief: "brief", design: "selection", presentation: "presentation", ordering: "ordering", installation: null, handover: "complete" });
    expect(pickablePhases.map((p) => p.key)).toEqual(["brief", "design", "presentation", "ordering", "handover"]);
    // Going there and back lands on the same step.
    for (const p of pickablePhases) expect(phaseFor(stageForPhase[p.key]!)).toBe(p.key);
    expect(phaseLabel("design")).toBe("Design");
  });

  it("turns a chosen step into the stored stages for filters", () => {
    expect(stagesForPhase.design).toEqual(["concept", "selection"]);
    expect(stagesForPhase.presentation).toEqual(["presentation", "approved"]);
    expect(stagesForPhase.installation).toEqual(["ordering"]);
    // Every stored stage belongs to exactly one storable step.
    const covered = pickablePhases.flatMap((p) => stagesForPhase[p.key]);
    expect(covered.sort()).toEqual([...storedStages].sort());
  });

  it("reads steps from links, including old links that name a stored stage", () => {
    expect(phaseFromParam("design")).toBe("design");
    expect(phaseFromParam("installation")).toBe("installation");
    expect(phaseFromParam("concept")).toBe("design");
    expect(phaseFromParam("approved")).toBe("presentation");
    expect(phaseFromParam("complete")).toBe("handover");
    expect(phaseFromParam("nonsense")).toBeNull();
    expect(phaseFromParam(undefined)).toBeNull();
    expect(phaseFromParam(["design"])).toBeNull();
  });

  it("picks a free stored stage for a template phase", () => {
    expect(stageForTemplatePhase("design", new Set(), null)).toBe("selection");
    expect(stageForTemplatePhase("design", new Set(["selection"]), null)).toBe("concept");
    expect(stageForTemplatePhase("design", new Set(["selection", "concept"]), null)).toBeNull();
    expect(stageForTemplatePhase("design", new Set(["selection"]), "concept")).toBe("concept");
    expect(stageForTemplatePhase("installation", new Set(), null)).toBeNull();
    expect(stageForTemplatePhase("handover", new Set(), null)).toBe("complete");
  });

  it("adds stored stage days into steps for reports", () => {
    expect(daysByPhase({ brief: 2, concept: 3, selection: 4, approved: 1, ordering: 5, mystery: 9 })).toEqual({ brief: 2, design: 7, presentation: 1, ordering: 5 });
    expect(timedPhases.map((p) => p.key)).toEqual(["brief", "design", "presentation", "ordering", "handover"]);
    const now = new Date();
    const averages = averagePhaseDays([
      { days: { concept: 2, selection: 2 }, currentSince: now, complete: true },
      { days: { selection: 6, ordering: 3 }, currentSince: now, complete: true },
    ]);
    expect(averages.design).toBe(5);
    expect(averages.ordering).toBe(3);
    expect(averages.brief).toBeNull();
  });
});
