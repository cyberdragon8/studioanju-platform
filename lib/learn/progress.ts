import type { LessonModule, LessonStep } from "@/content/learn/types";

// How far someone has come in Learn. Pure, so the pages and the tests share it.

export type ProgressRecord = { stepId: string; completedVersion: number; completedAt: Date | string };

export type StepState = "todo" | "done" | "updated";

/** A step is done when finished at its current version, and updated when finished before it last changed. */
export function stepState(step: LessonStep, record: ProgressRecord | undefined): StepState {
  if (!record) return "todo";
  return record.completedVersion < step.version ? "updated" : "done";
}

export type ModuleState = "new" | "started" | "done" | "updated";

export type ModuleProgress = {
  done: number;
  total: number;
  /** Steps finished before their content changed. The 30 second refresher walks these. */
  updated: LessonStep[];
  state: ModuleState;
  /** Where to carry on: the first step not done, or the first step when all are done. */
  next: LessonStep;
  /** From 0 to 1. Updated steps count as done, since the person did learn them. */
  fraction: number;
};

export function byStep(records: ProgressRecord[]): Map<string, ProgressRecord> {
  return new Map(records.map((r) => [r.stepId, r]));
}

export function moduleProgress(module: LessonModule, records: Map<string, ProgressRecord>): ModuleProgress {
  const states = module.steps.map((s) => stepState(s, records.get(s.id)));
  const done = states.filter((s) => s === "done").length;
  const updated = module.steps.filter((_, i) => states[i] === "updated");
  const finished = done + updated.length;
  const total = module.steps.length;
  const state: ModuleState = updated.length ? "updated" : done === total ? "done" : finished > 0 ? "started" : "new";
  const next = module.steps.find((_, i) => states[i] === "todo") ?? updated[0] ?? module.steps[0];
  return { done, total, updated, state, next, fraction: total ? finished / total : 0 };
}

/** One person's overall progress across the modules they see. */
export function overallProgress(modules: LessonModule[], records: Map<string, ProgressRecord>) {
  const list = modules.map((m) => moduleProgress(m, records));
  const total = list.reduce((n, p) => n + p.total, 0);
  const finished = list.reduce((n, p) => n + p.done + p.updated.length, 0);
  return { modulesDone: list.filter((p) => p.state === "done").length, modules: modules.length, steps: finished, totalSteps: total, fraction: total ? finished / total : 0 };
}

export const moduleStateLabel: Record<ModuleState, string> = { new: "Not Started", started: "In Progress", done: "Done", updated: "Updated" };

/** Where a module card opens: the refresher when steps changed, otherwise the module. */
export function moduleHref(module: LessonModule, p: ModuleProgress): string {
  return p.state === "updated" ? `/learn/${module.id}/${p.updated[0].slug}?refresher=1` : `/learn/${module.id}`;
}

/** Several modules taken together, such as one area on the path. */
export function groupProgress(list: ModuleProgress[]): { done: number; total: number; fraction: number; state: ModuleState } {
  const total = list.reduce((n, p) => n + p.total, 0);
  const finished = list.reduce((n, p) => n + p.done + p.updated.length, 0);
  const state: ModuleState = list.some((p) => p.state === "updated") ? "updated" : list.length > 0 && list.every((p) => p.state === "done") ? "done" : finished > 0 ? "started" : "new";
  return { done: finished, total, fraction: total ? finished / total : 0, state };
}

const dayKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Australia/Brisbane" });
const dayNumber = (d: Date) => Math.round(Date.parse(`${dayKey.format(d)}T00:00:00Z`) / 86_400_000);

/**
 * When someone last finished a step, in whole days before today (Brisbane time), and their streak: how many days
 * in a row, ending today or yesterday, they finished at least one step.
 */
export function learnActivity(records: ProgressRecord[], now: Date = new Date()): { daysAgo: number | null; last: Date | null; streak: number } {
  if (records.length === 0) return { daysAgo: null, last: null, streak: 0 };
  const stamps = records.map((r) => new Date(r.completedAt)).filter((d) => !Number.isNaN(d.getTime()));
  if (stamps.length === 0) return { daysAgo: null, last: null, streak: 0 };
  const last = stamps.reduce((a, b) => (b > a ? b : a));
  const today = dayNumber(now);
  const days = new Set(stamps.map(dayNumber));
  const daysAgo = Math.max(0, today - dayNumber(last));
  let streak = 0;
  if (daysAgo <= 1) for (let d = today - daysAgo; days.has(d); d--) streak++;
  return { daysAgo, last, streak };
}
