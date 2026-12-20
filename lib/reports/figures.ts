import { splitGst } from "@/lib/pricing/money";
import type { PricingRule } from "@/lib/pricing/trade";
import { optionFigures, type SellPolicy } from "@/lib/selection/figures";
import { daysBetween, inRange, type DateRange } from "@/lib/finance/periods";
import { daysByPhase, phases, type Phase } from "@/lib/projects/steps";
import { stages } from "@/lib/validation/projects";

// The sums behind Reports and the dashboard. Pure, integer cents, unit tested in tests/reports.test.ts.
// Prices on selections include GST, like supplier prices. Money in reports is shown before GST, the same as the
// Finance page and each project's target margin.

const HOUR = 3_600_000;
const DAY = 86_400_000;

// ---------- Change against the previous period ----------

export type Delta = { current: number; previous: number; change: number; percent: number | null; direction: "up" | "down" | "same" };

// How a figure moved. percent is whole basis points of the previous figure (1250 = 12.5%), or null when there was
// nothing before to measure against.
export function delta(current: number, previous: number): Delta {
  const change = current - previous;
  return { current, previous, change, percent: previous === 0 ? null : Math.round((change * 10_000) / Math.abs(previous)), direction: change > 0 ? "up" : change < 0 ? "down" : "same" };
}

// "Up 12%", "Down 3 points", "Same", "Up from nothing". kind "points" is for figures that are themselves percentages.
export function deltaWords(d: Delta, kind: "percent" | "points" | "count" = "percent") {
  if (d.direction === "same") return "Same";
  const way = d.direction === "up" ? "Up" : "Down";
  if (kind === "points") {
    const points = Math.abs(d.change) / 100;
    return `${way} ${Number(points.toFixed(1))} ${points === 1 ? "point" : "points"}`;
  }
  if (kind === "count") return `${way} ${Math.abs(d.change)}`;
  if (d.percent == null) return `${way} from nothing`;
  const pct = Math.abs(d.percent) / 100;
  return `${way} ${pct >= 10 ? Math.round(pct) : Number(pct.toFixed(1))}%`;
}

// ---------- Selections, priced ----------

export type SelectedRow = {
  slotId: string;
  projectId: string;
  quantity: number;
  sellOverrideCents: number | null;
  chosenAt: Date;
  variantId: string;
  productId: string;
  productName: string;
  brand: string | null;
  category: string | null;
  supplierId: string;
  supplierName: string;
  supplierDiscountBps: number;
  retailCents: number | null;
  tradeCents: number | null;
  sellPolicy: string;
  sellAdjustBps: number;
};

export type PricedItem = Omit<SelectedRow, "supplierDiscountBps" | "tradeCents" | "sellPolicy" | "sellAdjustBps" | "sellOverrideCents"> & {
  // For one item, including GST. Null when the product has no price to work from.
  sellCents: number | null;
  costCents: number | null;
  marginExGstCents: number | null;
};

// Prices a selected product exactly as the project's schedule does: the project's client pricing, the item's own
// price when one is typed, and the supplier's trade price or discount rules.
export function priceSelection(row: SelectedRow, rules: (PricingRule & { supplierId: string })[]): PricedItem {
  const policy: SellPolicy = { policy: row.sellPolicy === "markup" || row.sellPolicy === "discount" ? row.sellPolicy : "retail", adjustBps: row.sellAdjustBps };
  const figures = optionFigures({
    retailCents: row.retailCents,
    tradeCents: row.tradeCents,
    brand: row.brand,
    category: row.category,
    supplierDiscountBps: row.supplierDiscountBps,
    rules: rules.filter((r) => r.supplierId === row.supplierId),
    policy,
    overrideCents: row.sellOverrideCents,
  });
  return {
    slotId: row.slotId,
    projectId: row.projectId,
    quantity: row.quantity,
    chosenAt: row.chosenAt,
    variantId: row.variantId,
    productId: row.productId,
    productName: row.productName,
    brand: row.brand,
    category: row.category,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    retailCents: row.retailCents,
    sellCents: figures.sellCents,
    costCents: figures.costCents,
    marginExGstCents: figures.marginExGstCents,
  };
}

