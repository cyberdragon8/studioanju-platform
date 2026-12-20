import { sleep } from "workflow";
import { countWaiting, dispatchWaiting } from "@/lib/scraping/updates";

// Update All Suppliers and Retry as a durable job. The runs are queued before it starts, each waiting for a place
// (lib/scraping/updates.ts). Every half minute it starts waiting runs while fewer than three are going, until none
// of this round's are left waiting. Stop removes the waiting ones, so the job ends at its next check. Each supplier's
// import queues the ingest pipeline for its new and changed products when it finishes (workflows/scrape-supplier.ts).

async function dispatchStep(trigger: string) {
  "use step";
  await dispatchWaiting();
  return countWaiting(trigger);
}

export async function updateSuppliersWorkflow(trigger: string) {
  "use workflow";
  // A round of a hundred suppliers at three at a time is well inside this many checks.
  for (let check = 0; check < 2000; check++) {
    const waiting = await dispatchStep(trigger);
    if (!waiting) return { checks: check + 1 };
    await sleep("30s");
  }
  return { checks: 2000 };
}
