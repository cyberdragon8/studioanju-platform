// Which approved themes a scheme leans to, and the studio note that says so. Pure, so it is tested; saved by
// lib/trends/schemes.ts.

import { colourDistance } from "./colour";
import { MOMENTUM_WEIGHT, SIMILARITY_FLOOR, SIMILARITY_SPAN, type ScoringTheme } from "./rules";

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

/** The one or two themes a direction leans to, best first. Pure apart from the likeness given. */
export function schemeThemes(themes: ScoringTheme[], direction: { palette: { hex: string }[]; materials: string[]; similarity: Record<string, number> }, max = 2) {
  const materials = direction.materials.join(" ").toLowerCase();
  return themes
    .map((t) => {
      const sim = direction.similarity[t.id];
      const likeness = typeof sim === "number" ? clamp01((sim - SIMILARITY_FLOOR) / SIMILARITY_SPAN) : 0;
      const colour = t.colourHex ? Math.max(0, ...direction.palette.map((p) => clamp01(1 - colourDistance(t.colourHex, p.hex) / 30))) : 0;
      const material = [...t.attributes.materials, ...t.attributes.words].some((w) => w.length >= 3 && materials.includes(w.toLowerCase())) ? 1 : 0;
      return { theme: t, score: (0.6 * likeness + 0.4 * Math.max(colour, material)) * MOMENTUM_WEIGHT[t.momentum] };
    })
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.theme);
}

export const schemeNoteText = (themes: Pick<ScoringTheme, "name" | "momentum">[]) =>
  themes.length ? `Leans to this month's trends: ${themes.map((t) => `${t.name.toLowerCase()} (${t.momentum})`).join(" and ")}.` : null;
