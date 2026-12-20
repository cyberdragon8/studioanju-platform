import "server-only";
import sharp from "sharp";
import { blendSeam, rollPixels, settlePoles, type Pixels } from "./geometry";

// Turning the captured view into what the image model is sent, and the model's answer into the stored panorama.
// The geometry of each step lives in lib/tour/geometry.ts, where it is tested.

// The stored panorama. Wide enough to stay sharp on an iPad held in landscape, small enough for a phone's graphics
// memory (two are held at once while moving between rooms).
export const PANORAMA_WIDTH = 4096;
export const PANORAMA_HEIGHT = 2048;
// What the image model is sent: its own canvas size for a 2:1 picture, so nothing is lost or invented by resizing.
const MODEL_INPUT_WIDTH = 2048;

async function decode(bytes: Buffer, width: number): Promise<Pixels> {
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .resize(width, width / 2, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height, channels: info.channels };
}

const encode = (pixels: Pixels, quality: number) =>
  sharp(Buffer.from(pixels.data.buffer, pixels.data.byteOffset, pixels.data.length), { raw: { width: pixels.width, height: pixels.height, channels: pixels.channels as 3 } })
    .jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toBuffer();

// The captured view, turned sideways so the chosen direction sits in the middle. `fraction` is the share of the
// width to roll by (from rollForYaw divided by the width), so the same turn can be undone at any size.
export async function prepareBase(captured: Buffer, fraction: number): Promise<Buffer> {
  const pixels = await decode(captured, MODEL_INPUT_WIDTH);
  return encode(rollPixels(pixels, fraction * pixels.width), 92);
}

// The model's picture made into the stored panorama: exactly 2:1, the join at its edges blended, turned back to
// face up the page in the middle, and the very top and bottom settled so they do not pinch or swirl.
export async function finishPanorama(generated: Buffer, fraction: number): Promise<Buffer> {
  const pixels = await decode(generated, PANORAMA_WIDTH);
  blendSeam(pixels, pixels.width * 0.012);
  const turned = rollPixels(pixels, -fraction * pixels.width);
  settlePoles(turned, turned.height * 0.025);
  return encode(turned, 86);
}

// The plain view drawn on the server (lib/tour/base-render.ts), as a JPEG like the one the 3D view captures.
export function encodeBase(pixels: Pixels): Promise<Buffer> {
  return encode(pixels, 92);
}
