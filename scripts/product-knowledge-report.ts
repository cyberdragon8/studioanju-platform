// Read only report on product knowledge: how many products are profiled, how many are waiting (by backfill priority),
// and what the rest will cost. Writes nothing and calls no AI.
//
//   pnpm exec tsx --conditions=react-server scripts/product-knowledge-report.ts
//
// Needs DATABASE_URL in .env.local.
import { config } from "dotenv";

config({ path: ".env.local" });

async function main() {
  const { knowledgeCounts } = await import("../lib/catalogue/knowledge-backfill");
  const { estimateCostUsd, nightlyLimits, usd, TYPICAL } = await import("../lib/catalogue/knowledge-plan");
  const counts = await knowledgeCounts();
  const waiting = counts.waiting.inProject + counts.waiting.newest + counts.waiting.rest;
  const limits = nightlyLimits(process.env);
  const perNight = Math.min(limits.maxProducts, Math.floor(limits.budgetUsd / estimateCostUsd(1)));
  console.log("Products", counts.products.toLocaleString("en-AU"), "current", counts.current.toLocaleString("en-AU"), "with a stored picture", counts.pictured.toLocaleString("en-AU"));
  console.log("Profiled", counts.profiled.toLocaleString("en-AU"), "up to date", counts.upToDate.toLocaleString("en-AU"), "with picture vectors", counts.pictureVectors.toLocaleString("en-AU"));
  console.log("Waiting (picture copied or tried)", waiting.toLocaleString("en-AU"), counts.waiting, "waiting for picture copy", counts.notReady.toLocaleString("en-AU"));
  console.log(`Estimate at ${TYPICAL.picturesPerProduct} pictures a product: ${usd(estimateCostUsd(1000))} per 1,000 products; ${usd(estimateCostUsd(1000, 1))} with one picture, ${usd(estimateCostUsd(1000, 6))} with six`);
  console.log(`Every current product: ${usd(estimateCostUsd(counts.current))}. Waiting now: ${usd(estimateCostUsd(waiting))}.`);
  console.log(`Nightly limits: ${limits.maxProducts.toLocaleString("en-AU")} products or ${usd(limits.budgetUsd)}, about ${perNight.toLocaleString("en-AU")} products a night, so about ${Math.ceil(counts.current / Math.max(perNight, 1))} nights for the whole catalogue.`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
