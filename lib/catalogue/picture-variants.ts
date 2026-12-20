import { createHash } from "node:crypto";
import sharp from "sharp";

// Resized copies of every stored catalogue picture, so pages load fast without giving up quality. Each stored picture
// gets three high quality WebP copies: a thumbnail for grids, search and the quick view (tiles are 250 to 400 CSS
// pixels, so 800 is sharp on a retina screen), and medium and large for the product page, presentations and PDFs,
// picked by the screen's pixel density. It also gets its own size, a tiny blurred preview shown while it loads and
// its main colour. The original is always kept for full size viewing and download. No database or storage here, so
// the tests can check the rules and the output.

export const PICTURE_SIZES = {
  thumb: { width: 800, quality: 84 },
  medium: { width: 1600, quality: 88 },
  large: { width: 2400, quality: 90 },
} as const;
export type PictureSize = keyof typeof PICTURE_SIZES;

/** Bumped when the sizes or quality change, so new copies get new names and old links never show a stale copy. */
export const VARIANT_VERSION = 2;

/** The name part of a small copy: the picture's content fingerprint, its size and the version. */
const NAME = /^([0-9a-f]{32})-(thumb|medium|large)-v(\d+)\.webp$/;
const PATH = /^studios\/([0-9a-f-]{36})\/pictures\/([^/]+)$/;

/** A short fingerprint of a picture's bytes. The same picture always gives the same fingerprint. */
export function contentKey(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 32);
}

/** The file name of one small copy, made from the picture's content, so a copy never changes once written. */
export function variantName(key: string, size: PictureSize): string {
  if (!/^[0-9a-f]{32}$/.test(key)) throw new Error("A picture key is 32 lower case hex characters");
  return `${key}-${size}-v${VARIANT_VERSION}.webp`;
}

/** Where a small copy is kept: in the studio's own pictures folder. */
export function variantPathname(studioId: string, key: string, size: PictureSize): string {
  return `studios/${studioId}/pictures/${variantName(key, size)}`;
}

/** True for a name a small copy can have, and nothing else (no slashes, no other folders). */
export const isVariantName = (name: string) => NAME.test(name);

/** The studio and name of a small copy's stored path, or null for any other path. Used to build and check links. */
export function parseVariantPathname(pathname: string): { studioId: string; name: string } | null {
  const match = pathname.match(PATH);
  return match && isVariantName(match[2]) ? { studioId: match[1], name: match[2] } : null;
}

/** The size a copy comes out at: never wider than asked, never enlarged, same shape as the original. */
export function fittedSize(width: number, height: number, maxWidth: number): { width: number; height: number } {
  if (width <= maxWidth) return { width, height };
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) };
}

export type MadeVariants = {
  key: string;
  thumb: Buffer;
  medium: Buffer;
  large: Buffer;
  /** The original's size, turned upright. */
  width: number;
  height: number;
  /** A data address of a 16 pixel wide WebP, a hundred or so bytes. */
  blur: string;
  /** The picture's main colour as #rrggbb. */
  colour: string;
};

// Pictures much larger than this are not real product photos and would take too long to read.
const MAX_INPUT_PIXELS = 60_000_000;
const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** Makes both small copies, the preview and the colour from a stored picture's bytes. Throws if it cannot be read. */
export async function makeVariants(bytes: Buffer): Promise<MadeVariants> {
  const source = () => sharp(bytes, { failOn: "none", limitInputPixels: MAX_INPUT_PIXELS, autoOrient: true });
  const meta = await source().metadata();
  const width = meta.autoOrient?.width ?? meta.width;
  const height = meta.autoOrient?.height ?? meta.height;
  if (!width || !height) throw new Error("The picture has no size");
  // Never enlarged: a picture narrower than a size keeps its own size. A light sharpen after shrinking keeps edges
  // and fabric texture crisp. Colours are converted to sRGB and the sRGB profile is kept, so they look the same in
  // every browser. smartSubsample keeps fine coloured detail such as text on packaging from bleeding.
  const copy = (size: PictureSize) => {
    const { width: target, quality } = PICTURE_SIZES[size];
    const shrink = width > target;
    let pipeline = source().resize({ width: target, withoutEnlargement: true, kernel: "lanczos3" });
    if (shrink) pipeline = pipeline.sharpen({ sigma: 0.5 });
    return pipeline.withIccProfile("srgb").webp({ quality, effort: 5, smartSubsample: true }).toBuffer();
  };
  // The preview and the colour are worked out on a white background, the colour of the cards they sit on, so a
  // cut-out product does not show as black.
  const small = await source().resize({ width: 32, height: 32, fit: "inside" }).flatten({ background: "#ffffff" }).toBuffer();
  const [thumb, medium, large, blurBytes, stats] = await Promise.all([
    copy("thumb"),
    copy("medium"),
    copy("large"),
    sharp(small).resize({ width: 16, height: 16, fit: "inside" }).webp({ quality: 40, effort: 4 }).toBuffer(),
    sharp(small).stats(),
  ]);
  const { r, g, b } = stats.dominant;
  return { key: contentKey(bytes), thumb, medium, large, width, height, blur: `data:image/webp;base64,${blurBytes.toString("base64")}`, colour: `#${hex(r)}${hex(g)}${hex(b)}` };
}
