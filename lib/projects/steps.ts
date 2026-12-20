// The one list of project stages the studio sees: six steps, from Brief to Handover. Behind them the database keeps
// seven stored stages (brief, concept, selection, presentation, approved, ordering, complete), and this file is the
// only place that turns one into the other. Pure, so every mapping is tested.

/** The six steps a project goes through, as the studio talks about them. */
export const phases = [
  { key: "brief", label: "Brief" },
  { key: "design", label: "Design" },
  { key: "presentation", label: "Presentation" },
  { key: "ordering", label: "Ordering" },
  { key: "installation", label: "Installation" },
  { key: "handover", label: "Handover" },
] as const;
export type Phase = (typeof phases)[number]["key"];

/** The seven stored stages, in order. Kept here so this file needs nothing else. */
export const storedStages = ["brief", "concept", "selection", "presentation", "approved", "ordering", "complete"] as const;
export type StoredStage = (typeof storedStages)[number];

export const isPhase = (value: unknown): value is Phase => typeof value === "string" && phases.some((p) => p.key === value);

/**
 * The step a project is on, from its stage. Concept and Selection are both design work; Approved is the end of the
 * presentation. A project in Ordering moves on to Installation once everything on order has arrived.
 */
export function phaseFor(stage: string, deliveriesComplete = false): Phase {
  switch (stage) {
    case "brief":
      return "brief";
    case "concept":
    case "selection":
      return "design";
    case "presentation":
    case "approved":
      return "presentation";
    case "ordering":
      return deliveriesComplete ? "installation" : "ordering";
    case "complete":
      return "handover";
    default:
      return "brief";
  }
}

/** A step's name, such as "Design". */
export const phaseLabel = (phase: Phase) => phases.find((p) => p.key === phase)?.label ?? "Brief";

/** The name the studio sees for a stored stage, such as "Design" for selection. */
export const stepLabel = (stage: string, deliveriesComplete = false) => phaseLabel(phaseFor(stage, deliveriesComplete));

/**
 * The stage saved when someone moves a project to a step by hand. Installation is never saved: it starts by itself
 * once everything on order has arrived, so it has no stage of its own.
 */
export const stageForPhase: Record<Phase, StoredStage | null> = {
  brief: "brief",
  design: "selection",
  presentation: "presentation",
  ordering: "ordering",
  installation: null,
  handover: "complete",
};

/** The stored stages a step covers, for filters. Installation is part of Ordering in the database. */
export const stagesForPhase: Record<Phase, StoredStage[]> = {
  brief: ["brief"],
  design: ["concept", "selection"],
  presentation: ["presentation", "approved"],
  ordering: ["ordering"],
  installation: ["ordering"],
  handover: ["complete"],
};

/** The steps that can be picked by hand, which is every step but Installation. */
export const pickablePhases = phases.filter((p) => stageForPhase[p.key] !== null);

/**
 * Reads a step from a link or a filter. Old links that name a stored stage, such as ?stage=concept, still work and
 * land on its step. Anything else is null.
 */
export function phaseFromParam(value: unknown): Phase | null {
  if (typeof value !== "string" || !value) return null;
  if (isPhase(value)) return value;
  return (storedStages as readonly string[]).includes(value) ? phaseFor(value) : null;
}

/** True when a project at this stored stage (and deliveries state) is on the step. */
export const isOnPhase = (stage: string, phase: Phase, deliveriesComplete = false) => phaseFor(stage, deliveriesComplete) === phase;

/**
 * Adds days spent in each stored stage into days spent in each step. Installation is never stored, so its time is
 * counted in Ordering.
 */
export function daysByPhase(days: Record<string, number>): Partial<Record<Phase, number>> {
  const out: Partial<Record<Phase, number>> = {};
  for (const [stage, d] of Object.entries(days)) {
    if (!(storedStages as readonly string[]).includes(stage)) continue;
    const phase = phaseFor(stage);
    out[phase] = (out[phase] ?? 0) + d;
  }
  return out;
}

/**
 * The stored stage a template phase saves when it is set to stand for a step. A step can cover two stored stages
 * (Design is Concept and Selection), and each stage has one phase at most, so this keeps the phase's own stage when
 * it is already on the step, then tries the step's usual stage, then its other one. Null when every one is taken.
 */
export function stageForTemplatePhase(phase: Phase, used: ReadonlySet<string>, current: string | null): StoredStage | null {
  const covered = stagesForPhase[phase];
  if (stageForPhase[phase] === null) return null;
  if (current && (covered as string[]).includes(current)) return current as StoredStage;
  const preferred = [stageForPhase[phase]!, ...covered.filter((s) => s !== stageForPhase[phase])];
  return preferred.find((s) => !used.has(s)) ?? null;
}
