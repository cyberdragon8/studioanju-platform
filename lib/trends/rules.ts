// The rules of Trends with no database or AI in sight, so every one is unit tested: who may use trends and when, which
// brief counts, how momentum is worked out from month to month, and how a theme nudges a product or a finish. Safe in
// the browser: the finish suggester runs these on the Finishes page.
//
// The one promise every function here keeps: with trends off, or no approved brief, the trend term is exactly zero and
// the order is exactly what it would have been. With trends on, the trend term is at most 10, 20 or 30 percent of a
// result's own score (Subtle, Balanced, Strong), and it only reorders what the brief, inspiration, fit, budget and
// filters already let through. It never adds anything.

import { colourFamily } from "@/lib/catalogue/profile";
import type { ProjectTrendMode, ThemeAttributes, TrendBriefStatus, TrendMomentum, TrendStrength, TrendThemeKind } from "@/lib/db/schema/trends";
import { colourDistance, isHexColour } from "./colour";

export const THEME_KINDS: TrendThemeKind[] = ["colour", "material", "finish", "form", "style", "mood"];
export const themeKindLabels: Record<TrendThemeKind, string> = { colour: "Colour", material: "Material", finish: "Finish", form: "Form", style: "Style", mood: "Mood" };
export const MOMENTA: TrendMomentum[] = ["rising", "steady", "fading"];
export const momentumLabels: Record<TrendMomentum, string> = { rising: "Rising", steady: "Steady", fading: "Fading" };
export const STRENGTHS: TrendStrength[] = ["subtle", "balanced", "strong"];
export const strengthLabels: Record<TrendStrength, string> = { subtle: "Subtle", balanced: "Balanced", strong: "Strong" };

/** The most the trend term may add, as a share of a result's own score. */
export const STRENGTH_CAP: Record<TrendStrength, number> = { subtle: 0.1, balanced: 0.2, strong: 0.3 };
export const MAX_TREND_CAP = 0.3;

/** How much a theme counts by its momentum. A fading theme still counts a little, unless the studio leaves it out. */
export const MOMENTUM_WEIGHT: Record<TrendMomentum, number> = { rising: 1, steady: 0.75, fading: 0.35 };

/**
 * Look vectors (openai/text-embedding-3-small) of related furniture and a theme sit about 0.3 to 0.6 apart in cosine
 * similarity. Below the floor counts as no likeness at all, and floor plus span counts as a full match.
 */
export const SIMILARITY_FLOOR = 0.3;
export const SIMILARITY_SPAN = 0.3;

/** A result shows the On Trend chip only when its trend score is at least this (out of 1). */
export const CHIP_AT = 0.35;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

// ----- Switches -----

export type TrendSettings = { collect: boolean; useProducts: boolean; useFinishes: boolean; strength: TrendStrength; excludeFading: boolean };

/** Every switch off, the strength Subtle. What a studio has until an admin changes something. */
export const DEFAULT_TREND_SETTINGS: TrendSettings = { collect: false, useProducts: false, useFinishes: false, strength: "subtle", excludeFading: false };

export type TrendUse = "products" | "finishes";

/**
 * Whether trends may nudge selection for a project. A project set to Off never uses them; set to On it always does
 * (only a studio admin can set that); otherwise it follows the studio's switch for products or finishes.
 */
export function trendUseFor(settings: TrendSettings | null | undefined, projectMode: ProjectTrendMode | null | undefined, use: TrendUse): boolean {
  if (projectMode === "off") return false;
  if (projectMode === "on") return true;
  const s = settings ?? DEFAULT_TREND_SETTINGS;
  return use === "products" ? s.useProducts : s.useFinishes;
}

/** The cap for a strength, never above the most allowed. */
export const capFor = (strength: TrendStrength | null | undefined) => Math.min(MAX_TREND_CAP, STRENGTH_CAP[strength ?? "subtle"] ?? STRENGTH_CAP.subtle);

// ----- Which brief counts -----

type BriefLike = { status: TrendBriefStatus; month: string; approvedAt: Date | null; createdAt: Date };

