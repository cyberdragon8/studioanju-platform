// Finds a logo for suppliers that have a website and no logo yet. New suppliers get theirs when they are added and
// the nightly ingest job picks up any that are missing, so this is for backfills and second passes. Each supplier
// costs a handful of requests (robots.txt, the home page, a manifest or sitemap where needed, and up to five
// pictures), as the CatalogueReader bot, never through the proxy. Logos the studio uploaded are never replaced.
//
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts                   every supplier missing a logo
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts --limit 10        the first ten
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts --supplier <id>   one supplier
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts --names "Castlery,Zuster"
//       suppliers by name (any case). Add --studio <id> to look in one studio only. Named suppliers that already
//       have a logo are skipped, unless --replace-favicons is given and the logo they have is a browser or phone
//       icon (a favicon, touch icon and so on). Then it is replaced only by something better than a favicon.
//   add --explain to list every candidate tried and why it was kept or passed over.
//   add --dry to read and report only: nothing is stored and the database is not written to. With --dry the
//   logo found is saved as a PNG in the folder named by --out (default: the system temp folder).
//
// Needs DATABASE_URL and BLOB_READ_WRITE_TOKEN in .env.local.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "dotenv";

config({ path: ".env.local" });

const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

type Job = { id: string; label: string; betterThanIcon: boolean };

async function main() {
  const dry = process.argv.includes("--dry");
  const replaceFavicons = process.argv.includes("--replace-favicons");
  const explain = process.argv.includes("--explain");
  const one = arg("--supplier");
  const names = arg("--names");
  const studio = arg("--studio");
  const limit = Number(arg("--limit") ?? 1000);
  const out = arg("--out") ?? tmpdir();
  const { fetchSupplierLogo, suppliersByNames, suppliersNeedingLogos } = await import("../lib/suppliers/logo");
  const { looksLikeIconSource } = await import("../lib/suppliers/logo-parse");

  const jobs: Job[] = [];
  if (names) {
    const list = names.split(",").map((n) => n.trim()).filter(Boolean);
    const found = await suppliersByNames(list, studio);
    const missing = list.filter((n) => !found.some((s) => s.name.toLowerCase() === n.toLowerCase()));
    if (missing.length) console.log(`Not found: ${missing.join(", ")}`);
    for (const s of found) {
      const label = `${s.name} (${s.id}, studio ${s.studioId})`;
      const has = s.logo?.blobPathname ? s.logo : null;
      if (has?.source === "manual") console.log(`${label}  skipped: uploaded logo, kept`);
      else if (has && !(replaceFavicons && looksLikeIconSource(has.sourceUrl))) console.log(`${label}  skipped: has a logo (${has.sourceUrl ?? "no source"})${replaceFavicons ? ", not an icon" : ", add --replace-favicons to replace an icon"}`);
      else jobs.push({ id: s.id, label, betterThanIcon: Boolean(has) });
    }
  } else {
    for (const id of one ? [one] : await suppliersNeedingLogos(limit)) jobs.push({ id, label: id, betterThanIcon: false });
  }

  console.log(`${jobs.length} supplier${jobs.length === 1 ? "" : "s"} to check${dry ? " (dry run, nothing stored)" : ""}`);
  let found = 0;
  for (const job of jobs) {
    const started = Date.now();
    const result = await fetchSupplierLogo(job.id, { dryRun: dry, onlyIfBetterThanIcon: job.betterThanIcon, trace: explain ? (line) => console.log(`    ${line}`) : undefined }).catch((error: unknown) => ({ ok: false as const, reason: "error", message: error instanceof Error ? error.message : String(error) }));
    const took = `${((Date.now() - started) / 1000).toFixed(1)}s`;
    if (result.ok) {
      found++;
      let saved = "";
      if (dry && result.png) {
        const file = join(out, `supplier-logo-${job.id}.png`);
        writeFileSync(file, result.png);
        saved = `, preview ${file}`;
      }
      console.log(`${job.label}  found (${result.kind}, ${result.width}x${result.height}) ${result.sourceUrl ?? ""}, tile ${result.background}${saved}  ${took}`);
    } else console.log(`${job.label}  ${result.reason}: ${result.message}  ${took}`);
  }
  console.log(`Done. ${found} of ${jobs.length} found.`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
