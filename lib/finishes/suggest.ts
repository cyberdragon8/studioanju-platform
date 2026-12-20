// The finish suggester: which finishes in the studio's library best suit where a finish is going and the project's
// style (its palette, materials and words, and what to avoid). Pure and safe in the browser, so the suggestions change
// as the designer types where it goes. With trends switched on for the project, the approved Trend Brief adds a small
// trend term (at most 10, 20 or 30 percent of each finish's own score); without it the order is exactly the same.

import { colourDistance, isHexColour } from "@/lib/trends/colour";
import { applyTrendTerm, finishTrendScore, trendChip, type TrendContext, type TrendScore } from "@/lib/trends/rules";
import type { FinishKind } from "./validation";

export type SuggestFinish = { id: string; kind: FinishKind; name: string; brand: string | null; code: string | null; colourHex: string | null; finish: string | null; tags: string[] };

/** What the project wants, from its style profile (the room's own, else the project's). */
export type FinishStyle = { palette: { hex: string; name: string }[]; materials: string[]; keywords: string[]; avoid: string[] };

export type FinishSuggestion<T extends SuggestFinish = SuggestFinish> = { finish: T; score: number; trend: { label: string; reason: string } | null };

/** The kinds of finish that usually go in a place, by words in "Where It Goes". */
const PLACES: { re: RegExp; kinds: FinishKind[] }[] = [
  { re: /splashback|wall tile|shower|bath|ensuite|niche/, kinds: ["tile", "stone"] },
  { re: /floor tile/, kinds: ["tile", "stone"] },
  { re: /floor|deck/, kinds: ["flooring", "timber", "tile", "stone"] },
  { re: /bench|vanity top|island top/, kinds: ["stone", "timber", "tile"] },
  { re: /joinery|cabinet|door|robe|shelv/, kinds: ["timber", "paint"] },
  { re: /curtain|blind|upholster|cushion|drape|sheer/, kinds: ["fabric"] },
  { re: /feature/, kinds: ["wallpaper", "paint", "tile", "timber"] },
  { re: /wall|ceiling|skirting|trim|architrave/, kinds: ["paint", "wallpaper"] },
];

/** How well a finish's kind suits the place, 0 to 1. Unknown places suit everything a little. */
export function placeFit(location: string | null | undefined, kind: FinishKind): number {
  const where = (location ?? "").toLowerCase().trim();
  if (!where) return 0.5;
  const place = PLACES.find((p) => p.re.test(where));
  if (!place) return 0.5;
  const at = place.kinds.indexOf(kind);
  return at === 0 ? 1 : at > 0 ? 0.85 : 0.15;
}

const wordsOf = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3));

/** A finish's own score for a place and a style, 0 to 1: kind for the place, then colour, then shared words. */
export function finishScore(f: SuggestFinish, location: string | null | undefined, style: FinishStyle | null): number {
  const place = placeFit(location, f.kind);
  const own = wordsOf([f.name, f.brand, f.finish, ...f.tags].filter(Boolean).join(" "));
  let colour = 0.4;
  let words = 0;
  let avoid = false;
  if (style) {
    if (isHexColour(f.colourHex) && style.palette.length) colour = Math.max(0, ...style.palette.map((p) => 1 - Math.min(1, colourDistance(f.colourHex, p.hex) / 40)));
    else if (style.palette.some((p) => [...wordsOf(p.name)].some((w) => own.has(w)))) colour = 0.7;
    const wanted = new Set([...style.materials, ...style.keywords].flatMap((w) => [...wordsOf(w)]));
    const shared = [...own].filter((w) => wanted.has(w)).length;
    words = Math.min(1, shared / 2);
    avoid = style.avoid.some((a) => [...wordsOf(a)].some((w) => own.has(w)));
  }
  const score = 0.5 * place + 0.35 * colour + 0.15 * words;
  return Math.round((avoid ? score * 0.5 : score) * 1000) / 1000;
}

const compare = (a: { id: string; score: number; name: string }, b: { id: string; score: number; name: string }) => b.score - a.score || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

/**
 * The best finishes for a place, best first, at most `limit`. `trend` is the approved brief when trends are on for
 * finishes on this project; null leaves the order exactly as it is without trends.
 */
export function suggestFinishes<T extends SuggestFinish>(library: T[], input: { location?: string | null; style: FinishStyle | null; trend?: TrendContext | null; limit?: number }): FinishSuggestion<T>[] {
  const base = library.map((f) => ({ id: f.id, name: f.name, score: finishScore(f, input.location, input.style), finish: f })).sort(compare);
  let ranked = base;
  let scores: Map<string, TrendScore> | null = null;
  if (input.trend?.themes.length) {
    scores = new Map(library.map((f) => [f.id, finishTrendScore(input.trend!.themes, f)]));
    ranked = applyTrendTerm(base, new Map([...scores].map(([id, s]) => [id, s.score])), input.trend.cap, compare);
  }
  return ranked.slice(0, input.limit ?? 4).map((r) => ({ finish: r.finish, score: r.score, trend: scores ? trendChip(scores.get(r.id)) : null }));
}