/** Only the latest approved brief may influence selection. Drafts, failed briefs and briefs being made never do. */
export function activeBrief<T extends BriefLike>(briefs: T[]): T | null {
  const approved = briefs.filter((b) => b.status === "approved" && b.approvedAt);
  approved.sort((a, b) => b.month.localeCompare(a.month) || (b.approvedAt?.getTime() ?? 0) - (a.approvedAt?.getTime() ?? 0) || b.createdAt.getTime() - a.createdAt.getTime());
  return approved[0] ?? null;
}

/** A brief's themes can be changed only while it is a draft. */
export const canEditBrief = (status: TrendBriefStatus) => status === "draft";
export const canApproveBrief = (status: TrendBriefStatus, themeCount: number) => status === "draft" && themeCount > 0;

// ----- Momentum -----

export type ThemeSnapshot = { name: string; kind: TrendThemeKind; strength: number; embedding?: number[] | null };

const STOP = new Set(["and", "the", "with", "of", "a", "an", "in", "for", "on", "to"]);
const stem = (w: string) => (w.length > 4 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

/** A theme's name as a key, so "Warm Clay Neutrals" and "warm clay neutral" are the same theme. */
export const themeKey = (name: string) =>
  [...new Set(name.toLowerCase().replace(/colou?r/g, "colour").split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem))].sort().join(" ");

const cosine = (a: number[], b: number[]) => {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return x && y ? dot / Math.sqrt(x * y) : 0;
};

/** Whether two themes are the same idea: the same name key, nearly the same vector, or most of the same words. */
export function sameTheme(a: ThemeSnapshot, b: ThemeSnapshot): boolean {
  const ka = themeKey(a.name);
  const kb = themeKey(b.name);
  if (ka && ka === kb) return true;
  if (a.kind !== b.kind) return false;
  if (a.embedding?.length && b.embedding?.length && cosine(a.embedding, b.embedding) >= 0.9) return true;
  const wa = new Set(ka.split(" ").filter(Boolean));
  const wb = new Set(kb.split(" ").filter(Boolean));
  if (!wa.size || !wb.size) return false;
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / new Set([...wa, ...wb]).size >= 0.6;
}

/** A change in strength of at least this, from the last brief the theme was in, is Rising or Fading. */
export const MOMENTUM_STEP = 0.12;

/**
 * A theme's momentum against earlier briefs, newest first (up to three are read):
 * - no earlier briefs at all: Steady, since there is nothing to compare with;
 * - not in any earlier brief: Rising, it is new;
 * - stronger than the last time it appeared by MOMENTUM_STEP or more: Rising; weaker by as much: Fading;
 * - in each of the last briefs and weaker every time, even by a little: Fading;
 * - otherwise Steady.
 */
export function momentumOf(current: ThemeSnapshot, history: ThemeSnapshot[][]): TrendMomentum {
  const recent = history.slice(0, 3);
  if (!recent.length) return "steady";
  const matches = recent.map((brief) => brief.find((t) => sameTheme(current, t)) ?? null);
  const seen = matches.filter((m): m is ThemeSnapshot => m !== null);
  if (!seen.length) return "rising";
  const delta = current.strength - seen[0].strength;
  if (delta >= MOMENTUM_STEP) return "rising";
  if (delta <= -MOMENTUM_STEP) return "fading";
  if (matches.length >= 2 && seen.length === matches.length) {
    const strengths = [current.strength, ...seen.map((m) => m.strength)];
    if (strengths.every((s, i) => i === 0 || strengths[i - 1] < s)) return "fading";
  }
  return "steady";
}

/**
 * How strongly the evidence shows a theme, 0 to 1: half from how many feed items mention it (8 percent of the month's
 * items, or three, counts as full), three tenths from the studio's own signals, and a fifth from the brief's confidence.
 */
export function themeStrength(input: { feedItems: number; totalFeedItems: number; firstParty: number; firstPartyTotal: number; confidence: number }): number {
  const feed = input.totalFeedItems > 0 ? clamp01(input.feedItems / Math.max(3, input.totalFeedItems * 0.08)) : 0;
  const party = input.firstPartyTotal > 0 ? clamp01(input.firstParty / Math.max(3, input.firstPartyTotal * 0.15)) : 0;
  return Math.round((0.5 * feed + 0.3 * party + 0.2 * clamp01(input.confidence)) * 100) / 100;
}

