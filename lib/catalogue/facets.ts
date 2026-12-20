import { formatMoney, parseMoney } from "@/lib/pricing/money";

// The catalogue's Colour, Material and Price filters as choices rather than typed text. Shared by the filter bar
// (labels, swatches, the address) and the server (each choice's words, matched against the supplier's colour and
// materials text). No database work here, so tests and the browser can use it.
//
// In the address a filter holds a comma separated list: colour=grey,ivory-cream,sea foam. A value that is the key of
// a known choice matches that choice's words. Anything else is a custom value, matched as plain text like before.

/** A choice: its key in the address, its label, and the words that find it in the supplier's text. */
export type FacetOption = { key: string; label: string; words: readonly string[] };
export type ColourOption = FacetOption & { swatch: string };
export type MaterialGroup = { label: string; options: readonly FacetOption[] };

export const COLOUR_FAMILIES: readonly ColourOption[] = [
  { key: "white", label: "White", swatch: "#ffffff", words: ["white", "snow", "chalk", "alabaster"] },
  { key: "ivory-cream", label: "Ivory and Cream", swatch: "#f3ecdc", words: ["ivory", "cream", "off[- ]?white", "ecru", "vanilla", "bone", "parchment"] },
  { key: "beige-sand", label: "Beige and Sand", swatch: "#dccbb0", words: ["beige", "sand", "oatmeal", "stone", "flax", "linen", "wheat", "biscuit", "nude"] },
  { key: "taupe", label: "Taupe", swatch: "#a39382", words: ["taupe", "mushroom", "greige", "putty", "fawn"] },
  { key: "grey", label: "Grey", swatch: "#a7a9ab", words: ["grey", "gray", "slate", "smoke", "dove", "concrete", "cement"] },
  { key: "charcoal", label: "Charcoal", swatch: "#45474a", words: ["charcoal", "graphite", "gunmetal", "anthracite", "dark gr[ae]y"] },
  { key: "black", label: "Black", swatch: "#151515", words: ["black", "ebony", "jet", "onyx", "ink"] },
  { key: "brown-tan", label: "Brown and Tan", swatch: "#8a5a3b", words: ["brown", "tan", "caramel", "cognac", "chocolate", "espresso", "mocha", "coffee", "camel", "chestnut", "tobacco", "toffee", "saddle", "umber"] },
  { key: "timber-natural", label: "Timber Natural", swatch: "#c39a6b", words: ["oak", "walnut", "teak", "timber", "wood", "wooden", "honey", "maple", "birch", "pine", "acacia", "elm", "bamboo", "rattan", "cane"] },
  { key: "green", label: "Green", swatch: "#4f6b45", words: ["green", "olive", "moss", "forest", "emerald", "khaki", "jade", "lime"] },
  { key: "sage", label: "Sage", swatch: "#a3b09a", words: ["sage", "eucalyptus", "mint", "seafoam", "pistachio", "celadon"] },
  { key: "blue", label: "Blue", swatch: "#5b7fa6", words: ["blue", "teal", "aqua", "turquoise", "cobalt", "denim", "indigo", "azure", "duck egg", "sky"] },
  { key: "navy", label: "Navy", swatch: "#1f2c4c", words: ["navy", "midnight", "dark blue", "marine"] },
  { key: "terracotta-rust", label: "Terracotta and Rust", swatch: "#b5573a", words: ["terracotta", "terra cotta", "rust", "burnt orange", "clay", "brick", "orange", "paprika", "cinnamon", "amber"] },
  { key: "pink", label: "Pink", swatch: "#e3adb0", words: ["pink", "blush", "rose", "coral", "salmon", "mauve", "peach"] },
  { key: "yellow-mustard", label: "Yellow and Mustard", swatch: "#d4a52c", words: ["yellow", "mustard", "ochre", "saffron", "lemon", "butter"] },
  { key: "brass-gold", label: "Brass and Gold", swatch: "#b8913f", words: ["brass", "gold", "golden", "bronze", "copper", "champagne"] },
  { key: "silver-chrome", label: "Silver and Chrome", swatch: "#c4c8cc", words: ["silver", "chrome", "nickel", "stainless", "steel", "aluminium", "aluminum", "pewter"] },
  { key: "multi", label: "Multi", swatch: "conic-gradient(#c4573a, #d4a52c, #4f6b45, #5b7fa6, #c4573a)", words: ["multi", "multi[- ]?colou?red", "multicolou?r(ed)?", "rainbow", "assorted", "mixed"] },
];

