import { formatMoney } from "@/lib/pricing/money";

// Plain logic behind comparing schemes, swapping pieces and spotting a render that no longer matches its
// scheme. No database here, so it can be tested on its own.

/** The change in cents from the current piece to an alternative, for the piece's quantity. Null when either is unpriced. */
export function priceDelta(currentCents: number | null | undefined, alternativeCents: number | null | undefined, quantity = 1): number | null {
  if (currentCents == null || alternativeCents == null) return null;
  return (alternativeCents - currentCents) * Math.max(1, quantity);
}

/** "+$120", "-$80" or "Same price". */
export function formatDelta(cents: number): string {
  if (cents === 0) return "Same price";
  return `${cents > 0 ? "+" : "-"}${formatMoney(Math.abs(cents))}`;
}

/** What swapping to an alternative does to the client price and the studio margin. */
export function swapDeltas(
  current: { sellCents: number | null; marginExGstCents: number | null } | null,
  alternative: { sellCents: number | null; marginExGstCents: number | null },
  quantity: number,
): { price: number | null; margin: number | null } {
  if (!current) return { price: null, margin: null };
  return { price: priceDelta(current.sellCents, alternative.sellCents, quantity), margin: priceDelta(current.marginExGstCents, alternative.marginExGstCents, quantity) };
}

export type RenderedReference = { variantId?: string; productName: string };
export type CurrentPiece = { variantId: string | null; productName: string | null };

const sameSet = (a: string[], b: string[]) => {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((v) => right.has(v));
};

/**
 * Whether a finished render no longer shows the scheme's current pieces, for example after a swap or a re-pick.
 * Renders record the product variants they were made from. Renders made before that was recorded are compared
 * by product name instead. A render that recorded nothing is never called out of date.
 */
export function renderIsStale(references: RenderedReference[], pieces: CurrentPiece[]): boolean {
  if (!references.length) return false;
  if (references.every((r) => r.variantId)) {
    return !sameSet(
      references.map((r) => r.variantId!),
      pieces.flatMap((p) => (p.variantId ? [p.variantId] : [])),
    );
  }
  const name = (n: string) => n.trim().toLowerCase();
  return !sameSet(
    references.map((r) => name(r.productName)),
    pieces.flatMap((p) => (p.variantId && p.productName ? [name(p.productName)] : [])),
  );
}

export type ComparablePiece = { id: string; name: string; productType: string };

/**
 * Lines up the pieces of several schemes as rows, so the sofa of each scheme sits beside the others. Pieces are
 * matched by name, then by product type when the names differ. Rows keep the order they first appear in.
 */
export function compareRows<P extends ComparablePiece>(schemes: { id: string; pieces: P[] }[]): { key: string; name: string; productType: string; cells: (P | null)[] }[] {
  const rows: { key: string; name: string; productType: string; cells: (P | null)[] }[] = [];
  const norm = (s: string) => s.trim().toLowerCase();
  for (const [col, scheme] of schemes.entries()) {
    for (const piece of scheme.pieces) {
      const row =
        rows.find((r) => r.cells[col] == null && norm(r.name) === norm(piece.name)) ??
        rows.find((r) => r.cells[col] == null && r.productType === piece.productType && !schemes[col].pieces.some((p) => norm(p.name) === norm(r.name)));
      if (row) row.cells[col] = piece;
      else {
        const cells: (P | null)[] = schemes.map(() => null);
        cells[col] = piece;
        rows.push({ key: `${norm(piece.name)}-${rows.length}`, name: piece.name, productType: piece.productType, cells });
      }
    }
  }
  return rows;
}

/** Each total less the cheapest, so the cheapest reads 0. */
export function differenceFromCheapest(totals: number[]): number[] {
  if (!totals.length) return [];
  const cheapest = Math.min(...totals);
  return totals.map((t) => t - cheapest);
}

// ----- Live progress -----

export const STARTING = "Getting started";
export const RENDERING = "Rendering the room";

export type SchemeStatus = "proposing" | "ready" | "failed" | "chosen" | "set_aside";
// checking: the finished render is being checked against the products. The page keeps watching until it is done.
export type SchemeState = { id: string; status: SchemeStatus; progress: string | null; rendering: boolean; checking?: boolean };

/** Still being worked on: proposing, re-picking or rendering. */
export const stillWorking = (s: Pick<SchemeState, "status" | "progress" | "rendering">) => s.status === "proposing" || s.rendering || Boolean(s.progress);

/** Worth asking the server about again: still being worked on, or its render is still being checked. */
export const worthWatching = (s: Pick<SchemeState, "status" | "progress" | "rendering" | "checking">) => stillWorking(s) || Boolean(s.checking);

/** A fingerprint of what would change the page, so it is refreshed only when a scheme moves on. */
export const stateSignature = (states: SchemeState[]) =>
  states
    .map((s) => `${s.id}:${s.status}:${s.rendering ? "r" : ""}${s.progress ? "p" : ""}${s.checking ? "c" : ""}`)
    .sort()
    .join("|");

/** How long to wait before asking again: every 2 seconds for a minute, then every 6. */
export const pollDelay = (elapsedMs: number) => (elapsedMs < 60_000 ? 2000 : 6000);

/** "Choosing the sofa (3 of 9)". */
export const choosingText = (pieceName: string, done: number, total: number) => `Choosing the ${pieceName.trim().toLowerCase()} (${done} of ${total})`;

// ----- Pieces with no product -----

/** "10 of 11 pieces priced", or "All 11 pieces priced". */
export function pricedText(priced: number, total: number): string {
  if (!total) return "No pieces yet";
  if (priced === total) return total === 1 ? "The piece is priced" : `All ${total} pieces priced`;
  return `${priced} of ${total} ${total === 1 ? "piece" : "pieces"} priced`;
}

/** How many pieces have a product with a client price, and how many have none, for the totals. */
export function pricedCount(pieces: { product: { figures: { sellCents: number | null } } | null }[]): { priced: number; gaps: number; total: number } {
  const priced = pieces.filter((p) => p.product && p.product.figures.sellCents != null).length;
  return { priced, gaps: pieces.filter((p) => !p.product).length, total: pieces.length };
}

/** The catalogue, filtered to the piece's type, ready to choose a product for it. */
export function findProductHref(input: { projectId: string; schemeId: string; pieceId: string; productType: string }): string {
  const params = new URLSearchParams({ type: input.productType, piece: input.pieceId, scheme: input.schemeId, project: input.projectId });
  return `/catalogue?${params.toString()}`;
}
