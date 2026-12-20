// Puts every supplier with a website import onto the Sunday night update, staggered so no more than three start
// together. Each supplier gets its own 15 minute slot between 10 pm Sunday and 4:45 am Monday, Brisbane time, as
// evenly as the count allows. Page by page suppliers, which take longest, are spaced through the night. Politeness
// (pauses between pages, the proxy setting and the product limit) is not changed. The cron then queues each supplier
// at its slot and starts at most three at once (app/api/cron/scrape-due, lib/scraping/updates.ts).
//
//   pnpm exec tsx --conditions=react-server scripts/set-supplier-schedules.ts              show the plan, change nothing
//   pnpm exec tsx --conditions=react-server scripts/set-supplier-schedules.ts --apply      save it
//   add --studio <slug> for another studio (default studio-anju)
//
// Needs DATABASE_URL in .env.local.
import { config } from "dotenv";

config({ path: ".env.local" });

const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

// Sites read one product page at a time. Named here as well as found from each config's tier, in case a config's
// tier says otherwise.
const PAGE_BY_PAGE = ["living edge", "james said", "arthur g", "domo", "bloomingdales lighting", "camerich", "cranbrook workshop"];

async function main() {
  const apply = process.argv.includes("--apply");
  const slug = arg("--studio") ?? "studio-anju";
  const { db } = await import("../lib/db");
  const { scrapeConfigs, studios, suppliers } = await import("../lib/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const { describeSchedule, nextSlotTime, staggerSlots } = await import("../lib/scraping/schedule");

  const [studio] = await db.select({ id: studios.id, name: studios.name }).from(studios).where(eq(studios.slug, slug)).limit(1);
  if (!studio) throw new Error(`No studio with the slug ${slug}`);

  const rows = await db
    .select({ id: suppliers.id, name: suppliers.name, tier: scrapeConfigs.tier, startUrls: scrapeConfigs.startUrls, schedule: scrapeConfigs.schedule })
    .from(scrapeConfigs)
    .innerJoin(suppliers, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(and(eq(scrapeConfigs.studioId, studio.id), eq(suppliers.active, true)));
  const importable = rows.filter((r) => r.startUrls.length > 0);
  if (!importable.length) return console.log(`${studio.name} has no active supplier with a website import.`);

  // A config that reads pages with AI or signs in to a trade portal works page by page.
  const pageByPage = (r: (typeof importable)[number]) => r.tier !== "structured" || PAGE_BY_PAGE.some((name) => r.name.toLowerCase().includes(name));
  const plan = staggerSlots(importable.map((r) => ({ id: r.id, name: r.name, pageByPage: pageByPage(r) })));
  const now = new Date();

  console.log(`${studio.name}: ${plan.length} suppliers, weekly on Sunday night${apply ? "" : " (plan only, add --apply to save)"}\n`);
  for (const p of plan) {
    const row = importable.find((r) => r.id === p.id)!;
    console.log(`${describeSchedule("weekly", p.slot).padEnd(36)} ${p.name}${pageByPage(row) ? " (page by page)" : ""}${row.schedule !== "weekly" ? `, was ${row.schedule}` : ""}`);
  }
  const perSlot = new Map<string, number>();
  for (const p of plan) perSlot.set(`${p.slot.weekday}:${p.slot.minute}`, (perSlot.get(`${p.slot.weekday}:${p.slot.minute}`) ?? 0) + 1);
  console.log(`\nMost starting in one slot: ${Math.max(...perSlot.values())}`);

  if (!apply) return;
  for (const p of plan) {
    await db
      .update(scrapeConfigs)
      .set({ schedule: "weekly", nextRunAt: nextSlotTime("weekly", p.slot, now), updatedAt: now })
      .where(and(eq(scrapeConfigs.studioId, studio.id), eq(scrapeConfigs.supplierId, p.id)));
  }
  console.log(`Saved ${plan.length} schedules.`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
