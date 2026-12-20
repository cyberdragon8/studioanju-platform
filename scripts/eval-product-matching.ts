// Offline eval of inspiration to product matching: 20 fixed cases, before (the old look vectors) and after (full
// profiles, picture vectors and fusion). Reads the database and stored pictures; writes nothing to the database.
//
//   pnpm exec tsx --conditions=react-server scripts/eval-product-matching.ts            run the 20 cases
//   pnpm exec tsx --conditions=react-server scripts/eval-product-matching.ts --init     pick the 20 cases and the pool again
//
// Each case is a real catalogue product. Its inspiration image is made from its own picture the way it might appear in
// a saved image: cropped, mirrored, toned and set small in a room-like frame. The task is to find that product among
// a pool of about 230 products, most of them the same kind of piece, so a hit means the right exact product.
// The pool is profiled in memory (about US$0.30) and the 20 images are read once (about US$0.20).
// Needs DATABASE_URL, BLOB_READ_WRITE_TOKEN and AI Gateway access in .env.local.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: ".env.local" });

const FIXTURE = "tests/fixtures/match-eval-cases.json";
const TYPES = ["sofa", "armchair", "coffee_table", "dining_chair", "dining_table", "pendant_light", "rug", "bedside_table", "side_table", "table_lamp"];
type Fixture = { cases: { productId: string; productType: string }[]; pool: string[] };

