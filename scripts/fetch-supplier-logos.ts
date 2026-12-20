// Finds a logo for every supplier that has a website and no logo yet. Run once after the supplier logos migration
// (0038_supplier_logos); after that, new suppliers get theirs when they are added and the nightly ingest job picks
// up any that are missing. Each supplier costs one robots.txt request, one home page request and at most three
// picture requests, as StudioAnjuBot, never through the proxy. Logos the studio uploaded are never replaced.
//
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts                   every supplier missing a logo
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts --limit 10        the first ten
//   pnpm exec tsx --conditions=react-server scripts/fetch-supplier-logos.ts --supplier <id>   one supplier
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

async function main() {
  const dry = process.argv.includes("--dry");
  const one = arg("--supplier");
  const limit = Number(arg("--limit") ?? 1000);
  const out = arg("--out") ?? tmpdir();
  const { fetchSupplierLogo, suppliersNeedingLogos } = await import("../lib/suppliers/logo");
  const ids = one ? [one] : await suppliersNeedingLogos(limit);
  console.log(`${ids.length} supplier${ids.length === 1 ? "" : "s"} to check${dry ? " (dry run, nothing stored)" : ""}`);
  let found = 0;
  for (const id of ids) {
    const started = Date.now();
    const result = await fetchSupplierLogo(id, { dryRun: dry }).catch((error: unknown) => ({ ok: false as const, reason: "error", message: error instanceof Error ? error.message : String(error) }));
    const took = `${((Date.now() - started) / 1000).toFixed(1)}s`;
    if (result.ok) {
      found++;
      let saved = "";
      if (dry && result.png) {
        const file = join(out, `supplier-logo-${id}.png`);
        writeFileSync(file, result.png);
        saved = `, preview ${file}`;
      }
      console.log(`${id}  found (${result.kind}) ${result.sourceUrl ?? ""}, tile ${result.background}${saved}  ${took}`);
    } else console.log(`${id}  ${result.reason}: ${result.message}  ${took}`);
  }
  console.log(`Done. ${found} of ${ids.length} found.`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
