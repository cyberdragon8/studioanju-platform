// Draws the sample room shown on the Photo Tour page before a project has its own tour, and saves it to
// public/tour. It is drawn from an invented plan (lib/tour/sample.ts) with the same renderer the background job uses
// for each room's plain view, in warm colours, softened a little so it reads as a picture rather than a diagram.
//
// Usage: pnpm tsx scripts/tour-sample.ts
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { renderBasePanorama } from "../lib/tour/base-render";
import { SAMPLE_PALETTE, SAMPLE_PIECES, SAMPLE_PLAN, SAMPLE_SRC, SAMPLE_STAND } from "../lib/tour/sample";

async function main() {
  const width = 4096;
  const pixels = renderBasePanorama(SAMPLE_PLAN, SAMPLE_STAND, SAMPLE_PIECES, width, SAMPLE_PALETTE);
  const out = join(process.cwd(), "public", SAMPLE_SRC);
  mkdirSync(dirname(out), { recursive: true });
  await sharp(Buffer.from(pixels.data.buffer, pixels.data.byteOffset, pixels.data.length), { raw: { width: pixels.width, height: pixels.height, channels: 3 } })
    .blur(0.8)
    .modulate({ brightness: 1.02, saturation: 1.05 })
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(out);
  console.log(`Saved ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
