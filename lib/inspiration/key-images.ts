import type { ImageAnalysis, StyleProfileContent } from "@/lib/db/schema";

// Key images: inspiration pictures a designer marks with Add to Style Profile. Each one adds its colours, materials
// and style words to the style profile of its room (or of the whole project) for the designer to review, and
// remembers what it added, so removing it takes away only those words and colours, never the designer's own.
// Pure, so it can be tested.

/** The most of each the style profile form accepts (lib/validation/inspiration.ts). */
export const PROFILE_LIMITS = { palette: 8, keywords: 10, materials: 14 } as const;

export type KeyImage = NonNullable<StyleProfileContent["keyImages"]>[number];

const empty: StyleProfileContent = { summary: "", keywords: [], palette: [], materials: [], avoid: [] };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const has = (list: string[], word: string) => list.some((w) => same(w, word));

/** Whether the picture is a key image of this profile. */
export const isKeyImage = (content: StyleProfileContent | null | undefined, itemId: string) => Boolean(content?.keyImages?.some((k) => k.itemId === itemId));

/** Adds a picture's colours, materials and style words to a profile, within the form's limits, and marks it as a key image. */
export function addKeyImage(content: StyleProfileContent | null, itemId: string, analysis: ImageAnalysis | null): StyleProfileContent {
  const base = content ?? empty;
  if (isKeyImage(base, itemId)) return base;
  const keywords = [...base.keywords];
  const materials = [...base.materials];
  const palette = [...base.palette];
  const added: KeyImage = { itemId, keywords: [], materials: [], palette: [] };
  for (const word of analysis?.styleTags ?? []) {
    if (keywords.length >= PROFILE_LIMITS.keywords) break;
    if (word.trim() && !has(keywords, word)) {
      keywords.push(word.trim());
      added.keywords.push(word.trim());
    }
  }
  for (const word of analysis?.materials ?? []) {
    if (materials.length >= PROFILE_LIMITS.materials) break;
    if (word.trim() && !has(materials, word)) {
      materials.push(word.trim());
      added.materials.push(word.trim());
    }
  }
  for (const colour of analysis?.palette ?? []) {
    if (palette.length >= PROFILE_LIMITS.palette) break;
    const hex = colour.hex.toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex) && !palette.some((c) => c.hex.toLowerCase() === hex)) {
      palette.push({ hex, name: colour.name });
      added.palette.push(hex);
    }
  }
  return { ...base, keywords, materials, palette, keyImages: [...(base.keyImages ?? []), added] };
}

/** Takes a key image off a profile, with the words and colours it added that are still there. */
export function removeKeyImage(content: StyleProfileContent, itemId: string): StyleProfileContent {
  const key = content.keyImages?.find((k) => k.itemId === itemId);
  if (!key) return content;
  return {
    ...content,
    keywords: content.keywords.filter((w) => !has(key.keywords, w)),
    materials: content.materials.filter((w) => !has(key.materials, w)),
    palette: content.palette.filter((c) => !key.palette.includes(c.hex.toLowerCase())),
    keyImages: content.keyImages!.filter((k) => k.itemId !== itemId),
  };
}
