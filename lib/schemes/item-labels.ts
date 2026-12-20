// Where to put a scheme item's number on its room picture. The picture's description (lib/pictures/understanding.ts)
// lists each piece seen with its type and where it is in words, such as "left, against the back wall". A piece is
// matched to a scheme item of the same type, and its words give a rough spot. A piece whose words name no side is
// left without a number, so a number is never guessed into the middle. Pure, so it can be tested.

/** A spot on the picture, each from 0 to 1: x across from the left, y down from the top. */
export type Spot = { x: number; y: number };

const SIDES: [RegExp, number][] = [
  [/\bfar left\b/, 0.12],
  [/\bfar right\b/, 0.88],
  [/\b(left|left hand|left side)\b/, 0.24],
  [/\b(right|right hand|right side)\b/, 0.76],
  [/\b(centre|center|middle|central|centred|centered)\b/, 0.5],
];

const HEIGHTS: [RegExp, number][] = [
  [/\b(ceiling|hanging|pendant|overhead|above)\b/, 0.14],
  [/\b(top|upper)\b/, 0.22],
  [/\b(on the wall|wall mounted|mounted)\b/, 0.34],
  [/\b(floor|ground|rug|bottom|lower|foreground|front)\b/, 0.78],
  [/\b(back|background|rear|far wall)\b/, 0.5],
];

/** A rough spot from a piece's position words, or null when they name no side. */
export function spotFromPosition(position: string): Spot | null {
  const text = position.toLowerCase();
  const side = SIDES.find(([pattern]) => pattern.test(text));
  if (!side) return null;
  const height = HEIGHTS.find(([pattern]) => pattern.test(text));
  return { x: side[1], y: height ? height[1] : 0.62 };
}

// Numbers closer than this, across and down, are moved apart so they never sit on top of each other.
const MIN_GAP = 0.09;

/**
 * Each item's spot by item id. Items are matched in order to the picture's pieces of the same type, each piece used
 * once. Items with no matching piece, or whose piece names no side, are left out.
 */
export function matchSpots(items: { id: string; productType: string }[], pieces: { type: string; position: string }[]): Record<string, Spot> {
  const used = new Set<number>();
  const spots: Record<string, Spot> = {};
  const placed: Spot[] = [];
  for (const item of items) {
    const index = pieces.findIndex((p, i) => !used.has(i) && p.type === item.productType);
    if (index < 0) continue;
    used.add(index);
    const spot = spotFromPosition(pieces[index].position);
    if (!spot) continue;
    // Step down (or up near the bottom) until clear of the numbers already placed.
    let { x, y } = spot;
    for (let tries = 0; tries < 6 && placed.some((p) => Math.abs(p.x - x) < MIN_GAP && Math.abs(p.y - y) < MIN_GAP); tries++) {
      y = y + MIN_GAP > 0.92 ? y - MIN_GAP * (tries + 1) : y + MIN_GAP;
      if (tries >= 3) x = Math.min(0.92, x + MIN_GAP);
    }
    const clear = { x: Math.max(0.06, Math.min(0.94, x)), y: Math.max(0.08, Math.min(0.92, y)) };
    placed.push(clear);
    spots[item.id] = clear;
  }
  return spots;
}