// ----- Scoring -----

export type ScoringTheme = {
  id: string;
  name: string;
  kind: TrendThemeKind;
  momentum: TrendMomentum;
  confidence: number;
  colourHex: string | null;
  attributes: ThemeAttributes;
};

/** What selection needs to know to use trends: the approved brief's themes and the cap. Null means trends are off. */
export type TrendContext = { briefId: string; strength: TrendStrength; cap: number; themes: ScoringTheme[] };

/** The themes that count: all of them, or all but the fading ones when the studio leaves those out. */
export const themesInUse = <T extends { momentum: TrendMomentum }>(themes: T[], excludeFading: boolean): T[] => (excludeFading ? themes.filter((t) => t.momentum !== "fading") : themes);

/**
 * What selection gets for one project and one use, or null, which means trends play no part at all: the tables are
 * not there yet, there is no approved brief, the switch is off for the studio or the project, or no theme is left.
 */
export function buildTrendContext(input: { ready: boolean; settings: TrendSettings | null; projectMode: ProjectTrendMode | null; use: TrendUse; brief: { id: string } | null; themes: ScoringTheme[] }): TrendContext | null {
  if (!input.ready || !input.brief) return null;
  if (!trendUseFor(input.settings, input.projectMode, input.use)) return null;
  const themes = themesInUse(input.themes, input.settings?.excludeFading ?? false);
  if (!themes.length) return null;
  const strength = input.settings?.strength ?? "subtle";
  return { briefId: input.brief.id, strength, cap: capFor(strength), themes };
}

const hasWord = (text: string, word: string) => {
  const w = word.trim().toLowerCase();
  if (w.length < 3) return false;
  return new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text);
};

/** What a product brings to the trend score: its words, colour families and styles, and its likeness to each theme. */
export type TrendCandidate = { text: string; colourFamilies: string[]; styles: string[]; similarity?: Record<string, number> };

/** How well a product fits one theme, 0 to 1, before momentum and confidence. */
export function themeFit(theme: ScoringTheme, c: TrendCandidate): number {
  const a = theme.attributes;
  const text = c.text.toLowerCase();
  const material = a.materials.some((m) => hasWord(text, m));
  const colour = a.colourFamilies.some((f) => c.colourFamilies.includes(f.toLowerCase()));
  const style = a.styles.some((s) => c.styles.includes(s.toLowerCase()));
  const word = a.words.some((w) => hasWord(text, w));
  const attributes = Math.min(1, (material ? 0.5 : 0) + (colour ? 0.4 : 0) + (style ? 0.4 : 0) + (word ? 0.3 : 0));
  const sim = c.similarity?.[theme.id];
  if (typeof sim !== "number" || !Number.isFinite(sim)) return attributes * 0.8;
  return 0.6 * clamp01((sim - SIMILARITY_FLOOR) / SIMILARITY_SPAN) + 0.4 * attributes;
}

/** A theme's weight: its momentum, and half its confidence. */
const themeWeight = (t: ScoringTheme) => MOMENTUM_WEIGHT[t.momentum] * (0.5 + 0.5 * clamp01(t.confidence));

export type TrendScore = { score: number; theme: ScoringTheme | null };

/** A product's trend score, 0 to 1: its best theme, weighted by momentum and confidence. */
export function trendScore(themes: ScoringTheme[], c: TrendCandidate): TrendScore {
  let best: TrendScore = { score: 0, theme: null };
  for (const t of themes) {
    const score = clamp01(themeFit(t, c) * themeWeight(t));
    if (score > best.score) best = { score, theme: t };
  }
  return best;
}

/** A finish as the suggester sees it. */
export type FinishLike = { name: string; brand?: string | null; kind: string; colourHex: string | null; finish?: string | null; tags?: string[] };

const finishText = (f: FinishLike) => [f.name, f.brand, f.kind, f.finish, ...(f.tags ?? [])].filter(Boolean).join(" ").toLowerCase();