export const MATERIAL_GROUPS: readonly MaterialGroup[] = [
  {
    label: "Timber",
    options: [
      { key: "oak", label: "Oak", words: ["oak"] },
      { key: "walnut", label: "Walnut", words: ["walnut"] },
      { key: "ash", label: "Ash", words: ["ash"] },
      { key: "teak", label: "Teak", words: ["teak"] },
      { key: "acacia", label: "Acacia", words: ["acacia"] },
      { key: "rattan-cane", label: "Rattan and Cane", words: ["rattan", "cane", "wicker"] },
    ],
  },
  {
    label: "Upholstery",
    options: [
      { key: "linen", label: "Linen", words: ["linen"] },
      { key: "boucle", label: "Boucle", words: ["boucle", "bouclé"] },
      { key: "velvet", label: "Velvet", words: ["velvet"] },
      { key: "leather", label: "Leather", words: ["leather"] },
      { key: "wool", label: "Wool", words: ["wool", "woollen"] },
      { key: "cotton", label: "Cotton", words: ["cotton"] },
      { key: "performance-fabric", label: "Performance Fabric", words: ["performance", "outdoor fabric", "weather[- ]resistant fabric", "water[- ]resistant fabric", "marine[- ]grade fabric", "sunbrella", "olefin", "solution[- ]dyed"] },
    ],
  },
  {
    label: "Stone and Ceramic",
    options: [
      { key: "marble", label: "Marble", words: ["marble"] },
      { key: "travertine", label: "Travertine", words: ["travertine"] },
      { key: "terrazzo", label: "Terrazzo", words: ["terrazzo"] },
      { key: "ceramic", label: "Ceramic", words: ["ceramic", "porcelain", "stoneware", "earthenware"] },
    ],
  },
  {
    label: "Metal",
    options: [
      { key: "brass", label: "Brass", words: ["brass"] },
      { key: "steel", label: "Steel", words: ["steel", "stainless"] },
      { key: "aluminium", label: "Aluminium", words: ["aluminium", "aluminum"] },
      { key: "iron", label: "Iron", words: ["iron"] },
    ],
  },
  { label: "Glass", options: [{ key: "glass", label: "Glass", words: ["glass"] }] },
];

/** The group name for the materials read from the catalogue itself, beyond the known ones. */
export const OTHER_MATERIALS = "Other";

export const MATERIAL_OPTIONS: readonly FacetOption[] = MATERIAL_GROUPS.flatMap((g) => g.options);

export type FacetKind = "colour" | "material";
const OPTIONS: Record<FacetKind, readonly FacetOption[]> = { colour: COLOUR_FAMILIES, material: MATERIAL_OPTIONS };

export const MAX_VALUES = 12;
export const MAX_VALUE_LENGTH = 40;

/** The values in a filter's address text: trimmed, without repeats, at most 12 of 40 characters each. */
export function parseList(text: string | null | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const v = raw.replace(/\s+/g, " ").trim().slice(0, MAX_VALUE_LENGTH).trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
    if (out.length === MAX_VALUES) break;
  }
  return out;
}

/** Back to the address: "grey,ivory-cream". Commas typed into a custom value split it into two values. */
export const formatList = (values: readonly string[]) => parseList(values.join(",")).join(",");

/** Adds a value, or takes it away when it is already chosen. */
export function toggleValue(values: readonly string[], value: string): string[] {
  const lower = value.trim().toLowerCase();
  return values.some((v) => v.toLowerCase() === lower) ? values.filter((v) => v.toLowerCase() !== lower) : parseList([...values, value].join(","));
}

/** The known choice a value names, or null for a custom value. */
export const optionFor = (kind: FacetKind, value: string): FacetOption | null => OPTIONS[kind].find((o) => o.key === value.trim().toLowerCase()) ?? null;

