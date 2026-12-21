import { cronAuthorised } from "@/lib/security/cron-auth";
import { suppliersWithPendingIngest } from "@/lib/catalogue/ingest";
import { queueIngest } from "@/lib/catalogue/ingest-queue";
import { fetchMissingLogos } from "@/lib/suppliers/logo";
import { safeError } from "@/lib/log/safe-error";

// Runs nightly: the safety net for the ingest pipeline. Any supplier with products still missing stored search
// figures, a stored picture (where there is a picture to copy), the small copies of its pictures, a style matching
// vector or a look has a job queued
// for it. A supplier already being prepared is left to the run that has it. The work is durable, so this returns at once.
// It also looks for a logo for suppliers that have none, a few sites at a time, one after another.
// Room for the logo fetches, which wait on supplier websites.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });
  const waiting = await suppliersWithPendingIngest();
  const results = { queued: 0, running: 0, failed: 0 };
  for (const { studioId, supplierId } of waiting) {
    const result = await queueIngest(studioId, { supplierId });
    if (result === "queued" || result === "inline") results.queued++;
    else if (result === "running") results.running++;
    else results.failed++;
  }
  const logos = await fetchMissingLogos({ limit: 25, budgetMs: 120_000 }).catch((error) => {
    console.error("Supplier logo fetch failed", safeError(error));
    return { tried: 0, found: 0 };
  });
  return Response.json({ suppliers: waiting.length, products: waiting.reduce((sum, w) => sum + w.products, 0), ...results, logos });
}
