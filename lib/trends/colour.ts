// Colour distance for trend themes and finishes. Pure, and safe in the browser.

const HEX = /^#?([0-9a-f]{6})$/i;

export const isHexColour = (value: string | null | undefined): value is string => Boolean(value && HEX.test(value.trim()));

/** A hex colour as #rrggbb in lower case, or null when it is not one. */
export function cleanHex(value: string | null | undefined): string | null {
  const m = value?.trim().match(HEX);
  return m ? `#${m[1].toLowerCase()}` : null;
}

function toLab(hex: string): [number, number, number] {
  const v = parseInt(hex.replace("#", ""), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = channel((v >> 16) & 255);
  const g = channel((v >> 8) & 255);
  const b = channel(v & 255);
  // sRGB to XYZ (D65), scaled to the white point.
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/**
 * How far apart two colours look (CIE76 delta E). About 2 is a just noticeable difference, 10 clearly different but
 * related, 30 and over unrelated. Infinity when either is not a hex colour.
 */
export function colourDistance(a: string | null | undefined, b: string | null | undefined): number {
  const x = cleanHex(a);
  const y = cleanHex(b);
  if (!x || !y) return Infinity;
  const [l1, a1, b1] = toLab(x);
  const [l2, a2, b2] = toLab(y);
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}