async function main() {
  const { sql } = await import("drizzle-orm");
  const { db } = await import("../lib/db");
  const { readPrivateFile } = await import("../lib/storage");
  const { sniffImage } = await import("../lib/inspiration/image-type");
  const { analyseImage, analysisText } = await import("../lib/ai/analyse-image");
  const { embedText } = await import("../lib/ai/embed");
  const { embedPictures } = await import("../lib/ai/embed-image");
  const { profileProduct } = await import("../lib/ai/profile-product");
  const { profileText } = await import("../lib/catalogue/profile");
  const { averageVector, cosineSimilarity, fuseRanks, matchReason, traitsFromAnalysis, traitsFromProfile } = await import("../lib/catalogue/match-rank");
  const { embedMany } = await import("ai");
  const { models } = await import("../lib/ai/models");
  const { usageCostUsd, noUsage, addUsage } = await import("../lib/catalogue/knowledge-plan");

  const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute<T & Record<string, unknown>>(q)).rows as T[];
  const toVec = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as number[]) : (v as number[]));

  if (process.argv.includes("--init") || !existsSync(FIXTURE)) {
    // Two cases per kind, 15 same-kind distractors per kind, 30 others. Fixed by a hash of the id, so --init repeats.
    const base = sql`discontinued_at is null and look_embedding is not null and image_blob_pathname is not null`;
    const typed = await rows<{ id: string; product_type: string; n: number }>(
      sql`select id, product_type, row_number() over (partition by product_type order by md5(id::text || 'eval-1')) as n from products where ${base} and product_type in (${sql.join(TYPES.map((t) => sql`${t}`), sql`, `)})`,
    );
    const cases = typed.filter((r) => Number(r.n) <= 2).map((r) => ({ productId: r.id, productType: r.product_type }));
    const distractors = typed.filter((r) => Number(r.n) > 2 && Number(r.n) <= 17).map((r) => r.id);
    const others = (await rows<{ id: string }>(sql`select id from products where ${base} and product_type not in (${sql.join(TYPES.map((t) => sql`${t}`), sql`, `)}) order by md5(id::text || 'eval-1') limit 30`)).map((r) => r.id);
    writeFileSync(FIXTURE, JSON.stringify({ cases, pool: [...cases.map((c) => c.productId), ...distractors, ...others] }, null, 2) + "\n");
    console.log(`Picked ${cases.length} cases and a pool of ${cases.length + distractors.length + others.length}.`);
  }
  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;

  const pool = await rows<{ id: string; name: string; brand: string | null; category: string | null; description: string | null; materials: string | null; colour: string | null; width_mm: number | null; depth_mm: number | null; height_mm: number | null; image_blob_pathname: string; look_embedding: unknown; product_type: string }>(
    sql`select id, name, brand, category, description, materials, colour, width_mm, depth_mm, height_mm, image_blob_pathname, look_embedding, product_type from products where id in (${sql.join(fixture.pool.map((id) => sql`${id}::uuid`), sql`, `)})`,
  );
  const variants = await rows<{ product_id: string; name: string }>(sql`select product_id, name from product_variants where product_id in (${sql.join(fixture.pool.map((id) => sql`${id}::uuid`), sql`, `)})`);
  const gallery = await rows<{ product_id: string; blob_pathname: string }>(sql`select product_id, blob_pathname from product_images where product_id in (${sql.join(fixture.pool.map((id) => sql`${id}::uuid`), sql`, `)}) order by sort_order`);
  console.log(`Pool of ${pool.length} products, ${fixture.cases.length} cases.`);

  const pictureOf = async (pathname: string) => {
    const data = await readPrivateFile(pathname);
    const type = sniffImage(data);
    if (!type) throw new Error(`Not a picture: ${pathname}`);
    return { data, contentType: type.contentType };
  };

  // ----- Profiles and vectors for the pool, in memory -----
  let usage = noUsage();
  const profiles = new Map<string, Awaited<ReturnType<typeof profileProduct>>["profile"]>();
  const pictures = new Map<string, { data: Buffer; contentType: string }[]>();
  const queue = [...pool];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          const own = [p.image_blob_pathname, ...gallery.filter((g) => g.product_id === p.id).map((g) => g.blob_pathname)].slice(0, 6);
          const pics = (await Promise.all(own.map((path) => pictureOf(path).catch(() => null)))).filter((x) => x !== null);
          pictures.set(p.id, pics);
          const result = await profileProduct({
            name: p.name, brand: p.brand, category: p.category, description: p.description, materials: p.materials, colour: p.colour,
            widthMm: p.width_mm, depthMm: p.depth_mm, heightMm: p.height_mm,
            variants: [...new Set(variants.filter((v) => v.product_id === p.id && v.name !== "Standard").map((v) => v.name))], notes: [], pictures: pics,
          });
          profiles.set(p.id, result.profile);
          usage = addUsage(usage, { ...noUsage(), profileInputTokens: result.usage.inputTokens, profileOutputTokens: result.usage.outputTokens });
        } catch (error) {
          console.error("Profile failed", p.id, error instanceof Error ? error.message : error);
        }
      }
    }),
  );
  const profiledPool = pool.filter((p) => profiles.has(p.id));
  const looks = await embedMany({ model: models.embedding, values: profiledPool.map((p) => profileText(profiles.get(p.id)!, p.name)) });
  usage = addUsage(usage, { ...noUsage(), textTokens: looks.usage?.tokens ?? 0 });
  const profileVector = new Map(profiledPool.map((p, i) => [p.id, looks.embeddings[i]]));
  const flat = profiledPool.flatMap((p) => (pictures.get(p.id) ?? []).map((pic) => ({ id: p.id, pic })));
  const embedded = await embedPictures(flat.map((f) => f.pic));
  usage = addUsage(usage, { ...noUsage(), pictureTokens: embedded.tokens });
  const pictureVectors = new Map<string, number[][]>();
  flat.forEach((f, i) => pictureVectors.set(f.id, [...(pictureVectors.get(f.id) ?? []), embedded.vectors[i]]));
  const poolCost = usageCostUsd(usage);
  console.log(`Profiled ${profiledPool.length} products for ${usageCostUsd(usage).toFixed(3)} US dollars (${Math.round(usage.profileInputTokens / profiledPool.length)} input and ${Math.round(usage.profileOutputTokens / profiledPool.length)} output tokens each, ${(flat.length / profiledPool.length).toFixed(1)} pictures each).`);

  // ----- The cases -----
  const rankOf = (ordered: string[], id: string) => {
    const i = ordered.indexOf(id);
    return i < 0 ? Infinity : i + 1;
  };
  const results: { productId: string; productType: string; before: number; after: number; evenAfter: number; image: number; profile: number; reason: string }[] = [];
  for (const [n, c] of fixture.cases.entries()) {
    const target = pool.find((p) => p.id === c.productId);
    if (!target) continue;
    const own = await pictureOf(target.image_blob_pathname);
    const inspo = await inspirationFrom(own.data, n);
    const analysis = await analyseImage(inspo, "image/jpeg", "inspiration");
    const words = await embedText(analysisText(analysis));
    const [inspoPicture] = (await embedPictures([{ data: inspo, contentType: "image/jpeg" }])).vectors;

    // Before: the analysis words against each product's old look vector.
    const before = [...pool].sort((a, b) => cosineSimilarity(words, toVec(b.look_embedding)) - cosineSimilarity(words, toVec(a.look_embedding))).map((p) => p.id);
    // After: picture to picture (closer of main picture and gallery average), the words against the profile look, fused.
    const pictureScore = (id: string) => {
      const vs = pictureVectors.get(id) ?? [];
      if (!vs.length) return -1;
      const avg = averageVector(vs)!;
      return Math.max(cosineSimilarity(inspoPicture, vs[0]), cosineSimilarity(inspoPicture, avg));
    };
    const byImage = profiledPool.map((p) => p.id).sort((a, b) => pictureScore(b) - pictureScore(a));
    const byProfile = profiledPool.map((p) => p.id).sort((a, b) => cosineSimilarity(words, profileVector.get(b)!) - cosineSimilarity(words, profileVector.get(a)!));
    const lists = [
      { signal: "image" as const, ids: byImage.slice(0, 150) },
      { signal: "text" as const, ids: byProfile.slice(0, 150) },
    ];
    const fused = fuseRanks(lists);
    const after = fused.map((f) => f.id);
    // The weights before they were tuned on this eval: pictures 1.2, descriptions 1.
    const evenAfter = fuseRanks(lists, { weights: { image: 1.2, text: 1 } }).map((f) => f.id);
    const top = fused[0];
    const reason = top && profiles.get(top.id) ? matchReason(traitsFromAnalysis(analysis), traitsFromProfile(profiles.get(top.id)!, ""), top.ranks) : "";
    results.push({ productId: c.productId, productType: c.productType, before: rankOf(before, c.productId), after: rankOf(after, c.productId), evenAfter: rankOf(evenAfter, c.productId), image: rankOf(byImage, c.productId), profile: rankOf(byProfile, c.productId), reason });
    console.log(`${String(n + 1).padStart(2)} ${c.productType.padEnd(14)} before #${rankOf(before, c.productId)}  after #${rankOf(after, c.productId)}  (picture #${rankOf(byImage, c.productId)}, profile #${rankOf(byProfile, c.productId)})  ${reason}`);
  }

  type Key = "before" | "after" | "evenAfter" | "image" | "profile";
  const hit = (k: number, key: Key) => results.filter((r) => r[key] <= k).length / results.length;
  const mrr = (key: Key) => results.reduce((s, r) => s + (Number.isFinite(r[key]) ? 1 / r[key] : 0), 0) / results.length;
  const table = (["before", "after", "evenAfter", "image", "profile"] as const).map((key) => ({ method: key, hit1: hit(1, key), hit5: hit(5, key), hit10: hit(10, key), mrr: Math.round(mrr(key) * 1000) / 1000 }));
  console.table(table.map((t) => ({ ...t, hit1: `${Math.round(t.hit1 * 100)}%`, hit5: `${Math.round(t.hit5 * 100)}%`, hit10: `${Math.round(t.hit10 * 100)}%` })));
  writeFileSync("tests/fixtures/match-eval-results.json", JSON.stringify({ ranAt: new Date().toISOString().slice(0, 10), pool: pool.length, poolCostUsd: Math.round(poolCost * 1000) / 1000, summary: table, cases: results.map((r) => ({ ...r, before: Number.isFinite(r.before) ? r.before : null, after: Number.isFinite(r.after) ? r.after : null, evenAfter: Number.isFinite(r.evenAfter) ? r.evenAfter : null })) }, null, 2) + "\n");
}