export type GroupFigures = {
  key: string;
  label: string;
  // Items (one per schedule line) and the total quantity.
  lines: number;
  quantity: number;
  projects: number;
  costExGstCents: number;
  sellExGstCents: number;
  marginExGstCents: number;
  marginBps: number | null;
  // Trade discount achieved off retail, and what clients paid against retail, both over items with a retail price.
  discountBps: number | null;
  sellVsRetailBps: number | null;
};

const exGst = (cents: number) => splitGst(cents, true).exGst;

// Totals for groups of priced items: by supplier, category, brand or product. Items without a price are counted
// but add no money. Groups come back largest client sell first.
export function groupItems<T extends PricedItem>(items: T[], keyOf: (item: T) => { key: string; label: string } | null): GroupFigures[] {
  const groups = new Map<string, { label: string; lines: number; quantity: number; projects: Set<string>; cost: number; sell: number; margin: number; retail: number; retailCost: number; retailSell: number }>();
  for (const item of items) {
    const k = keyOf(item);
    if (!k) continue;
    const g = groups.get(k.key) ?? { label: k.label, lines: 0, quantity: 0, projects: new Set<string>(), cost: 0, sell: 0, margin: 0, retail: 0, retailCost: 0, retailSell: 0 };
    g.lines += 1;
    g.quantity += item.quantity;
    g.projects.add(item.projectId);
    if (item.sellCents != null && item.costCents != null && item.marginExGstCents != null) {
      g.cost += exGst(item.costCents) * item.quantity;
      g.sell += exGst(item.sellCents) * item.quantity;
      g.margin += item.marginExGstCents * item.quantity;
      if (item.retailCents) {
        g.retail += item.retailCents * item.quantity;
        g.retailCost += item.costCents * item.quantity;
        g.retailSell += item.sellCents * item.quantity;
      }
    }
    groups.set(k.key, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      label: g.label,
      lines: g.lines,
      quantity: g.quantity,
      projects: g.projects.size,
      costExGstCents: g.cost,
      sellExGstCents: g.sell,
      marginExGstCents: g.margin,
      marginBps: g.sell > 0 ? Math.round((g.margin * 10_000) / g.sell) : null,
      discountBps: g.retail > 0 ? Math.round(((g.retail - g.retailCost) * 10_000) / g.retail) : null,
      sellVsRetailBps: g.retail > 0 ? Math.round((g.retailSell * 10_000) / g.retail) : null,
    }))
    .sort((a, b) => b.sellExGstCents - a.sellExGstCents || b.quantity - a.quantity || a.label.localeCompare(b.label));
}

// Keeps the largest groups and folds the rest into one "Other" group, so a chart never needs more than a few bars.
export function foldGroups(groups: GroupFigures[], keep: number, label = "Other"): GroupFigures[] {
  if (groups.length <= keep) return groups;
  const rest = groups.slice(keep);
  const sum = (pick: (g: GroupFigures) => number) => rest.reduce((s, g) => s + pick(g), 0);
  const sell = sum((g) => g.sellExGstCents);
  const margin = sum((g) => g.marginExGstCents);
  return [
    ...groups.slice(0, keep),
    { key: "other", label, lines: sum((g) => g.lines), quantity: sum((g) => g.quantity), projects: 0, costExGstCents: sum((g) => g.costExGstCents), sellExGstCents: sell, marginExGstCents: margin, marginBps: sell > 0 ? Math.round((margin * 10_000) / sell) : null, discountBps: null, sellVsRetailBps: null },
  ];
}

// ---------- Stages ----------

const stageOrder = stages.map((s) => s.value as string);
export const stageIndex = (stage: string) => stageOrder.indexOf(stage);

export type StageChange = { at: Date; to: string; from?: string | null };

export type StageTime = {
  // Days spent in each stage, including the current one up to now. Fractions of a day are kept for averages.
  days: Record<string, number>;
  currentSince: Date;
  // False when the history does not explain how the project reached its current stage, so the current stage's
  // time is counted from the last change we know of.
  complete: boolean;
};