export const colourFamily = (value: string): ColourOption | null => COLOUR_FAMILIES.find((o) => o.key === value.trim().toLowerCase()) ?? null;

/** What a value reads as on a chip: a known choice's label, or the custom text in title case. */
export function valueLabel(kind: FacetKind, value: string): string {
  return optionFor(kind, value)?.label ?? titleCase(value);
}

const SMALL = new Set(["and", "or", "of", "the", "in", "on", "with", "a", "an"]);
export const titleCase = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .map((w, i) => (i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");

/** A known choice's words as one Postgres pattern, whole words only, for `~*`. */
export const pgPattern = (words: readonly string[]) => String.raw`\m(${words.join("|")})\M`;

/** The same words for the browser and for tests: whole words, any case. */
export const jsPattern = (words: readonly string[]) => new RegExp(String.raw`(?<![\p{L}\d])(${words.join("|")})(?![\p{L}\d])`, "iu");

/** How each chosen value is matched: a known choice by its words, anything else as plain text, as typed. */
export type ValueMatch = { kind: "words"; pattern: string } | { kind: "text"; text: string };
export const matchFor = (kind: FacetKind, value: string): ValueMatch => {
  const option = optionFor(kind, value);
  return option ? { kind: "words", pattern: pgPattern(option.words) } : { kind: "text", text: value.trim() };
};

/** True when a known choice's words appear in the text. For deciding which catalogue materials are Other. */
export const isKnownMaterial = (text: string) => MATERIAL_OPTIONS.some((o) => jsPattern(o.words).test(text));

// Price presets. In the address they are plain From and To amounts in dollars, so a preset and the same amounts
// typed by hand are one and the same.
export const PRICE_PRESETS = [
  { key: "under-500", label: "Under $500", min: null, max: 500 },
  { key: "500-1000", label: "$500 to $1,000", min: 500, max: 1000 },
  { key: "1000-2500", label: "$1,000 to $2,500", min: 1000, max: 2500 },
  { key: "2500-5000", label: "$2,500 to $5,000", min: 2500, max: 5000 },
  { key: "5000-plus", label: "$5,000+", min: 5000, max: null },
] as const;
export type PricePreset = (typeof PRICE_PRESETS)[number];

/** The address values for a preset: { min: "1000", max: "2500" }. */
export const presetParams = (preset: PricePreset) => ({ min: preset.min == null ? "" : String(preset.min), max: preset.max == null ? "" : String(preset.max) });

/** The preset the From and To amounts make, or null when they are custom or empty. */
export function presetFor(minCents: number | null, maxCents: number | null): PricePreset | null {
  if (minCents == null && maxCents == null) return null;
  return PRICE_PRESETS.find((p) => (p.min == null ? null : p.min * 100) === minCents && (p.max == null ? null : p.max * 100) === maxCents) ?? null;
}

/** The price range in a few words: "$1,000 to $2,500", "From $300", "Up to $800", or null with no limit. */
export function priceSummary(minCents: number | null, maxCents: number | null): string | null {
  const preset = presetFor(minCents, maxCents);
  if (preset) return preset.label;
  if (minCents != null && maxCents != null) return `${formatMoney(minCents)} to ${formatMoney(maxCents)}`;
  if (minCents != null) return `From ${formatMoney(minCents)}`;
  if (maxCents != null) return `Up to ${formatMoney(maxCents)}`;
  return null;
}

/** The price limits in the address, read the same way on the server and in the browser. */
export const priceFromParams = (min: string | null | undefined, max: string | null | undefined) => ({ minCents: parseMoney(min?.slice(0, 12)), maxCents: parseMoney(max?.slice(0, 12)) });

/** Facet counts as the filter bar shows them. */
export type FacetCounts = {
  colour: Record<string, number>;
  material: Record<string, number>;
  /** Materials read from the catalogue that no known choice covers, most used first. */
  otherMaterials: { value: string; count: number }[];
};

export const emptyFacets = (): FacetCounts => ({ colour: {}, material: {}, otherMaterials: [] });
