import type { ScaleInfo } from "./geometry";

// The maths behind a plan's scale: how many millimetres one unit of the drawing is, how sure that is, and how to
// set it again from one length the designer knows. Pure, so the reader, the editor and the tests share it.

export type Point = { x: number; y: number };

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// Samples that sit within this share of the middle value are said to agree.
export const AGREE_WITHIN = 0.08;

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * Millimetres per drawing unit from several printed sizes. Uses the middle value so one misread size cannot drag the
 * scale, then reports how many samples agree with it and how far apart those were.
 */
export function scaleFromSamples(samples: number[]): { mmPerUnit: number; agreeing: number; spread: number } | null {
  const usable = samples.filter((s) => Number.isFinite(s) && s > 0);
  const mid = middle(usable);
  if (mid === null) return null;
  const agreeing = usable.filter((s) => Math.abs(s - mid) / mid <= AGREE_WITHIN);
  const spread = agreeing.length > 1 ? (Math.max(...agreeing) - Math.min(...agreeing)) / mid : 0;
  return { mmPerUnit: middle(agreeing) ?? mid, agreeing: agreeing.length, spread: Math.round(spread * 1000) / 1000 };
}

/**
 * The factor to multiply the whole plan by so a length drawn at drawnMm becomes realMm. Null when either length is
 * not usable, or the change is so large it is more likely a typing slip (more than 20 times either way).
 */
export function referenceFactor(drawnMm: number, realMm: number): number | null {
  if (!Number.isFinite(drawnMm) || !Number.isFinite(realMm) || drawnMm < 50 || realMm < 100 || realMm > 100_000) return null;
  const factor = realMm / drawnMm;
  if (factor < 0.05 || factor > 20) return null;
  return factor;
}

const lengthPattern = /^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/;

// Reads a length typed by a designer: millimetres by default, metres when it has a point or ends in m.
// "4200", "4,200 mm", "4.2" and "4.2 m" are all 4,200 mm.
export function parseLength(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/,/g, "");
  const found = t.match(lengthPattern);
  if (!found) return null;
  const value = Number(found[1]);
  const unit = found[2] ?? (found[1].includes(".") || value < 50 ? "m" : "mm");
  const mm = unit === "m" ? value * 1000 : unit === "cm" ? value * 10 : value;
  return mm >= 100 && mm <= 100_000 ? Math.round(mm) : null;
}

export const metresText = (mm: number) => `${Number((mm / 1000).toFixed(2))} m`;
const percent = (share: number) => `${Math.max(1, Math.round(share * 100))}%`;

/** One plain sentence saying where the plan's sizes came from. */
export function describeScale(info: ScaleInfo | undefined, scaleConfirmed: boolean): string {
  if (!info) return scaleConfirmed ? "Sizes are as drawn and saved." : "The size of this plan is a guess. Set the scale from a length you know.";
  if (info.source === "reference") return info.referenceMm ? `Set by you from a length of ${metresText(info.referenceMm)}.` : "Set by you from a length you measured.";
  if (info.source === "printed") {
    const count = info.samples === 1 ? "1 printed size" : `${info.samples} printed sizes`;
    return info.samples > 1 ? `Measured from ${count}, which agree within ${percent(info.spread)}.` : `Measured from ${count} on the plan.`;
  }
  if (info.source === "overall") return "Measured from the overall width printed on the plan.";
  return "A guess, as no sizes are printed. Set the scale from a length you know.";
}

/** How far the scale can be trusted, for the label beside it. */
export function scaleTrust(info: ScaleInfo | undefined, scaleConfirmed: boolean): "good" | "fair" | "guess" {
  if (!info) return scaleConfirmed ? "good" : "guess";
  if (info.source === "reference") return "good";
  if (info.source === "printed") return info.samples >= 2 && info.spread <= AGREE_WITHIN ? "good" : "fair";
  if (info.source === "overall") return "fair";
  return "guess";
}

// ----- Room confidence -----

