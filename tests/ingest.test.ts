import { readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { BATCH_SIZE, driveIngest, FAILED_BATCH, settleBatch, ingestToken, MAX_BATCHES, preparingText, stagesToRun, stillPreparingText, type BatchResult, type IngestStage, type PendingCounts } from "@/lib/catalogue/ingest-driver";
import { batchWhere, missingOutputWhere, scopeWhere } from "@/lib/catalogue/ingest-plan";

const dialect = new PgDialect();
const text = (q: Parameters<PgDialect["sqlToQuery"]>[0]) => dialect.sqlToQuery(q);

const STUDIO = "11111111-1111-4111-8111-111111111111";
const SUPPLIER = "22222222-2222-4222-8222-222222222222";
const none: PendingCounts = { products: 0, rollups: 0, pictures: 0, gallery: 0, variants: 0, embeddings: 0, looks: 0 };

describe("which ingest stages run", () => {
  it("skips every stage when nothing is missing", () => {
    expect(stagesToRun(none, { supplierId: SUPPLIER })).toEqual([]);
    expect(stagesToRun(none, { studio: true })).toEqual([]);
  });

  it("runs only the stages with work, in pipeline order", () => {
    expect(stagesToRun({ ...none, products: 5, looks: 3, pictures: 2 }, { supplierId: SUPPLIER })).toEqual(["pictures", "looks"]);
    expect(stagesToRun({ products: 9, rollups: 1, pictures: 1, gallery: 1, variants: 1, embeddings: 1, looks: 1 }, { supplierId: SUPPLIER })).toEqual(["rollups", "pictures", "gallery", "variants", "embeddings", "looks"]);
  });

  it("always works out stored figures again for products changed by hand, on the first pass only", () => {
    expect(stagesToRun(none, { productIds: ["a"] })).toEqual(["rollups"]);
    expect(stagesToRun(none, { productIds: ["a"] }, false)).toEqual([]);
    expect(stagesToRun(none, { productIds: [] })).toEqual([]);
  });

  it("keeps one run per supplier, and lets product runs overlap", () => {
    expect(ingestToken(STUDIO, { supplierId: SUPPLIER })).toBe(`ingest:${STUDIO}:supplier:${SUPPLIER}`);
    expect(ingestToken(STUDIO, { studio: true })).toBe(`ingest:${STUDIO}:studio`);
    expect(ingestToken(STUDIO, { productIds: ["a"] })).toBeNull();
  });

  it("words the progress lines plainly", () => {
    expect(preparingText(1240)).toBe("Preparing 1,240 products for search and look-alikes");
    expect(preparingText(1)).toBe("Preparing 1 product for search and look-alikes");
    expect(stillPreparingText(120)).toBe("120 products still being prepared for search");
  });
});

// A pretend catalogue: each stage has some products waiting, and a batch takes up to its batch size.
function fakeCatalogue(waiting: Partial<Record<IngestStage, number>>, failing: Partial<Record<IngestStage, number>> = {}) {
  const left = { rollups: 0, pictures: 0, gallery: 0, variants: 0, embeddings: 0, looks: 0, ...waiting };
  const calls: { stage: IngestStage; after: string | null }[] = [];
  let finished = 0;
  const deps = {
    pending: async (): Promise<PendingCounts> => ({ products: Math.max(...Object.values(left)), ...left }),
    batch: async (stage: IngestStage, after: string | null): Promise<BatchResult> => {
      calls.push({ stage, after });
      if ((failing[stage] ?? 0) > 0) {
        failing[stage]!--;
        throw new Error("busy");
      }
      const tried = Math.min(BATCH_SIZE[stage], left[stage]);
      left[stage] -= tried;
      return { tried, done: tried, last: tried ? `id-${calls.length}` : null };
    },
    finish: async () => {
      finished++;
    },
  };
  return { deps, calls, left, finished: () => finished };
}

describe("the ingest loop", () => {
  it("works through every stage in batches until nothing is left, then finishes once", async () => {
    const c = fakeCatalogue({ pictures: 90, embeddings: 150, looks: 41 });
    const totals = await driveIngest({ supplierId: SUPPLIER }, c.deps);
    expect(c.left).toEqual({ rollups: 0, pictures: 0, gallery: 0, variants: 0, embeddings: 0, looks: 0 });
    expect(totals).toMatchObject({ pictures: 90, embeddings: 150, looks: 41 });
    expect(c.calls.map((x) => x.stage)).toEqual(["pictures", "pictures", "pictures", "embeddings", "embeddings", "looks", "looks"]);
    expect(c.finished()).toBe(1);
  });

  it("carries the cursor on for vectors and looks, but not for pictures", async () => {
    const c = fakeCatalogue({ pictures: 80, looks: 80 });
    await driveIngest({ supplierId: SUPPLIER }, c.deps);
    const pictures = c.calls.filter((x) => x.stage === "pictures");
    const looks = c.calls.filter((x) => x.stage === "looks");
    expect(pictures.every((x) => x.after === null)).toBe(true);
    expect(looks[0].after).toBeNull();
    expect(looks[1].after).toMatch(/^id-/);
  });

  it("moves on to the next stage when a batch keeps failing, and still finishes", async () => {
    const c = fakeCatalogue({ embeddings: 10, looks: 10 }, { embeddings: 99 });
    const totals = await driveIngest({ supplierId: SUPPLIER }, c.deps);
    expect(totals.looks).toBe(10);
    expect(totals.embeddings).toBe(0);
    expect(c.finished()).toBe(1);
  });

  it("does nothing but finish when nothing is waiting", async () => {
    const c = fakeCatalogue({});
    const totals = await driveIngest({ supplierId: SUPPLIER }, c.deps);
    expect(c.calls).toEqual([]);
    expect(totals.batches).toBe(0);
    expect(c.finished()).toBe(1);
  });

  it("never goes past the batch limit, whatever is waiting", async () => {
    const c = fakeCatalogue({ looks: 1_000_000 });
    const totals = await driveIngest({ supplierId: SUPPLIER }, c.deps);
    expect(totals.batches).toBe(MAX_BATCHES);
  });
});

describe("the missing output query", () => {
  it("limits every scope to the studio", () => {
    expect(text(scopeWhere(STUDIO, { studio: true })).sql).toBe('"products"."studio_id" = $1');
    const supplier = text(scopeWhere(STUDIO, { supplierId: SUPPLIER }));
    expect(supplier.sql).toBe('("products"."studio_id" = $1 and "products"."supplier_id" = $2)');
    expect(supplier.params).toEqual([STUDIO, SUPPLIER]);
    const ids = text(scopeWhere(STUDIO, { productIds: ["a", "b", "a"] }));
    expect(ids.sql).toBe('("products"."studio_id" = $1 and "products"."id" in ($2, $3))');
    expect(ids.params).toEqual([STUDIO, "a", "b"]);
  });

  it("matches no products, never every product, for an empty list of ids", () => {
    expect(text(scopeWhere(STUDIO, { productIds: [] })).sql).toBe("false");
  });

  it("finds products missing any stage's output", () => {
    const q = text(missingOutputWhere(STUDIO, { supplierId: SUPPLIER }));
    expect(q.sql).toContain('"products"."search_text" is null');
    expect(q.sql).toContain('"products"."embedding" is null');
    expect(q.sql).toContain('("products"."looked_at" is null or "products"."look_embedding" is null)');
    // A picture waits only where there is one to copy, and a failed copy waits a week, as copying does.
    expect(q.sql).toContain(`("products"."image_url" is not null and "products"."image_blob_pathname" is null and ("products"."image_checked_at" is null or "products"."image_checked_at" < now() - interval '7 days'))`);
    expect(q.sql.split(" or ").length).toBeGreaterThanOrEqual(4);
  });

  it("can ask about some stages only", () => {
    const q = text(missingOutputWhere(STUDIO, { studio: true }, ["embeddings"]));
    expect(q.sql).toBe('("products"."studio_id" = $1 and ("products"."embedding" is null))');
    expect(text(missingOutputWhere(STUDIO, { studio: true }, [])).sql).toBe("false");
  });

  it("waits for the picture before reading a look, and carries on from the cursor", () => {
    const q = text(batchWhere(STUDIO, { supplierId: SUPPLIER }, "looks", "33333333-3333-4333-8333-333333333333"));
    expect(q.sql).toContain('"products"."image_checked_at" is not null');
    expect(q.sql).toContain('"products"."id" > $3::uuid');
    expect(text(batchWhere(STUDIO, { supplierId: SUPPLIER }, "embeddings", null)).sql).not.toContain("::uuid");
  });
});

describe("every way products enter the catalogue queues the ingest pipeline", () => {
  const read = (file: string) => readFileSync(file, "utf8");
  it.each([
    ["app/(app)/catalogue/actions.ts", 3],
    ["lib/clipper/save.ts", 1],
    ["lib/clipper/refresh.ts", 1],
  ])("%s", (file, calls) => {
    expect(read(file).match(/ingestAfterResponse\(/g)?.length ?? 0).toBeGreaterThanOrEqual(calls);
  });

  it("supplier imports queue it when they finish, and the nightly safety net is scheduled", () => {
    expect(read("workflows/scrape-supplier.ts")).toMatch(/queueIngest\(studioId, \{ supplierId \}\)/);
    expect(read("vercel.ts")).toContain('path: "/api/cron/ingest"');
  });
});

describe("one stage failing never stops the others", () => {
  it("skips a failed small copies batch at once and still runs vectors and looks", async () => {
    const c = fakeCatalogue({ variants: 50, embeddings: 120, looks: 10 });
    const batch = c.deps.batch;
    const deps = { ...c.deps, batch: (stage: IngestStage, after: string | null) => settleBatch(stage, () => (stage === "variants" ? Promise.reject(new Error("Failed query: update products")) : batch(stage, after)), { lastAttempt: false, log: () => {} }) };
    const totals = await driveIngest({ supplierId: SUPPLIER }, deps);
    expect(totals).toMatchObject({ variants: 0, embeddings: 120, looks: 10 });
    expect(c.left).toMatchObject({ embeddings: 0, looks: 0 });
    expect(c.finished()).toBe(1);
  });

  it("lets other stages retry until their last attempt, then skips the batch instead of failing the run", async () => {
    const boom = () => Promise.reject(new Error("AI busy"));
    await expect(settleBatch("embeddings", boom, { lastAttempt: false, log: () => {} })).rejects.toThrow("AI busy");
    await expect(settleBatch("embeddings", boom, { lastAttempt: true, log: () => {} })).resolves.toEqual(FAILED_BATCH);
    await expect(settleBatch("variants", boom, { lastAttempt: false, log: () => {} })).resolves.toEqual(FAILED_BATCH);
    const ok = { tried: 3, done: 3, last: "x" };
    await expect(settleBatch("looks", async () => ok, { lastAttempt: true })).resolves.toBe(ok);
  });

  it("ends a stage for the pass when a batch comes back failed", async () => {
    const calls: IngestStage[] = [];
    const left = { products: 1, rollups: 0, pictures: 0, gallery: 0, variants: 999, embeddings: 5, looks: 0 };
    await driveIngest({ supplierId: SUPPLIER }, {
      pending: async () => left,
      batch: async (stage) => {
        calls.push(stage);
        if (stage === "variants") return FAILED_BATCH;
        left.embeddings = 0;
        return { tried: 5, done: 5, last: "id" };
      },
      finish: async () => {},
    });
    expect(calls.filter((s) => s === "variants").length).toBeLessThanOrEqual(3);
    expect(calls).toContain("embeddings");
  });
});