/** A product's own picture as it might appear in a saved inspiration image. Fixed for each case number. */
async function inspirationFrom(picture: Buffer, n: number): Promise<Buffer> {
  const img = sharp(picture, { failOn: "none" }).rotate().flatten({ background: "#ffffff" });
  const meta = await img.metadata();
  const w = meta.width ?? 800;
  const h = meta.height ?? 800;
  const crop = 0.82 + (n % 3) * 0.05;
  const left = Math.floor(w * (1 - crop) * ((n % 2) ? 0.2 : 0.8));
  const top = Math.floor(h * (1 - crop) * 0.5);
  const piece = await img
    .extract({ left, top, width: Math.floor(w * crop), height: Math.floor(h * crop) })
    .flop()
    .modulate({ brightness: 1.04 - (n % 4) * 0.03, saturation: 0.9 })
    .resize(720, 560, { fit: "inside" })
    .jpeg()
    .toBuffer();
  const walls = ["#e9e2d6", "#dcd6cc", "#efe8dc", "#d9dfd8"];
  const room = sharp({ create: { width: 1200, height: 900, channels: 3, background: walls[n % walls.length] } });
  const floor = await sharp({ create: { width: 1200, height: 260, channels: 3, background: "#b89a78" } }).jpeg().toBuffer();
  const pm = await sharp(piece).metadata();
  return room
    .composite([
      { input: floor, top: 640, left: 0 },
      { input: piece, top: Math.max(0, 640 - (pm.height ?? 560) + 80), left: 120 + (n % 5) * 60 },
    ])
    .jpeg({ quality: 85 })
    .toBuffer();
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
