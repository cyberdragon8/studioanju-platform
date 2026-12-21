// A trend source's fallback mark: its initials on a softly tinted square, worked out from its name alone, shown when
// the source has no stored logo (lib/trends/source-logo.ts). The Trends page never loads a picture from a
// publisher's site (no hot links, no referrer): a logo is served from our own storage.
// The same name always gets the same initials and tint, so a source looks the same in the Sources list and in a
// theme's Where It Comes From. Pure, so it is tested.

const SKIP = new Set(["the", "of", "and", "a", "an", "for"]);

/** Up to two letters for a source, such as "DF" for The Design Files or "B" for Belle. */
export function sourceInitials(name: string): string {
  const words = name
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/^\d+$/.test(w) && !SKIP.has(w.toLowerCase()));
  if (!words.length) return name.trim().charAt(0).toUpperCase() || "?";
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

// Calm hues around the studio's warm palette: clay, sand, olive, sage, teal, slate, dusk and plum.
const HUES = [30, 62, 100, 145, 185, 230, 270, 330] as const;

/** A steady hue for a source's tile, from its name, in OKLCH degrees. */
export function sourceHue(name: string): number {
  let hash = 0;
  for (const ch of name.trim().toLowerCase()) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return HUES[hash % HUES.length];
}

/** The distinct source names of a theme's evidence, in the order first cited. */
export function distinctSources(items: { source: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const i of items) {
    const name = i.source.trim();
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()];
}

/** The distinct sources of a theme's evidence, each with its id when known, in the order first cited. */
export function sourceRefs(items: { source: string; sourceId?: string | null }[]): { name: string; sourceId: string | null }[] {
  const seen = new Map<string, { name: string; sourceId: string | null }>();
  for (const i of items) {
    const name = i.source.trim();
    if (!name) continue;
    const key = i.sourceId || name.toLowerCase();
    const known = seen.get(key) ?? [...seen.values()].find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!known) seen.set(key, { name, sourceId: i.sourceId ?? null });
    else if (!known.sourceId && i.sourceId) known.sourceId = i.sourceId;
  }
  return [...seen.values()];
}
