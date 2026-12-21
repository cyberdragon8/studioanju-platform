import { sleep } from "workflow";
import { driveGalleryBackfill, type BackfillTotals } from "@/lib/catalogue/gallery-backfill-driver";
import { backfillFeedPage, backfillPagesBatch, backfillStartUrls } from "@/lib/catalogue/gallery-backfill";
import { queueIngest } from "@/lib/catalogue/ingest-queue";

// Get All Pictures as a durable job: one step per feed page or batch of product pages, so a long run survives
// restarts and a page that fails is retried on its own. See lib/catalogue/gallery-backfill-driver.ts.

async function startUrlsStep(studioId: string, supplierId: string) {
  "use step";
  return backfillStartUrls(studioId, supplierId);
}

async function feedPageStep(studioId: string, supplierId: string, startUrl: string, page: number) {
  "use step";
  return backfillFeedPage(studioId, supplierId, startUrl, page);
}
feedPageStep.maxRetries = 2;

async function pagesBatchStep(studioId: string, supplierId: string, limit: number) {
  "use step";
  return backfillPagesBatch(studioId, supplierId, limit);
}
pagesBatchStep.maxRetries = 1;

// The pictures found are copied by the ingest pipeline, the same way as after an import.
async function finishStep(studioId: string, supplierId: string, totals: BackfillTotals) {
  "use step";
  console.info("Get All Pictures finished", { studioId, supplierId, ...totals });
  if (totals.changed > 0) await queueIngest(studioId, { supplierId });
}

export async function galleryBackfillWorkflow(studioId: string, supplierId: string, pageCap: number) {
  "use workflow";
  return driveGalleryBackfill(
    {
      startUrls: () => startUrlsStep(studioId, supplierId),
      feedPage: (startUrl, page) => feedPageStep(studioId, supplierId, startUrl, page),
      pagesBatch: (limit) => pagesBatchStep(studioId, supplierId, limit),
      pause: () => sleep("1s"),
      finish: (totals) => finishStep(studioId, supplierId, totals),
    },
    pageCap,
  );
}