/**
 * How well a finish fits one theme, 0 to 1. Finishes have no profile vector, so colour stands in for likeness: the
 * nearer the finish's colour to the theme's (delta E under 35), the better, or the same colour family; and any of the
 * theme's materials or words in the finish's name, sheen or tags.
 */
export function finishThemeFit(theme: ScoringTheme, f: FinishLike): number {
  const a = theme.attributes;
  let colour = 0;
  if (theme.colourHex && isHexColour(f.colourHex)) colour = clamp01(1 - colourDistance(theme.colourHex, f.colourHex) / 35);
  if (!colour && isHexColour(f.colourHex) && a.colourFamilies.length) colour = a.colourFamilies.includes(colourFamily(f.colourHex)) ? 0.6 : 0;
  const text = finishText(f);
  const words = [...a.materials, ...a.words].some((w) => hasWord(text, w)) ? 1 : 0;
  return Math.max(colour, words);
}

export function finishTrendScore(themes: ScoringTheme[], f: FinishLike): TrendScore {
  let best: TrendScore = { score: 0, theme: null };
  for (const t of themes) {
    const score = clamp01(finishThemeFit(t, f) * themeWeight(t));
    if (score > best.score) best = { score, theme: t };
  }
  return best;
}

/**
 * The trend term for one result: at most `cap` of its own score. Zero when the cap or the trend score is zero, so a
 * result that scored nothing on the brief, inspiration and fit can never be lifted by a trend.
 */
export const trendTerm = (base: number, trend: number, cap: number) => (Number.isFinite(base) && base > 0 ? Math.min(MAX_TREND_CAP, Math.max(0, cap)) * clamp01(trend) * base : 0);

/**
 * Adds the trend term to ranked results and puts them back in order with the caller's own comparison. With no scores
 * or no cap the same array comes back untouched, so with trends off the order is exactly as before.
 */
export function applyTrendTerm<T extends { id: string; score: number }>(ranked: T[], scores: Map<string, number> | null | undefined, cap: number, compare: (a: T, b: T) => number): T[] {
  if (!scores || !scores.size || !(cap > 0)) return ranked;
  return ranked
    .map((r) => {
      const term = trendTerm(r.score, scores.get(r.id) ?? 0, cap);
      return term > 0 ? { ...r, score: r.score + term } : r;
    })
    .sort(compare);
}

/** The words on an On Trend chip, such as "On trend: warm clay neutrals, rising". Studio screens only. */
export const trendReason = (theme: Pick<ScoringTheme, "name" | "momentum">) => `On trend: ${theme.name.trim().toLowerCase()}, ${theme.momentum}`;

/** The chip for a trend score, or null when it is too small to mention. */
export const trendChip = (s: TrendScore | null | undefined): { label: string; reason: string } | null => (s?.theme && s.score >= CHIP_AT ? { label: "On Trend", reason: trendReason(s.theme) } : null);

// ----- Months, in Brisbane -----

export const brisbaneDay = (moment: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(moment);
/** The first day of the month a moment falls in, in Brisbane, as YYYY-MM-01. */
export const monthOf = (moment: Date) => `${brisbaneDay(moment).slice(0, 7)}-01`;
/** Whether it is the first of the month in Brisbane. The monthly job runs then. */
export const isFirstOfMonthInBrisbane = (moment: Date) => brisbaneDay(moment).endsWith("-01");
export const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, 1)).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
};

/** A 0 to 100 fit score with the trend term added, at most `cap` of the score itself and never above 100. */
export const nudgeFit = (fit: number, trend: number, cap: number) => Math.min(100, Math.round(fit + trendTerm(fit, trend, cap)));

/** A short studio note on how many picks lean to the brief, such as "2 picks lean to this month's trends: oak (rising)." */
export function picksTrendNote(chips: ({ reason: string } | null)[]): string | null {
  const leaning = chips.filter((c): c is { reason: string } => c !== null);
  if (!leaning.length) return null;
  const example = leaning[0].reason.replace(/^On trend: /, "");
  return `${leaning.length === 1 ? "One pick leans" : `${leaning.length} picks lean`} to this month's trends, such as ${example}.`;
}
