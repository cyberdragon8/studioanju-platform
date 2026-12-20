// Plain logic for checking a finished render against the products it should show: how many of each piece to ask
// for, what the vision model's answer means, and how to say the result. No database or AI here, so it can be tested.

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** "two" for 2, "14" for 14. */
export const countWord = (n: number) => WORDS[n] ?? String(n);

/** The plural of a piece name: "armchairs", "benches", "bookshelves" are not attempted; names already plural stay. */
export function pluralise(name: string): string {
  const n = name.trim();
  const lower = n.toLowerCase();
  if (/(s|ss|sh|ch|x|z)$/.test(lower)) return /ss$|sh$|ch$|x$|z$/.test(lower) ? `${n}es` : n;
  if (/[^aeiou]y$/.test(lower)) return `${n.slice(0, -1)}ies`;
  return `${n}s`;
}

/** How many of a piece the render must show. Quantities below one, or not whole, count as one. */
export const pieceCount = (quantity: number | null | undefined) => (Number.isFinite(quantity) && (quantity as number) >= 1 ? Math.floor(quantity as number) : 1);

/** "exactly one sofa", "two armchairs". The first phrase of a list carries "exactly". */
export function countPhrase(quantity: number | null | undefined, name: string, exactly = false): string {
  const count = pieceCount(quantity);
  const label = name.trim().toLowerCase();
  return `${exactly ? "exactly " : ""}${countWord(count)} ${count === 1 ? label : pluralise(label)}`;
}

/** "exactly one sofa, two armchairs and one coffee table". Empty when there is nothing listed. */
export function countList(items: { quantity: number | null | undefined; name: string }[]): string {
  const phrases = items.map((item, i) => countPhrase(item.quantity, item.name, i === 0));
  if (phrases.length <= 1) return phrases[0] ?? "";
  return `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
}

// ----- The check result -----

export type CheckPiece = { label: string; productName: string; quantity: number; variantId?: string };
export type PieceVerdict = { label: string; productName: string; variantId?: string; matches: boolean | null; reason: string };
export type ExtraItem = { item: string; count: number };
export type RenderCheck = { pieces: PieceVerdict[]; extras: ExtraItem[] };

/** What the vision model is asked to return. Pieces are numbered from 1 in the order they were shown. */
export type RawCheck = { pieces: { piece: number; matches: boolean; reason: string }[]; extras: { item: string; count: number }[] };

const tidy = (text: string, max: number) => text.replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Turns the model's answer into a verdict per listed piece and a short list of extras. A piece the model did not
 * answer for is marked not checked (matches null), never assumed to match. Answers for numbers that were not shown
 * are dropped. Extras are tidied, merged when named twice, and counted from 1 to 20.
 */
export function parseCheck(raw: RawCheck, pieces: CheckPiece[]): RenderCheck {
  const verdicts = pieces.map((p, i): PieceVerdict => {
    const answer = raw.pieces.find((a) => a.piece === i + 1);
    const base = { label: p.label, productName: p.productName, ...(p.variantId ? { variantId: p.variantId } : {}) };
    if (!answer || typeof answer.matches !== "boolean") return { ...base, matches: null, reason: "Not checked" };
    return { ...base, matches: answer.matches, reason: tidy(answer.reason ?? "", 200) };
  });
  const merged = new Map<string, ExtraItem>();
  for (const e of raw.extras ?? []) {
    const item = tidy(String(e.item ?? ""), 80)
      .replace(/^(an?|the|extra|additional|\d+)\s+/i, "")
      .replace(/^(extra|additional)\s+/i, "")
      .toLowerCase();
    if (!item) continue;
    const count = Math.max(1, Math.min(20, Math.round(Number(e.count) || 1)));
    const seen = merged.get(item);
    merged.set(item, { item, count: seen ? Math.min(20, seen.count + count) : count });
  }
  return { pieces: verdicts, extras: [...merged.values()].slice(0, 12) };
}

/** "2 extra armchairs", "extra floor lamp". Names given in the plural for one are left as they are. */
export function extraText(e: ExtraItem): string {
  return e.count > 1 ? `${e.count} extra ${pluralise(e.item)}` : `extra ${e.item}`;
}

export type CheckSummary = { tone: "good" | "warn" | "muted"; text: string; extras: string | null; mismatched: PieceVerdict[] };

/** "All 10 pieces match" or "2 pieces don't match", plus the extras in a line. */
export function summariseCheck(check: RenderCheck): CheckSummary {
  const mismatched = check.pieces.filter((p) => p.matches === false);
  const checked = check.pieces.filter((p) => p.matches !== null);
  const extras = check.extras.length ? `Also shows ${check.extras.map(extraText).join(", ")}` : null;
  if (mismatched.length) {
    return { tone: "warn", text: `${mismatched.length} ${mismatched.length === 1 ? "piece doesn't" : "pieces don't"} match`, extras, mismatched };
  }
  if (!checked.length) return { tone: "muted", text: "Not checked", extras, mismatched };
  const all = checked.length === check.pieces.length;
  const text = all ? (checked.length === 1 ? "The piece matches" : `All ${checked.length} pieces match`) : `${checked.length} of ${check.pieces.length} pieces match`;
  return { tone: extras ? "warn" : "good", text, extras, mismatched };
}

/** "Sofa doesn't look like the Ashley Slipcover Sofa". */
export const mismatchText = (p: PieceVerdict) => `${p.label} doesn't look like the ${p.productName}`;

/** The instruction for redrawing one piece that came out wrong, kept with the new render as its notes. */
export function redrawNote(p: PieceVerdict, quantity: number): string {
  return [
    `In image 1 the ${p.label.toLowerCase()} does not match the real product${p.reason && p.reason !== "Not checked" ? `: ${p.reason.replace(/\.$/, "")}` : ""}.`,
    `Redraw it so it matches the product photo exactly, showing ${countPhrase(quantity, p.label, true)}.`,
  ].join(" ");
}

/** The instruction for taking out what should not be there, kept with the new render as its notes. */
export const extrasNote = (extras: ExtraItem[]) => `Remove ${extras.map(extraText).join(", ")}.`;
