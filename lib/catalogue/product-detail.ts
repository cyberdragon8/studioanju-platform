// What a catalogue product's page shows, worked out from plain data: the About This Piece rows read from its profile,
// the option choices and the price for the chosen option, the room size it needs, and short date and lead time
// words. Pure, so each rule can be tested on its own. The page and its parts are in app/(app)/catalogue/[productId].

import { WALKWAY_MM } from "@/lib/plans/layout";
import { formatMoney } from "@/lib/pricing/money";
import { isPriceOnApplication, POA_LABEL } from "@/lib/pricing/poa";
import { productTypeName } from "./product-types";
import { wholeWords, type ProductProfile } from "./profile";

// ----- About This Piece -----

export type AttributeRow =
  | { key: string; label: string; kind: "text"; text: string }
  | { key: string; label: string; kind: "chips"; chips: string[] }
  | { key: string; label: string; kind: "swatches"; swatches: { hex: string; name: string }[] };

/** "mid century" to "Mid Century". Short joining words stay small, except at the start. */
export function titleWords(text: string): string {
  const small = new Set(["and", "or", "of", "the", "a", "an", "in", "on", "with", "to", "for"]);
  return text
    .trim()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** "oak, linen and brass" from a list, with a capital at the start. */
export function listWords(items: readonly string[]): string {
  const clean = [...new Set(items.map((s) => s.trim()).filter(Boolean))];
  if (!clean.length) return "";
  const text = clean.length === 1 ? clean[0] : `${clean.slice(0, -1).join(", ")} and ${clean[clean.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const CATEGORY_NAMES: Record<string, string> = { living: "Living", dining: "Dining", bedroom: "Bedroom", office: "Office", lighting: "Lighting", decor: "Decor", outdoor: "Outdoor", finishes: "Finishes", other: "Other" };
const SCALE_NAMES: Record<string, string> = { petite: "Petite", compact: "Compact", standard: "Standard", generous: "Generous", oversized: "Oversized" };
const ROOM_NAMES: Record<string, string> = { living: "Living", dining: "Dining", bedroom: "Bedroom", kids: "Kids", office: "Office", kitchen: "Kitchen", bathroom: "Bathroom", laundry: "Laundry", entry: "Entry", outdoor: "Outdoor", commercial: "Commercial" };

/** How formal a piece feels, in words, from 0 (relaxed) to 1 (formal). */
export function feelWords(formality: number | null | undefined): string {
  if (formality == null || !Number.isFinite(formality) || formality < 0) return "";
  if (formality < 0.3) return "Relaxed and casual";
  if (formality < 0.55) return "Easy and balanced";
  if (formality < 0.8) return "Smart and polished";
  return "Formal and tailored";
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The rows under About This Piece, in a fixed order, from a product's profile. A row with nothing to say is left
 * out, so a sparse profile shows a short, tidy list rather than empty labels.
 */
export function profileRows(p: ProductProfile | null | undefined): AttributeRow[] {
  if (!p) return [];
  const rows: AttributeRow[] = [];
  const text = (key: string, label: string, value: string | null | undefined) => {
    const t = (value ?? "").trim();
    if (t) rows.push({ key, label, kind: "text", text: t });
  };
  const chips = (key: string, label: string, values: readonly (string | null | undefined)[]) => {
    const list = [...new Set(values.map((v) => (v ?? "").trim()).filter(Boolean).map(titleWords))];
    if (list.length) rows.push({ key, label, kind: "chips", chips: list });
  };

  const type = p.productType && p.productType !== "other" ? productTypeName(p.productType) : "";
  // Text read back without a part word at its end: older profiles were cut at these lengths, sometimes mid word.
  const w = wholeWords;
  const sub = w(p.subType, 60);
  const category = CATEGORY_NAMES[p.category] ?? "";
  text("category", "Category", [category, sub ? titleWords(sub) : type].filter(Boolean).join(", "));
  chips("style", "Style", (p.styles ?? []).map((s) => w(s.tag, 40)));
  const swatches = (p.palette ?? []).filter((c) => HEX.test(c.hex ?? "")).map((c) => ({ hex: c.hex.toLowerCase(), name: titleWords(w(c.name, 40) || c.family || "") }));
  if (swatches.length) rows.push({ key: "palette", label: "Palette", kind: "swatches", swatches });
  text("materials", "Materials", listWords([w(p.primaryMaterial, 40), ...(p.secondaryMaterials ?? []).map((m) => w(m, 40))]));
  text("finishes", "Finishes", listWords((p.finishes ?? []).map((f) => w(f, 60))));
  const u = p.upholstery;
  if (u && u.type && u.type !== "none") text("upholstery", "Upholstery", listWords([w(u.fabric, 40), w(u.texture, 30), u.type === "fixed" ? "fixed cover" : u.type]));
  text("base", "Base and Legs", listWords([w(p.base, 60)]));
  text("shape", "Shape", listWords([p.shape ?? "", ...(p.silhouette ?? []).map((x) => w(x, 40))]));
  text("scale", "Scale", p.scale ? SCALE_NAMES[p.scale] ?? "" : "");
  chips("rooms", "Best In", (p.rooms ?? []).map((r) => ROOM_NAMES[r] ?? r));
  text("indoor", "Indoor or Outdoor", p.indoorOutdoor === "both" ? "Indoor and outdoor" : p.indoorOutdoor === "outdoor" ? "Outdoor" : p.indoorOutdoor === "indoor" ? "Indoor" : "");
  text("feel", "Feel", feelWords(p.formality));
  chips("era", "Influence", (p.era ?? []).map((e) => w(e, 40)));
  text("care", "Care", listWords((p.care ?? []).map((c) => w(c, 80))));
  text("sustainability", "Sustainability", listWords((p.sustainability ?? []).map((c) => w(c, 80))));
  return rows;
}

export type AttributeGroup = { key: string; title: string; rows: AttributeRow[] };

// Which group each row sits in under About This Piece, in the order they are shown.
const GROUPS: { key: string; title: string; rows: string[] }[] = [
  { key: "look", title: "Look", rows: ["style", "era", "feel", "palette"] },
  { key: "made", title: "Made Of", rows: ["materials", "finishes", "upholstery", "base", "shape", "care", "sustainability"] },
  { key: "suits", title: "Where It Suits", rows: ["category", "rooms", "indoor", "scale"] },
];

/** The rows under About This Piece in three groups: Look, Made Of and Where It Suits. Empty groups are left out. */
export function aboutGroups(rows: readonly AttributeRow[]): AttributeGroup[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return GROUPS.map((g) => ({ key: g.key, title: g.title, rows: g.rows.map((k) => byKey.get(k)).filter((r): r is AttributeRow => Boolean(r)) })).filter((g) => g.rows.length);
}

// ----- Options and price -----

export type DetailVariant = { id: string; name: string; sku: string | null; available: boolean; retailCents: number | null; costCents: number | null };

export type OptionAxis = { label: string; values: string[] };

const SIZE_WORDS = /\d|\bseat(er)?s?\b|\b(small|medium|large|xl|single|double|queen|king|mini|grande|petite|round|square|rectangle|oval)\b/i;
const COLOUR_WORDS = /\b(white|black|grey|gray|charcoal|cream|ivory|beige|oat|oatmeal|sand|natural|brown|tan|camel|rust|terracotta|red|pink|blush|orange|yellow|mustard|green|olive|sage|blue|navy|teal|purple|plum|gold|silver|stone|taupe|mocha|chocolate|bone|snow|ink|clay|moss)\b/i;
const FINISH_WORDS = /\b(oak|ash|walnut|teak|elm|beech|timber|wood|brass|bronze|copper|chrome|nickel|steel|iron|aluminium|marble|travertine|stone|glass|oil(ed)?|lacquer(ed)?|matt|matte|gloss|satin|brushed|polished|powder ?coat(ed)?|stain(ed)?|boucle|linen|velvet|leather|cotton|wool|fabric)\b/i;

/** A name for one column of option values, guessed from the values: Size, Colour, Finish, or Option. */
export function axisLabel(values: readonly string[], used: ReadonlySet<string> = new Set()): string {
  const share = (re: RegExp) => values.filter((v) => re.test(v)).length / Math.max(1, values.length);
  const scored: [string, number][] = [
    ["Size", share(SIZE_WORDS)],
    ["Finish", share(FINISH_WORDS)],
    ["Colour", share(COLOUR_WORDS)],
  ];
  const best = scored.filter(([l, s]) => s >= 0.5 && !used.has(l)).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : "Option";
}

const splitName = (name: string) => name.split(/\s+\/\s+/).map((s) => s.trim());

/**
 * The option columns a product's options split into, from names such as "3 Seater / Oatmeal". Every option must
 * split into the same number of parts. A product with one option, or names that do not split evenly, has a single
 * column of whole names (or none for a lone "Standard").
 */
export function optionAxes(variants: readonly Pick<DetailVariant, "name">[]): OptionAxis[] {
  if (variants.length <= 1) return [];
  const parts = variants.map((v) => splitName(v.name));
  const n = parts[0].length;
  const even = n > 1 && parts.every((p) => p.length === n && p.every(Boolean));
  const columns = even ? Array.from({ length: n }, (_, i) => [...new Set(parts.map((p) => p[i]))]) : [[...new Set(variants.map((v) => v.name))]];
  const used = new Set<string>();
  const axes: OptionAxis[] = [];
  columns.forEach((values, i) => {
    if (even && values.length < 2) return;
    let label = axisLabel(values, used);
    if (label === "Option" && columns.length > 1) label = `Option ${i + 1}`;
    used.add(label);
    axes.push({ label, values });
  });
  // An even split where every column but one has a single value: one column, still by its own values.
  return axes.length ? axes : [{ label: axisLabel(columns.flat()), values: [...new Set(variants.map((v) => v.name))] }];
}

/**
 * The option for a choice of values, one per column. An exact match wins. Otherwise the option that matches the
 * most chosen values, preferring the column changed last, then the first in stock, so a click never leads nowhere.
 */
export function pickVariant<T extends Pick<DetailVariant, "name" | "available">>(variants: readonly T[], axes: readonly OptionAxis[], choice: Record<string, string>, changed?: string): T | null {
  if (!variants.length) return null;
  if (!axes.length) return variants[0];
  const whole = axes.length === 1 && axes[0].values.length === new Set(variants.map((v) => v.name)).size && axes[0].values.every((v) => variants.some((x) => x.name === v));
  const valuesOf = (v: T): Record<string, string> => {
    if (whole) return { [axes[0].label]: v.name };
    const parts = splitName(v.name);
    // Columns with a single value were dropped, so match each axis by its values rather than its position.
    const out: Record<string, string> = {};
    for (const a of axes) {
      const hit = parts.find((p) => a.values.includes(p));
      if (hit) out[a.label] = hit;
    }
    return out;
  };
  let best: T | null = null;
  let bestScore = -1;
  for (const v of variants) {
    const vals = valuesOf(v);
    let score = 0;
    for (const a of axes) if (choice[a.label] && vals[a.label] === choice[a.label]) score += a.label === changed ? 100 : 10;
    if (v.available) score += 1;
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

/** The values of one option, by column, so the selector can show which are chosen. */
export function choiceOf(variant: Pick<DetailVariant, "name">, axes: readonly OptionAxis[]): Record<string, string> {
  if (axes.length === 1 && axes[0].values.includes(variant.name)) return { [axes[0].label]: variant.name };
  const parts = splitName(variant.name);
  const out: Record<string, string> = {};
  for (const a of axes) {
    const hit = parts.find((p) => a.values.includes(p));
    if (hit) out[a.label] = hit;
  }
  return out;
}

export type PriceView = {
  /** The price the client pays (retail), or Price on Application. */
  client: string;
  poa: boolean;
  /** For people who can see costs. Null when the cost is not known. */
  cost: string | null;
  margin: string | null;
};

/** What the facts panel shows for one option. A $0 or missing retail price is Price on Application, never $0. */
export function priceView(v: Pick<DetailVariant, "retailCents" | "costCents">): PriceView {
  const poa = isPriceOnApplication(v.retailCents);
  const cost = v.costCents != null && v.costCents > 0 ? v.costCents : null;
  let margin: string | null = null;
  if (!poa && cost != null && v.retailCents! > cost) {
    const pct = Math.round(((v.retailCents! - cost) / v.retailCents!) * 1000) / 10;
    margin = `${formatMoney(v.retailCents! - cost)} (${Number(pct.toFixed(1))}%)`;
  }
  return { client: poa ? POA_LABEL : formatMoney(v.retailCents), poa, cost: cost == null ? null : formatMoney(cost), margin };
}

/** "From $1,200" style line across every option, for the heading before an option is chosen. */
export function priceSpread(variants: readonly Pick<DetailVariant, "retailCents">[]): string {
  const known = variants.map((v) => v.retailCents).filter((c): c is number => !isPriceOnApplication(c));
  if (!known.length) return POA_LABEL;
  const min = Math.min(...known);
  const max = Math.max(...known);
  return min === max ? formatMoney(min) : `${formatMoney(min)} to ${formatMoney(max)}`;
}

// ----- Size -----

const metres = (mm: number) => `${Number((Math.ceil(mm / 100) / 10).toFixed(1))} m`;

/** "W 2400 x D 950 x H 780 mm", with whatever sizes are known. Null with none. */
export function dimensionsText(size: { widthMm: number | null; depthMm: number | null; heightMm: number | null }): string | null {
  const parts = [size.widthMm ? `W ${size.widthMm}` : null, size.depthMm ? `D ${size.depthMm}` : null, size.heightMm ? `H ${size.heightMm}` : null].filter(Boolean);
  return parts.length ? `${parts.join(" x ")} mm` : null;
}

/**
 * The smallest room a piece suits, by the same rule as the room fit check: its width along one wall and its depth
 * plus a walkway along the other. Null without both sizes, or for finishes and other things that are not placed.
 */
export function scaleNote(size: { widthMm: number | null; depthMm: number | null }, placeable: boolean, flat = false): string | null {
  if (!placeable || !size.widthMm || !size.depthMm) return null;
  const need = size.depthMm + (flat ? 0 : WALKWAY_MM);
  const long = Math.max(size.widthMm, need);
  const short = Math.min(size.widthMm, need);
  return `Fits rooms from ${metres(long)} by ${metres(short)}${flat ? "" : ", with a walkway in front"}`;
}

// ----- Words for time -----

/** "In stock", "About 6 weeks" or "10 days". Null when unknown. Noted words from the supplier page win. */
export function leadTimeText(noted: string | null | undefined, days: number | null | undefined): string | null {
  const n = (noted ?? "").trim();
  if (n) return n.charAt(0).toUpperCase() + n.slice(1);
  if (days == null) return null;
  if (days <= 0) return "In stock";
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  return `About ${Math.round(days / 7)} weeks`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const brisbane = (d: Date) => new Date(d.getTime() + 10 * 3_600_000); // Brisbane has no daylight saving.
const dayNumber = (d: Date) => Math.floor(brisbane(d).getTime() / 86_400_000);

/** "Today 2:14 am", "Monday 2:14 am" within the week, otherwise "14 Dec 2026". Brisbane time, like every date here. */
export function whenText(at: Date, now: Date = new Date()): string {
  const b = brisbane(at);
  const h = b.getUTCHours();
  const time = `${h % 12 || 12}:${String(b.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  const ago = dayNumber(now) - dayNumber(at);
  if (ago === 0) return `Today ${time}`;
  if (ago === 1) return `Yesterday ${time}`;
  if (ago > 1 && ago < 7) return `${WEEKDAYS[b.getUTCDay()]} ${time}`;
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" }).format(at);
}

/** "Today, 2:14 pm" or "Monday, 2:14 pm" within the week, otherwise "14 Dec 2026". For a Catalogue Updated label. */
export function updatedText(at: Date, now: Date = new Date()): string {
  return whenText(at, now).replace(/^([A-Za-z]+) (\d)/, "$1, $2");
}

// ----- Price history -----

export type PricePoint = { at: Date; cents: number };

/** One option's retail prices over time, oldest first, without Price on Application entries. */
export function pricePoints(history: readonly { variantId: string; capturedAt: Date; retailCents: number | null }[], variantId: string): PricePoint[] {
  return history
    .filter((h) => h.variantId === variantId && !isPriceOnApplication(h.retailCents))
    .map((h) => ({ at: h.capturedAt, cents: h.retailCents! }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The SVG points of a sparkline across a box, with the earliest price at the left. Empty with fewer than two prices. */
export function sparkline(points: readonly PricePoint[], width: number, height: number, pad = 4): { x: number; y: number }[] {
  if (points.length < 2) return [];
  const t0 = points[0].at.getTime();
  const span = points[points.length - 1].at.getTime() - t0 || 1;
  const lo = Math.min(...points.map((p) => p.cents));
  const hi = Math.max(...points.map((p) => p.cents));
  const range = hi - lo || 1;
  return points.map((p) => ({
    x: Math.round((pad + ((p.at.getTime() - t0) / span) * (width - pad * 2)) * 10) / 10,
    y: Math.round((hi === lo ? height / 2 : pad + (1 - (p.cents - lo) / range) * (height - pad * 2)) * 10) / 10,
  }));
}
