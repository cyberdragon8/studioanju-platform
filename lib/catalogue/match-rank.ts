// The pure parts of the product matcher (lib/catalogue/match.ts): blending several ranked lists into one with
// reciprocal rank fusion, and the short reason shown beside each match. Nothing here touches the database or AI.

import type { ImageAnalysis } from "@/lib/db/schema/inspiration";
import type { ProductProfile } from "./profile";

/** The ways a product can be found: by its picture, by its description's meaning, and by the words themselves. */
export const SIGNALS = ["image", "text", "keyword"] as const;
export type Signal = (typeof SIGNALS)[number];

export type RankedList = { signal: Signal; ids: string[] };

/**
 * The fusion constant. Larger values flatten the difference between first and tenth place. 60 is the value from the
 * original paper and works well when lists are a few hundred long.
 */
export const RRF_K = 60;

/**
 * How much each list counts. A picture to picture match is the strongest sign two things look alike: on the 20 case
 * eval (scripts/eval-product-matching.ts) pictures at 2 gave the same hit rate as at 1.2 and a slightly better mean
 * reciprocal rank (0.85 against 0.83). Descriptions stay in the blend because real inspiration rarely shows the
 * exact product, where the description carries more of the match.
 */
export const DEFAULT_WEIGHTS: Record<Signal, number> = { image: 2, text: 1, keyword: 0.5 };

export type Fused = { id: string; score: number; ranks: Partial<Record<Signal, number>> };

/**
 * Reciprocal rank fusion: each product scores the sum over the lists it is in of weight / (k + rank), rank counted
 * from 1. A product near the top of two lists beats one at the top of only one. `boost` multiplies a product's score,
 * for small nudges such as the same kind of piece. Ties go to the better single rank, then the id, so paging is stable.
 */
export function fuseRanks(lists: RankedList[], opts: { weights?: Partial<Record<Signal, number>>; k?: number; boost?: (id: string) => number } = {}): Fused[] {
  const k = opts.k ?? RRF_K;
  const weights = { ...DEFAULT_WEIGHTS, ...opts.weights };
  const out = new Map<string, Fused>();
  for (const list of lists) {
    const w = weights[list.signal];
    if (!w) continue;
    const seen = new Set<string>();
    list.ids.forEach((id, i) => {
      if (seen.has(id)) return;
      seen.add(id);
      const entry = out.get(id) ?? { id, score: 0, ranks: {} };
      entry.score += w / (k + i + 1);
      entry.ranks[list.signal] = i + 1;
      out.set(id, entry);
    });
  }
  const fused = [...out.values()].map((f) => ({ ...f, score: f.score * (opts.boost?.(f.id) ?? 1) }));
  return fused.sort(compareFused);
}

