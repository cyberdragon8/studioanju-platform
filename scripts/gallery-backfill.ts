// Get All Pictures for one supplier, run here instead of as a background job: reads the supplier's Shopify feed (one
// request per 250 products), or else its product pages a second apart up to the cap, and saves every product's full
// picture list. Safe to run more than once: lists that have not changed are left alone, and product pages already
// read are not read again, so a second run carries on where the first stopped.
//
//   pnpm exec tsx --conditions=react-server scripts/gallery-backfill.ts --studio <uuid> --supplier <uuid>
//   ... --cap 300      read at most 300 product pages this run (default 600; the feed is always read in full)
//   ... --copy         then copy the new pictures into storage here, by the same pace rules as the ingest pipeline
//   ... --dry          count only: says what would be read, fetches nothing, writes nothing
//
// Without --copy the pictures are copied by the ingest pipeline: Finish Processing on the supplier's page, or the
// nightly safety net. Needs DATABASE_URL (and BLOB_READ_WRITE_TOKEN with --copy) in .env.local, and the gallery
// migration (0050_product_galleries) to have run.
import { config } from "dotenv";

config({ path: ".env.local" });

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main() {
  const studioId = arg("studio") ?? "";
  const supplierId = arg("supplier") ?? "";
  if (!UUID.test(studioId) || !UUID.test(supplierId)) throw new Error("Give --studio <uuid> and --supplier <uuid>.");
  const cap = Math.max(1, Math.min(10_000, Number(arg("cap") ?? 600) || 600));
  const dry = process.argv.includes("--dry");

  const { galleriesReady } = await import("../lib/catalogue/gallery");
  if (!(await galleriesReady())) throw new Error("The gallery migration has not run yet (pnpm db:migrate).");
  const backfill = await import("../lib/catalogue/gallery-backfill");
  const { driveGalleryBackfill, backfillSummary } = await import("../lib/catalogue/gallery-backfill-driver");

  if (dry) {
    const { db } = await import("../lib/db");
    const { products } = await import("../lib/db/schema");
    const { count } = await import("drizzle-orm");
    const starts = await backfill.backfillStartUrls(studioId, supplierId);
    const [unread] = await db.select({ n: count() }).from(products).where(backfill.pagesToReadWhere(studioId, supplierId));
    console.log(`Start pages: ${starts.join(", ") || "none"}`);
    console.log(`Product pages not read for pictures yet: ${Number(unread?.n ?? 0).toLocaleString("en-AU")} (only read when the supplier has no Shopify feed, at most ${cap} this run).`);
    console.log(JSON.stringify(await backfill.galleryOverview(studioId, supplierId)));
    return;
  }

  const totals = await driveGalleryBackfill(
    {
      startUrls: () => backfill.backfillStartUrls(studioId, supplierId),
      feedPage: async (startUrl, page) => {
        const r = await backfill.backfillFeedPage(studioId, supplierId, startUrl, page);
        if (r.feed) console.log(`  feed page ${page}: ${r.products} products, ${r.read} in the catalogue, ${r.changed} with new pictures`);
        return r;
      },
      pagesBatch: async (limit) => {
        const r = await backfill.backfillPagesBatch(studioId, supplierId, limit);
        console.log(`  ${r.checked} product pages read, ${r.changed} with new pictures${r.stopped ? `; stopped: ${r.stopped}` : ""}`);
        return r;
      },
      pause: () => new Promise((resolve) => setTimeout(resolve, 1000)),
      finish: async () => {},
    },
    cap,
  );
  console.log(backfillSummary(totals));

  if (process.argv.includes("--copy")) {
    const { copyGalleryWhere } = await import("../lib/catalogue/gallery-copy");
    const { batchWhere, BATCH_SIZE } = await import("../lib/catalogue/ingest-plan");
    let products = 0;
    for (let i = 0; i < 2000; i++) {
      const { tried, done } = await copyGalleryWhere(studioId, batchWhere(studioId, { supplierId }, "gallery", null, true), BATCH_SIZE.gallery);
      products += done;
      if (tried) console.log(`  copied the galleries of ${products.toLocaleString("en-AU")} products so far`);
      if (tried < BATCH_SIZE.gallery) break;
    }
  } else if (totals.changed) {
    console.log("Choose Finish Processing on the supplier's page to copy the pictures now, or leave them for tonight.");
  }
  console.log(JSON.stringify(await backfill.galleryOverview(studioId, supplierId)));
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
