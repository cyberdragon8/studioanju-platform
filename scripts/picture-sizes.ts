// pnpm pictures:measure [sample]: measures what the resized picture copies save. Reads a random sample of
// stored product pictures (read only: one select, then Blob reads), makes the copies in memory and prints the bytes
// a 48 product grid page and a product page load before and after. Nothing is written anywhere.
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";
import { get } from "@vercel/blob";
import { makeVariants, PICTURE_SIZES } from "../lib/catalogue/picture-variants";

config({ path: ".env.local" });

const GRID_PAGE = 48;
const sample = Math.max(1, Math.min(200, Number(process.argv[2] ?? 60)));
const sql = neon(process.env.DATABASE_URL!);
const kb = (n: number) => `${Math.round(n / 1024).toLocaleString("en-AU")} KB`;

async function main() {
  const rows = (await sql`select pathname from (select distinct image_blob_pathname as pathname from products where image_blob_pathname is not null) held order by random() limit ${sample}`) as { pathname: string }[];
  let original = 0;
  let thumb = 0;
  let medium = 0;
  let large = 0;
  let measured = 0;
  for (const { pathname } of rows) {
    const file = await get(pathname, { access: "private" }).catch(() => null);
    if (!file || file.statusCode !== 200) continue;
    const bytes = Buffer.from(await new Response(file.stream).arrayBuffer());
    try {
      const made = await makeVariants(bytes);
      original += bytes.length;
      thumb += made.thumb.length;
      medium += made.medium.length;
      large += made.large.length;
      measured++;
    } catch {
      // Not a readable picture: left out of the sample.
    }
  }
  if (!measured) return console.log("No stored pictures could be read.");
  const per = (total: number) => total / measured;
  console.log(`Measured ${measured} stored pictures.`);
  const pct = (part: number) => `${Math.round((1 - part / original) * 100)}% smaller`;
  console.log(`Sizes: thumb ${PICTURE_SIZES.thumb.width} px q${PICTURE_SIZES.thumb.quality}, medium ${PICTURE_SIZES.medium.width} px q${PICTURE_SIZES.medium.quality}, large ${PICTURE_SIZES.large.width} px q${PICTURE_SIZES.large.quality}, never enlarged`);
  console.log(`Average picture: original ${kb(per(original))}, thumb ${kb(per(thumb))}, medium ${kb(per(medium))}, large ${kb(per(large))}`);
  console.log(`Grid page of ${GRID_PAGE}: before ${kb(per(original) * GRID_PAGE)}, after ${kb(per(thumb) * GRID_PAGE)} (${pct(thumb)})`);
  console.log(`Product page main picture: before ${kb(per(original))}, after ${kb(per(medium))} on a standard screen (${pct(medium)}), ${kb(per(large))} on a large retina screen (${pct(large)})`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