/** The order of fused results: higher score first, then the better single rank, then the id, so paging is stable. */
export function compareFused(a: Fused, b: Fused): number {
  const best = (f: Fused) => Math.min(...Object.values(f.ranks));
  return b.score - a.score || best(a) - best(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The average of several vectors, scaled to length one. Null for none. */
export function averageVector(vectors: number[][]): number[] | null {
  const usable = vectors.filter((v) => v.length && v.length === vectors[0].length);
  if (!usable.length) return null;
  const sum = new Array<number>(usable[0].length).fill(0);
  for (const v of usable) {
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < sum.length; i++) sum[i] += v[i] / norm;
  }
  let length = 0;
  for (const x of sum) length += x * x;
  length = Math.sqrt(length) || 1;
  return sum.map((x) => x / length);
}

export const cosineSimilarity = (a: number[], b: number[]) => {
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

// ----- Reasons -----

/** What a reason is read from, for a product, a photo or an inspiration image. */
export type MatchTraits = {
  productType: string | null;
  /** Every word known about its look, lower case: materials, colours, shape, base, style, description. */
  text: string;
  colourFamilies: string[];
  styles: string[];
};

/**
 * The features a reason can name, in the order they are worth mentioning: what it is made of first, then its shape
 * and base, then finer details. Each is found by a pattern over everything known about both sides.
 */
const FEATURES: { name: string; re: RegExp }[] = [
  { name: "boucle", re: /\bboucl[eé]\b/ },
  { name: "velvet", re: /\bvelvet\b/ },
  { name: "linen", re: /\blinen\b/ },
  { name: "leather", re: /\bleather\b/ },
  { name: "rattan", re: /\b(rattan|cane|wicker)\b/ },
  { name: "travertine", re: /\btravertine\b/ },
  { name: "marble", re: /\bmarble\b/ },
  { name: "terrazzo", re: /\bterrazzo\b/ },
  { name: "concrete", re: /\bconcrete\b/ },
  { name: "walnut", re: /\bwalnut\b/ },
  { name: "oak", re: /\boak\b/ },
  { name: "ash", re: /\bash\b/ },
  { name: "teak", re: /\bteak\b/ },
  { name: "brass", re: /\bbrass\b/ },
  { name: "chrome", re: /\bchrome\b/ },
  { name: "glass", re: /\bglass\b/ },
  { name: "ceramic", re: /\b(ceramic|stoneware)\b/ },
  { name: "jute", re: /\bjute\b/ },
  { name: "wool", re: /\bwool\b/ },
  { name: "curved arms", re: /\bcurved arms?\b/ },
  { name: "curved lines", re: /\b(curved|curvy|rounded|sculptural curves?)\b/ },
  { name: "channel tufting", re: /\bchannel(led)?[ -]tuft/ },
  { name: "tufting", re: /\btuft(ed|ing)\b/ },
  { name: "tapered legs", re: /\btapered (timber |wooden |metal )?legs?\b/ },
  { name: "hairpin legs", re: /\bhairpin legs?\b/ },
  { name: "pedestal base", re: /\bpedestal\b/ },
  { name: "plinth base", re: /\bplinth\b/ },
  { name: "sled base", re: /\bsled base\b/ },
  { name: "waterfall edge", re: /\bwaterfall\b/ },
  { name: "low profile", re: /\b(low slung|low profile|low[- ]set)\b/ },
  { name: "fluting", re: /\b(fluted|fluting|reeded)\b/ },
  { name: "slatted detail", re: /\bslatted\b/ },
  { name: "scalloped edge", re: /\bscallop(ed)?\b/ },
  { name: "arched form", re: /\barch(ed)?\b/ },
  { name: "round form", re: /\b(round|circular)\b/ },
  { name: "oval form", re: /\boval\b/ },
  { name: "drum shape", re: /\bdrum\b/ },
  { name: "globe shape", re: /\bglobe\b/ },
  { name: "wingback", re: /\bwing ?back\b/ },
  { name: "modular form", re: /\bmodular\b/ },
];

const featuresOf = (text: string) => FEATURES.filter((f) => f.re.test(text)).map((f) => f.name);

/** Traits of a profiled product. */
export function traitsFromProfile(p: ProductProfile, name = ""): MatchTraits {
  const text = [
    name,
    p.subType,
    p.summary,
    p.primaryMaterial,
    ...p.secondaryMaterials,
    ...p.finishes,
    p.upholstery?.fabric,
    p.upholstery?.texture,
    p.base,
    p.shape,
    ...p.silhouette,
    ...p.palette.map((c) => c.name),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return { productType: p.productType, text, colourFamilies: [...new Set(p.palette.map((c) => c.family))], styles: p.styles.map((s) => s.tag) };
}

/** Colour words designers and suppliers use, by family, for traits read from words rather than a palette. */
const FAMILY_WORDS: [string, RegExp][] = [
  ["white", /\b(white|snow|chalk)\b/],
  ["cream", /\b(cream|ivory|off[- ]white|vanilla|bone)\b/],
  ["beige", /\b(beige|oat|oatmeal|sand|natural|stone|taupe|linen|latte|biscuit|flax)\b/],
  ["brown", /\b(brown|walnut|chocolate|tan|cognac|caramel|espresso|tobacco|chestnut)\b/],
  ["black", /\b(black|ebony|onyx|jet)\b/],
  ["grey", /\b(grey|gray|charcoal|slate|ash grey|graphite|pewter grey)\b/],
  ["green", /\b(green|sage|olive|forest|moss|eucalypt|emerald)\b/],
  ["blue", /\b(blue|navy|denim|indigo|teal|sky)\b/],
  ["orange", /\b(orange|terracotta|rust|burnt orange|clay|ochre)\b/],
  ["red", /\b(red|burgundy|oxblood|wine|cherry)\b/],
  ["pink", /\b(pink|blush|rose|dusty rose|peach)\b/],
  ["yellow", /\b(yellow|mustard|butter|gold(en)? yellow)\b/],
  ["metallic", /\b(brass|gold|bronze|copper|chrome|silver|nickel)\b/],
];

/** The colour families named in some words, such as "oatmeal linen" (beige). */
export const familiesFromWords = (text: string) => FAMILY_WORDS.filter(([, re]) => re.test(text.toLowerCase())).map(([family]) => family);

/** Traits from the look fields every described product has, for products not yet profiled. */
export function traitsFromLook(p: { name?: string | null; productType: string | null; colour: string | null; materials: string | null; styleTags: string[] | null; lookDescription: string | null }): MatchTraits {
  const text = [p.name, p.colour, p.materials, p.lookDescription, ...(p.styleTags ?? [])].filter(Boolean).join(" ").toLowerCase();
  return { productType: p.productType, text, colourFamilies: familiesFromWords(p.colour ?? ""), styles: (p.styleTags ?? []).map((t) => t.toLowerCase()) };
}

/** Traits of an inspiration image or photo, from its analysis. */
export function traitsFromAnalysis(a: Pick<ImageAnalysis, "description" | "styleTags" | "palette" | "materials">, families?: string[]): MatchTraits {
  const text = [a.description, ...a.materials, ...a.palette.map((c) => c.name)].join(" ").toLowerCase();
  return { productType: null, text, colourFamilies: families ?? familiesFromWords(a.palette.map((c) => c.name).join(" ")), styles: a.styleTags.map((t) => t.toLowerCase()) };
}

/**
 * One short line saying why a product matches, such as "Same boucle and curved arms". Read from what is already
 * known about both sides; no AI is called per result. Falls back to which signal found it.
 */
export function matchReason(source: MatchTraits | null, candidate: MatchTraits, ranks: Partial<Record<Signal, number>>): string {
  if (source) {
    const theirs = new Set(featuresOf(candidate.text));
    let shared = featuresOf(source.text).filter((f) => theirs.has(f));
    // "Curved arms" already says curved.
    if (shared.includes("curved arms")) shared = shared.filter((f) => f !== "curved lines");
    if (shared.includes("channel tufting")) shared = shared.filter((f) => f !== "tufting");
    const colour = source.colourFamilies.find((c) => candidate.colourFamilies.includes(c) && c !== "multi");
    const style = source.styles.find((s) => candidate.styles.includes(s));
    const parts = [...shared.slice(0, 2)];
    if (parts.length < 2 && colour) parts.push(`${colour} tones`);
    if (parts.length < 2 && style) parts.push(`${style} style`);
    if (parts.length) return `Same ${parts.join(" and ")}`;
  }
  if (ranks.image && ranks.image <= 10) return "Very close to the picture in shape and colour";
  if (ranks.image) return "Close to the picture in shape and colour";
  if (ranks.text) return "A similar look and feel";
  return "Matches the words";
}

// ----- Limits -----

/**
 * The price cap and longest side a match must keep to: the lower of a budget and a price filter, and the longest
 * wall of the room. Null where there is no limit.
 */
export function matchLimits(input: { maxCents?: number | null; budgetCents?: number | null; room?: { lengthMm: number | null; widthMm: number | null } | null }): { maxCents: number | null; longestMm: number | null } {
  const caps = [input.maxCents, input.budgetCents].filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
  const longest = input.room ? Math.max(input.room.lengthMm ?? 0, input.room.widthMm ?? 0) : 0;
  return { maxCents: caps.length ? Math.min(...caps) : null, longestMm: longest > 0 ? longest : null };
}