export type RoomReadInput = {
  name: string;
  // The room's drawn size in millimetres, after the scale is applied.
  widthMm: number;
  depthMm: number;
  areaM2: number;
  // The size printed on the plan, if any, longer side first.
  printed: { lengthMm: number; widthMm: number } | null;
  // How sure the reader said it was, from 0 to 1, if it said.
  reported?: number | null;
  scaleSource: ScaleInfo["source"];
};

// Usual floor areas in square metres for common rooms, so a room far outside them is flagged.
const usualArea: [RegExp, number, number][] = [
  [/\b(bed|bedroom|master|guest|nursery)\b/i, 6, 40],
  [/\b(ensuite|en suite|bath|bathroom|shower)\b/i, 2, 20],
  [/\b(wc|toilet|powder)\b/i, 0.8, 6],
  [/\b(laundry|ldry)\b/i, 1.5, 15],
  [/\b(kitchen)\b/i, 5, 50],
  [/\b(living|lounge|family|rumpus|media)\b/i, 8, 90],
  [/\b(dining)\b/i, 6, 50],
  [/\b(robe|wir)\b/i, 0.8, 15],
  [/\b(garage)\b/i, 14, 90],
];

const known = /bed|master|guest|nursery|ensuite|en suite|bath|shower|wc|toilet|powder|laundry|ldry|kitchen|pantry|scullery|butler|living|lounge|family|rumpus|media|theatre|dining|study|office|library|den|robe|wir|garage|entry|foyer|hall|alfresco|deck|patio|balcony|terrace|porch|verandah|veranda|store|storage|linen|meals|games|retreat|sitting|courtyard/i;

export const NEEDS_CHECK_BELOW = 0.7;

/**
 * A score from 0 to 1 for how far a redrawn room can be trusted, with a plain reason for each thing that lowers it.
 * Rooms under 0.7 are flagged to check.
 */
export function roomConfidence(input: RoomReadInput): { confidence: number; reasons: string[]; needsCheck: boolean } {
  let score = typeof input.reported === "number" && Number.isFinite(input.reported) ? Math.max(0.2, Math.min(1, input.reported)) : 0.9;
  const reasons: string[] = [];
  if (input.printed) {
    const drawnLong = Math.max(input.widthMm, input.depthMm);
    const drawnShort = Math.min(input.widthMm, input.depthMm);
    const off = Math.max(Math.abs(drawnLong - input.printed.lengthMm) / input.printed.lengthMm, Math.abs(drawnShort - input.printed.widthMm) / input.printed.widthMm);
    if (off > 0.1) {
      score -= off > 0.25 ? 0.4 : 0.25;
      reasons.push(`The drawn size is ${percent(off)} away from the size printed on the plan.`);
    }
  } else {
    score -= 0.1;
    reasons.push("No size is printed for this room, so it is measured from the drawing.");
  }
  if (input.scaleSource === "guess") {
    score -= 0.25;
    reasons.push("The plan's scale is a guess.");
  }
  if (!known.test(input.name)) {
    score -= 0.1;
    reasons.push("The room's name was not one we know, so check it.");
  }
  const rule = usualArea.find(([pattern]) => pattern.test(input.name));
  if (rule && (input.areaM2 < rule[1] || input.areaM2 > rule[2])) {
    score -= 0.2;
    reasons.push(`${input.areaM2} m² is ${input.areaM2 < rule[1] ? "small" : "large"} for this kind of room.`);
  }
  if (typeof input.reported === "number" && input.reported < 0.6) reasons.push("The drawing was hard to read here.");
  const confidence = Math.round(Math.max(0, Math.min(1, score)) * 100) / 100;
  return { confidence, reasons: reasons.slice(0, 4), needsCheck: confidence < NEEDS_CHECK_BELOW };
}

export const confidenceWord = (confidence: number) => (confidence >= 0.85 ? "Sure" : confidence >= NEEDS_CHECK_BELOW ? "Fairly Sure" : "Check This Room");
