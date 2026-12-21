// A catalogue product's full profile: everything a designer would want to know about a piece to match it to a
// room's inspiration. Read once from all of its pictures and words (lib/ai/profile-product.ts) and kept as typed
// JSON plus a few plain columns for filtering (product_knowledge). Pure, so the parsing and tidying can be tested.

import { z } from "zod";
import { isPlaceableType, isProductType, PRODUCT_TYPES, productTypeName } from "./product-types";

/**
 * Bump when the profile asks for more, or reads better, so every product is profiled again by the nightly backfill
 * (lib/catalogue/knowledge-plan.ts). Products on an older version keep matching on what they have until then.
 */
export const PROFILE_VERSION = 1;

/** The broad groups the product types fall in. Stored as profile_category for filtering. */
export const CATEGORIES = ["living", "dining", "bedroom", "office", "lighting", "decor", "outdoor", "finishes", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

const CATEGORY_OF: Record<string, Category> = {
  sofa: "living", modular_sofa: "living", armchair: "living", ottoman: "living", coffee_table: "living", side_table: "living", console_table: "living", media_unit: "living", bookshelf: "living", sideboard: "living",
  dining_table: "dining", dining_chair: "dining", bar_stool: "dining", bench: "dining",
  bed: "bedroom", bedhead: "bedroom", bedside_table: "bedroom", dresser: "bedroom", tallboy: "bedroom", wardrobe: "bedroom", bedding: "bedroom",
  desk: "office", office_chair: "office",
  pendant_light: "lighting", table_lamp: "lighting", floor_lamp: "lighting", wall_light: "lighting",
  rug: "decor", mirror: "decor", artwork: "decor", cushion: "decor", throw: "decor", vase: "decor", decor_object: "decor", planter: "decor", curtain: "decor",
  outdoor_sofa: "outdoor", outdoor_chair: "outdoor", outdoor_table: "outdoor", outdoor_lounger: "outdoor", outdoor_umbrella: "outdoor",
  paint: "finishes", flooring: "finishes", tile: "finishes", wallpaper: "finishes", benchtop: "finishes", tapware: "finishes", hardware: "finishes",
};
export const categoryOf = (productType: string): Category => CATEGORY_OF[productType] ?? "other";

/** Colour families, for the colour filter and for "same colour" reasons. Worked out from each colour's hex. */
export const COLOUR_FAMILIES = ["white", "cream", "beige", "brown", "black", "grey", "red", "orange", "yellow", "green", "blue", "purple", "pink", "metallic", "multi"] as const;
export type ColourFamily = (typeof COLOUR_FAMILIES)[number];

export const SCALES = ["petite", "compact", "standard", "generous", "oversized"] as const;
export type Scale = (typeof SCALES)[number];

export const ROOMS = ["living", "dining", "bedroom", "kids", "office", "kitchen", "bathroom", "laundry", "entry", "outdoor", "commercial"] as const;

export type WeightedTag = { tag: string; weight: number };
export type ProfileColour = { hex: string; name: string; family: ColourFamily; share: number };

export type ProductProfile = {
  version: number;
  productType: string;
  category: Category;
  subType: string;
  placeable: boolean;
  styles: WeightedTag[];
  palette: ProfileColour[];
  primaryMaterial: string | null;
  secondaryMaterials: string[];
  finishes: string[];
  upholstery: { type: string; fabric: string | null; texture: string | null } | null;
  base: string | null;
  silhouette: string[];
  shape: string | null;
  scale: Scale | null;
  rooms: string[];
  indoorOutdoor: "indoor" | "outdoor" | "both";
  comfort: number | null;
  formality: number | null;
  era: string[];
  care: string[];
  sustainability: string[];
  features: string[];
  summary: string;
  /** How many pictures the profile was read from. */
  pictures: number;
};

const str = (d: string) => z.string().describe(d);

/** What the model is asked for. Kept loose (plain strings) and tidied by normaliseProfile, so one odd answer never fails a batch. */
export const profileSchema = z.object({
  productType: str(`Exactly one of: ${PRODUCT_TYPES.map((t) => t.key).join(", ")}`),
  isSwatchOrSample: z.boolean().describe("True for a fabric swatch, material sample, colour chip or anything sold only to preview a finish"),
  subType: str("The specific kind of piece in two to four words, for example 'curved three seater sofa', 'pedestal dining table', 'drum pendant'"),
  styles: z.array(z.object({ tag: str("A style word, for example 'japandi', 'mid century', 'coastal', 'organic modern'"), weight: z.number().describe("How strongly it reads, 0 to 1") })).describe("Three to six styles, strongest first"),
  palette: z.array(z.object({ hex: str("Six digit hex like #c8b8a2"), name: str("Plain colour name like 'warm oat'"), share: z.number().describe("Rough share of the piece, 0 to 1") })).describe("Two to five main colours of the piece itself, not the background"),
  primaryMaterial: str("The main material in one or two words, for example 'oak', 'boucle', 'travertine', 'rattan'"),
  secondaryMaterials: z.array(z.string()).describe("Other materials, up to five"),
  finishes: z.array(z.string()).describe("Finishes, for example 'natural oil', 'matt black powdercoat', 'brushed brass', up to five"),
  upholstery: z.object({ type: str("'fixed', 'loose cover', 'slipcover', 'none'"), fabric: str("Fabric type, for example 'boucle', 'linen', 'velvet', 'leather', or ''"), texture: str("'nubby', 'smooth', 'slubby', 'woven', or ''") }).describe("Use type 'none' for pieces with no upholstery"),
  base: str("Leg or base type, for example 'tapered timber legs', 'plinth base', 'sled base', 'pedestal', or '' if none"),
  silhouette: z.array(z.string()).describe("Two to five shape words, for example 'curved arms', 'low slung', 'channel tufted', 'waterfall edge', 'rounded corners'"),
  shape: str("'round', 'oval', 'square', 'rectangular', 'organic', 'irregular' or ''"),
  rooms: z.array(z.string()).describe(`Rooms it suits, from: ${ROOMS.join(", ")}`),
  indoorOutdoor: str("'indoor', 'outdoor' or 'both'"),
  comfort: z.number().describe("Seating softness or comfort 0 to 1, or -1 when it does not apply"),
  formality: z.number().describe("0 relaxed and casual to 1 formal and tailored"),
  era: z.array(z.string()).describe("Design influences or eras, for example 'mid century', 'art deco', 'scandinavian', up to three"),
  care: z.array(z.string()).describe("Care notes only if stated in the words, for example 'removable covers', 'wipe clean'"),
  sustainability: z.array(z.string()).describe("Sustainability claims only if stated in the words, for example 'FSC certified timber', 'recycled polyester'"),
  features: z.array(z.string()).describe("Practical features stated or visible, for example 'storage', 'extendable', 'dimmable', 'reversible cushions', up to six"),
  summary: str("Two sentences a designer would write: what it is, its shape and base, materials and colour, and the feeling it gives a room"),
});
export type RawProfile = z.infer<typeof profileSchema>;

// Short joining words a clipped phrase should not end on, such as "with" in "ball feet with".
const JOINERS = new Set(["and", "or", "of", "the", "a", "an", "in", "on", "with", "to", "for", "at", "by", "from", "over", "under"]);
const tidyEnd = (text: string) => {
  const words = text.replace(/[\s,;:/&(-]+$/, "").split(" ");
  while (words.length > 1 && JOINERS.has(words[words.length - 1].toLowerCase())) words.pop();
  return words.join(" ").replace(/[\s,;:/&(-]+$/, "");
};

/**
 * Text of at most max characters, cut after the last whole word rather than in the middle of one, and never ending
 * on a joining word such as "with". A single word longer than max is the only thing ever cut inside a word.
 */
export function clipWords(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  if (t[max] === " ") return tidyEnd(t.slice(0, max));
  const space = t.lastIndexOf(" ", max);
  return space > 0 ? tidyEnd(t.slice(0, space)) : t.slice(0, max);
}

/**
 * Text read back from a stored profile, without a part word at the end. Profiles stored before clipWords were cut at
 * a fixed length, sometimes inside a word ("black slatted d"), so text exactly that long loses its last word.
 */
export function wholeWords(text: string | null | undefined, cappedAt: number): string {
  const t = (text ?? "").trim();
  if ((text ?? "").length !== cappedAt || !t.includes(" ")) return t;
  return tidyEnd(t.slice(0, t.lastIndexOf(" ")));
}

/** The longest a stored summary and a stored base are. Bases were 60 before clipWords. */
const SUMMARY_MAX = 500;
const BASE_MAX = 120;

/** A stored summary, ending on a whole sentence where it was cut, or else on a whole word. */
export function wholeSummary(text: string | null | undefined): string {
  const t = (text ?? "").trim();
  if ((text ?? "").length !== SUMMARY_MAX || /[.!?]$/.test(t)) return t;
  const stop = Math.max(t.lastIndexOf(". "), t.lastIndexOf("! "), t.lastIndexOf("? "));
  return stop > 0 ? t.slice(0, stop + 1) : wholeWords(t, t.length);
}

const clean = (items: readonly (string | null | undefined)[], max: number, maxLength = 60) =>
  [...new Set(items.map((t) => clipWords((t ?? "").toLowerCase(), maxLength)).filter(Boolean))].slice(0, max);
const unit = (n: number) => (Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1, n)) * 100) / 100 : 0);
const pick = <T extends string>(value: string, allowed: readonly T[]): T | null => {
  const v = value.trim().toLowerCase();
  return (allowed as readonly string[]).includes(v) ? (v as T) : null;
};