// Days a project spent in each stage, from when it was created and each recorded stage change. A project starts
// at Brief unless the first change says where it came from. Moving back to an earlier stage adds to that stage.
export function stageDurations(input: { createdAt: Date; currentStage: string; changes: StageChange[]; now: Date }): StageTime {
  const changes = [...input.changes].filter((c) => c.at >= input.createdAt).sort((a, b) => a.at.getTime() - b.at.getTime());
  const days: Record<string, number> = {};
  let stage = changes[0]?.from ?? "brief";
  let since = input.createdAt;
  for (const change of changes) {
    if (change.to === stage) continue;
    days[stage] = (days[stage] ?? 0) + Math.max(0, change.at.getTime() - since.getTime()) / DAY;
    stage = change.to;
    since = change.at;
  }
  const complete = stage === input.currentStage;
  if (!complete) stage = input.currentStage;
  days[stage] = (days[stage] ?? 0) + Math.max(0, input.now.getTime() - since.getTime()) / DAY;
  return { days, currentSince: since, complete };
}

// The average days spent in each stage, over the projects that have spent time in it.
export function averageStageDays(times: StageTime[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const stage of stageOrder) {
    const spent = times.map((t) => t.days[stage]).filter((d): d is number => d != null);
    out[stage] = spent.length ? spent.reduce((s, d) => s + d, 0) / spent.length : null;
  }
  return out;
}

/**
 * The steps a report shows time for: every step but Installation. Installation is never saved as a stage, so its
 * days are counted in Ordering.
 */
export const timedPhases = phases.filter((p) => p.key !== "installation");

/** Days a project spent at each step, adding up its stored stages (Concept and Selection both count as Design). */
export const phaseDays = (time: StageTime): Partial<Record<Phase, number>> => daysByPhase(time.days);

/** The average days spent at each step, over the projects that have spent time at it. */
export function averagePhaseDays(times: StageTime[]): Partial<Record<Phase, number | null>> {
  const each = times.map(phaseDays);
  const out: Partial<Record<Phase, number | null>> = {};
  for (const { key } of timedPhases) {
    const spent = each.map((d) => d[key]).filter((d): d is number => d != null);
    out[key] = spent.length ? spent.reduce((s, d) => s + d, 0) / spent.length : null;
  }
  return out;
}

export type TargetStatus = "complete" | "late" | "at_risk" | "on_track" | "no_target";
export const targetStatusLabels: Record<TargetStatus, string> = { complete: "Complete", late: "Late", at_risk: "At Risk", on_track: "On Track", no_target: "No Target Date" };

// Whether a project will make its target date. Late: the date has passed. At Risk: it is within 30 days and the
// project has not reached Ordering, or within 7 days and not complete. Otherwise On Track.
export function targetStatus(input: { stage: string; targetDate: string | null; today: string }): { status: TargetStatus; daysLeft: number | null } {
  if (input.stage === "complete") return { status: "complete", daysLeft: null };
  if (!input.targetDate) return { status: "no_target", daysLeft: null };
  const daysLeft = daysBetween(input.today, input.targetDate);
  if (daysLeft < 0) return { status: "late", daysLeft };
  if ((daysLeft <= 30 && stageIndex(input.stage) < stageIndex("ordering")) || daysLeft <= 7) return { status: "at_risk", daysLeft };
  return { status: "on_track", daysLeft };
}

// How many projects were running on a day: created by then and not yet complete.
export function activeOn(projects: { createdOn: string; completedOn: string | null }[], date: string) {
  return projects.filter((p) => p.createdOn <= date && (p.completedOn == null || p.completedOn > date)).length;
}

// ---------- Client decisions ----------

export type Turnaround = { toFirstViewHours: number | null; toDecisionHours: number | null };

// From the moment a presentation was shared: how long until a client first opened it, and until their first decision.
export function turnaround(input: { publishedAt: Date; opens: Date[]; decisions: Date[] }): Turnaround {
  const first = (dates: Date[]) => dates.filter((d) => d >= input.publishedAt).sort((a, b) => a.getTime() - b.getTime())[0];
  const view = first(input.opens);
  const decision = first(input.decisions);
  return {
    toFirstViewHours: view ? (view.getTime() - input.publishedAt.getTime()) / HOUR : null,
    toDecisionHours: decision ? (decision.getTime() - input.publishedAt.getTime()) / HOUR : null,
  };
}

