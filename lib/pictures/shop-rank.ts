import type { PicturePiece } from "./understanding";

// Ordering catalogue products for one piece seen in a picture. The candidates arrive nearest look first from the
// vector index (same type only). Each is then scored on look, size and the piece's own colour and material words.
// Pure, so the ranking is unit tested with fixtures.

export type ShopCandidate = {
  productId: string;
  name: string;
  colour: string | null;
  materials: string | null;
  lookDescription: string | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
};

export const WEIGHTS = { look: 0.6, size: 0.25, words: 0.15 } as const;
/** A product whose size is far from the piece's (closeness below this) is left out. Unknown sizes are kept. */
export const SIZE_FLOOR = 0.5;

/** How close two sizes are, from 0 to 1, over the sides both know. Null when no side is known on both. */
export function sizeCloseness(piece: Pick<PicturePiece, "widthMm" | "depthMm" | "heightMm">, product: Pick<ShopCandidate, "widthMm" | "depthMm" | "heightMm">): number | null {
  const pairs = (["widthMm", "depthMm", "heightMm"] as const).flatMap((k) => {
    const a = piece[k];
    const b = product[k];
    return a && b && a > 0 && b > 0 ? [Math.min(a, b) / Math.max(a, b)] : [];
  });
  if (!pairs.length) return null;
  // The worst side counts most: a sofa the right width but twice as deep is not a match.
  return Math.min(...pairs) * 0.6 + (pairs.reduce((s, v) => s + v, 0) / pairs.length) * 0.4;
}

const words = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);

/** The share of the piece's colour and material words found in the product's words. */
export function wordMatch(piece: Pick<PicturePiece, "colour" | "material">, product: ShopCandidate): number {
  const wanted = [...new Set([...words(piece.colour), ...words(piece.material)])];
  if (!wanted.length) return 0;
  const have = new Set(words([product.name, product.colour ?? "", product.materials ?? "", product.lookDescription ?? ""].join(" ")));
  return wanted.filter((w) => have.has(w)).length / wanted.length;
}

export type RankedCandidate<T> = { candidate: T; score: number; size: number | null };

/** Scores and orders the candidates for a piece, dropping any far from its size. `candidates` is nearest look first. */
export function rankForPiece<T extends ShopCandidate>(piece: PicturePiece, candidates: T[], limit = 4): RankedCandidate<T>[] {
  const n = candidates.length;
  return candidates
    .map((candidate, i) => {
      const look = n <= 1 ? 1 : 1 - i / n;
      const size = sizeCloseness(piece, candidate);
      const score = WEIGHTS.look * look + WEIGHTS.size * (size ?? 0.5) + WEIGHTS.words * wordMatch(piece, candidate);
      return { candidate, score: Math.round(score * 1000) / 1000, size };
    })
    .filter((r) => r.size == null || r.size >= SIZE_FLOOR)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