/** The colour family of a hex colour, read from its hue, lightness and saturation. */
export function colourFamily(hex: string, name = ""): ColourFamily {
  const n = name.toLowerCase();
  if (/\b(brass|gold|bronze|copper|chrome|silver|nickel|pewter|metallic)\b/.test(n)) return "metallic";
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return "multi";
  const v = parseInt(m[1], 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  if (l < 0.14) return "black";
  if (l > 0.93 && s < 0.5) return "white";
  if (s < 0.12) return l > 0.85 ? "white" : l < 0.2 ? "black" : "grey";
  // Warm, light and soft: the creams and beiges that most of a catalogue is made of.
  if (h >= 20 && h < 60 && l > 0.82) return "cream";
  if (h >= 15 && h < 55 && l > 0.55 && s < 0.55) return "beige";
  if (h >= 10 && h < 45 && l <= 0.55) return "brown";
  if (h < 12 || h >= 345) return l > 0.7 ? "pink" : "red";
  if (h < 40) return "orange";
  if (h < 66) return "yellow";
  if (h < 170) return "green";
  if (h < 255) return "blue";
  if (h < 300) return "purple";
  return "pink";
}

/** How big a piece is for its kind, from its sizes. Null without sizes or for kinds where size says little. */
export function scaleFrom(productType: string, size: { widthMm: number | null; depthMm: number | null; heightMm: number | null }): Scale | null {
  // Typical widths, in millimetres, for the kinds where a size means something to a room. [compact, standard, generous, oversized].
  const bands: Record<string, [number, number, number, number]> = {
    sofa: [1700, 2000, 2500, 3000], modular_sofa: [2000, 2600, 3200, 3800], outdoor_sofa: [1700, 2000, 2500, 3000],
    armchair: [650, 750, 900, 1050], outdoor_chair: [550, 650, 800, 950], ottoman: [450, 600, 900, 1200],
    coffee_table: [700, 900, 1200, 1500], side_table: [350, 450, 600, 750], console_table: [900, 1200, 1600, 2000],
    media_unit: [1200, 1600, 2000, 2400], sideboard: [1200, 1600, 2000, 2400], bookshelf: [600, 900, 1200, 1800],
    dining_table: [1200, 1600, 2200, 2800], outdoor_table: [1000, 1500, 2100, 2700], bench: [1000, 1400, 1800, 2200],
    dining_chair: [420, 480, 560, 650], bar_stool: [380, 430, 500, 580], office_chair: [550, 650, 750, 850],
    bed: [1100, 1550, 1900, 2100], bedhead: [1100, 1550, 1900, 2100], bedside_table: [400, 500, 600, 750],
    dresser: [900, 1200, 1500, 1800], tallboy: [500, 700, 900, 1100], wardrobe: [900, 1200, 1800, 2400],
    desk: [1000, 1300, 1600, 1900], rug: [1600, 2000, 2800, 3500], mirror: [500, 800, 1100, 1500],
    pendant_light: [250, 400, 600, 900], floor_lamp: [300, 400, 550, 700], table_lamp: [200, 300, 420, 550],
  };
  const band = bands[productType];
  const w = size.widthMm;
  if (!band || !w || w <= 0) return null;
  if (w < band[0]) return "petite";
  if (w < band[1]) return "compact";
  if (w < band[2]) return "standard";
  if (w < band[3]) return "generous";
  return "oversized";
}

const HEX = /^#[0-9a-f]{6}$/;

/** Tidies what the model returned into a profile that is safe to store and filter on. */
export function normaliseProfile(raw: RawProfile, ctx: { widthMm: number | null; depthMm: number | null; heightMm: number | null; pictures: number }): ProductProfile {
  const typeKey = raw.productType.trim().toLowerCase().replace(/\s+/g, "_");
  const productType = raw.isSwatchOrSample ? "swatch_or_sample" : isProductType(typeKey) ? typeKey : "other";
  const styles = raw.styles
    .map((s) => ({ tag: clipWords(s.tag.toLowerCase(), 40), weight: unit(s.weight) }))
    .filter((s) => s.tag)
    .filter((s, i, all) => all.findIndex((o) => o.tag === s.tag) === i)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 6);
  const palette = raw.palette
    .map((c) => ({ hex: c.hex.trim().toLowerCase().replace(/^(?!#)/, "#"), name: clipWords(c.name.toLowerCase(), 40), share: unit(c.share) }))
    .filter((c) => HEX.test(c.hex))
    .map((c) => ({ ...c, family: colourFamily(c.hex, c.name) }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 5);
  const fabric = raw.upholstery.fabric.trim().toLowerCase();
  const uType = raw.upholstery.type.trim().toLowerCase();
  const upholstery = uType && uType !== "none" ? { type: uType.slice(0, 30), fabric: fabric ? clipWords(fabric, 40) : null, texture: clipWords(raw.upholstery.texture.toLowerCase(), 30) || null } : null;
  const io = pick(raw.indoorOutdoor, ["indoor", "outdoor", "both"] as const) ?? (categoryOf(productType) === "outdoor" ? "outdoor" : "indoor");
  const primary = clipWords(raw.primaryMaterial.toLowerCase(), 40) || null;
  return {
    version: PROFILE_VERSION,
    productType,
    category: categoryOf(productType),
    subType: clipWords(raw.subType.toLowerCase(), 60) || productTypeName(productType).toLowerCase(),
    placeable: isPlaceableType(productType),
    styles,
    palette,
    primaryMaterial: primary,
    secondaryMaterials: clean(raw.secondaryMaterials, 5, 40).filter((m) => m !== primary),
    finishes: clean(raw.finishes, 5),
    upholstery,
    base: clipWords(raw.base.toLowerCase(), BASE_MAX) || null,
    silhouette: clean(raw.silhouette, 5, 40),
    shape: pick(raw.shape, ["round", "oval", "square", "rectangular", "organic", "irregular"] as const),
    scale: scaleFrom(productType, ctx),
    rooms: clean(raw.rooms, 6, 20).filter((r) => (ROOMS as readonly string[]).includes(r)),
    indoorOutdoor: io,
    comfort: raw.comfort < 0 ? null : unit(raw.comfort),
    formality: unit(raw.formality),
    era: clean(raw.era, 3, 40),
    care: clean(raw.care, 4, 80),
    sustainability: clean(raw.sustainability, 4, 80),
    features: clean(raw.features, 6, 40),
    summary: clipWords(raw.summary, SUMMARY_MAX),
    pictures: ctx.pictures,
  };
}

/** Accepts a stored profile only when it has the shape this code expects, so an old or broken row is treated as missing. */
export function parseStoredProfile(value: unknown): ProductProfile | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<ProductProfile>;
  if (typeof p.version !== "number" || typeof p.productType !== "string" || !Array.isArray(p.styles) || !Array.isArray(p.palette) || typeof p.summary !== "string") return null;
  return p as ProductProfile;
}

/** The plain columns kept beside the profile, so filters use an index rather than reading JSON. */
export function profileColumns(p: ProductProfile) {
  return {
    category: p.category,
    subType: p.subType,
    primaryMaterial: p.primaryMaterial,
    colourFamily: p.palette[0]?.family ?? null,
    styleTags: p.styles.map((s) => s.tag),
  };
}

/** The legacy look fields on products, so every screen that reads them benefits from the profile straight away. */
export function lookFromProfile(p: ProductProfile) {
  return {
    productType: p.productType,
    placeable: p.placeable,
    styleTags: p.styles.map((s) => s.tag).slice(0, 6),
    lookDescription: p.summary.slice(0, 400),
    colours: p.palette.map((c) => c.name),
    materials: [...new Set([p.primaryMaterial, ...p.secondaryMaterials, p.upholstery?.fabric ?? null].filter((m): m is string => Boolean(m)))],
  };
}

/**
 * The text turned into the look vector (products.look_embedding): name, kind, summary and every attribute in plain
 * words. Inspiration and search words are matched against it, so it reads like a designer's description.
 */
export function profileText(p: ProductProfile, name: string): string {
  const line = (label: string, items: (string | null | undefined)[]) => {
    const list = items.filter(Boolean);
    return list.length ? `${label}: ${list.join(", ")}` : null;
  };
  return [
    name,
    `Type: ${productTypeName(p.productType)}, ${p.subType}`,
    p.summary,
    line("Style", p.styles.map((s) => s.tag)),
    line("Colours", p.palette.map((c) => `${c.name} (${c.family})`)),
    line("Materials", [p.primaryMaterial, ...p.secondaryMaterials]),
    line("Finishes", p.finishes),
    p.upholstery ? line("Upholstery", [p.upholstery.fabric, p.upholstery.texture, p.upholstery.type]) : null,
    line("Base", [p.base]),
    line("Shape", [p.shape, ...p.silhouette]),
    line("Scale", [p.scale]),
    line("Suits", p.rooms),
    line("Influences", p.era),
    line("Features", p.features),
    p.indoorOutdoor !== "indoor" ? `Use: ${p.indoorOutdoor}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Picks the pictures a profile is read from: the main one first, then gallery pictures, at most `max`. Tiny files
 * (icons, colour chips) and exact repeats (same size in bytes, the usual sign of the same picture under two names)
 * are left out, and larger pictures, which show more detail, are preferred among the gallery.
 */
export function pickPictures<T extends { pathname: string; bytes: number | null; main?: boolean }>(pictures: T[], max = 6, minBytes = 6 * 1024): T[] {
  const seenPath = new Set<string>();
  const seenSize = new Set<number>();
  const keep = (p: T) => {
    if (seenPath.has(p.pathname)) return false;
    if (p.bytes != null && (p.bytes < minBytes || seenSize.has(p.bytes))) return false;
    seenPath.add(p.pathname);
    if (p.bytes != null) seenSize.add(p.bytes);
    return true;
  };
  const main = pictures.filter((p) => p.main).filter(keep).slice(0, 1);
  const gallery = pictures
    .filter((p) => !p.main)
    .map((p, i) => ({ p, i }))
    // Larger first, but keep the supplier's order among pictures of a similar size.
    .sort((a, b) => Math.round((b.p.bytes ?? 0) / 20000) - Math.round((a.p.bytes ?? 0) / 20000) || a.i - b.i)
    .map(({ p }) => p)
    .filter(keep);
  return [...main, ...gallery].slice(0, max);
}