export function average(values: (number | null | undefined)[]): number | null {
  const known = values.filter((v): v is number => v != null && Number.isFinite(v));
  return known.length ? known.reduce((s, v) => s + v, 0) / known.length : null;
}

// "Under an hour", "5 hours", "2.5 days". For turnaround times.
export function formatHours(hours: number | null) {
  if (hours == null) return "Not Yet";
  if (hours < 1) return "Under an hour";
  if (hours < 36) return `${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"}`;
  const days = hours / 24;
  return `${days >= 10 ? Math.round(days) : Number(days.toFixed(1))} days`;
}

// "3 days", "1 day", "Under a day".
export function formatDays(days: number | null) {
  if (days == null) return "None";
  if (days < 1) return "Under a day";
  const whole = Math.round(days);
  return `${whole} ${whole === 1 ? "day" : "days"}`;
}

// The latest decision on each item or section wins. Returns how many are approved and declined.
export function decisionCounts(decisions: { sectionId: string; slotId: string | null; decision: string; createdAt: Date }[]) {
  const latest = new Map<string, { decision: string; createdAt: Date }>();
  for (const d of decisions) {
    const key = `${d.sectionId}:${d.slotId ?? ""}`;
    const seen = latest.get(key);
    if (!seen || d.createdAt >= seen.createdAt) latest.set(key, d);
  }
  let approved = 0;
  let declined = 0;
  for (const d of latest.values()) {
    if (d.decision === "approved") approved += 1;
    else declined += 1;
  }
  return { approved, declined, approvalBps: approved + declined ? Math.round((approved * 10_000) / (approved + declined)) : null };
}

// ---------- Prices ----------

export type Snapshot = { variantId: string; retailCents: number | null; tradeCents: number | null; capturedAt: Date; capturedOn: string };
export type PriceChange = { variantId: string; on: string; wasRetailCents: number | null; nowRetailCents: number | null; wasTradeCents: number | null; nowTradeCents: number | null; changeBps: number | null };

// Each price change recorded in the range: a snapshot whose retail or trade price differs from the one before it.
// The change is measured on the trade price where both have one, otherwise on retail.
export function priceChanges(snapshots: Snapshot[], range: DateRange): PriceChange[] {
  const byVariant = new Map<string, Snapshot[]>();
  for (const s of snapshots) byVariant.set(s.variantId, [...(byVariant.get(s.variantId) ?? []), s]);
  const out: PriceChange[] = [];
  for (const [variantId, list] of byVariant) {
    const sorted = list.sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime());
    for (let i = 1; i < sorted.length; i++) {
      const was = sorted[i - 1];
      const now = sorted[i];
      if (!inRange(now.capturedOn, range)) continue;
      if (was.retailCents === now.retailCents && was.tradeCents === now.tradeCents) continue;
      const [a, b] = was.tradeCents != null && now.tradeCents != null ? [was.tradeCents, now.tradeCents] : [was.retailCents, now.retailCents];
      out.push({ variantId, on: now.capturedOn, wasRetailCents: was.retailCents, nowRetailCents: now.retailCents, wasTradeCents: was.tradeCents, nowTradeCents: now.tradeCents, changeBps: a && b != null ? Math.round(((b - a) * 10_000) / a) : null });
    }
  }
  return out.sort((a, b) => b.on.localeCompare(a.on) || a.variantId.localeCompare(b.variantId));
}

// ---------- Counting by month ----------

// How many dates fall in each month. Dates are YYYY-MM-DD.
export function countByMonth(dates: string[], months: DateRange[]): number[] {
  return months.map((m) => dates.filter((d) => inRange(d, m)).length);
}

// Sums an amount by month.
export function sumByMonth<T>(rows: T[], dateOf: (row: T) => string, amountOf: (row: T) => number, months: DateRange[]): number[] {
  return months.map((m) => rows.reduce((s, r) => (inRange(dateOf(r), m) ? s + amountOf(r) : s), 0));
}

// Basis points as a short percentage: 2537 is "25.4%".
export function percentText(bps: number | null) {
  if (bps == null) return "None Yet";
  return `${Number((bps / 100).toFixed(1))}%`;
}
