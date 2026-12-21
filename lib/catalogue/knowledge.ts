import "server-only";
import { createHash } from "node:crypto";
import { embedMany } from "ai";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { averageVector, embedPictures, type Picture } from "@/lib/ai/embed-image";
import { aiMocked, models } from "@/lib/ai/models";
import { profileProduct } from "@/lib/ai/profile-product";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, productClips, productImages, productKnowledge, products, productVariants } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import sharp from "sharp";
import { readPrivateFile } from "@/lib/storage";
import { addUsage, noUsage, usageCostUsd, type KnowledgeUsage } from "./knowledge-plan";
import { lookFromProfile, pickPictures, PROFILE_VERSION, profileColumns, profileText, type ProductProfile } from "./profile";
import { refreshProductRollups } from "./rollups";

// Product knowledge: each product's full profile, read from up to six of its pictures and all of its words, its look
// vector made from that profile, and true picture vectors of its main picture and gallery. Written by the ingest
// pipeline for new and changed products (the looks stage, lib/catalogue/looks.ts) and by the nightly backfill for
// everything else (lib/catalogue/knowledge-backfill.ts). Read by the matcher (lib/catalogue/match.ts).

/** Pictures larger than this are not read. Every picture is shrunk before it is sent, so this only guards memory. */
const MAX_PICTURE_BYTES = 12 * 1024 * 1024;
/** Gallery pictures read per product before the most useful are picked. */
const GALLERY_READ = 8;
const PARALLEL = 8;

let ready: { value: boolean; at: number } | null = null;

/**
 * Whether the product_knowledge table exists. Until its migration is run, products are described the old way and
 * matching uses the look vectors alone. A yes is kept for good; a no is checked again after five minutes.
 */
export async function knowledgeReady(): Promise<boolean> {
  if (ready && (ready.value || Date.now() - ready.at < 5 * 60_000)) return ready.value;
  try {
    const rows = await db.execute<{ ok: boolean }>(sql`select to_regclass('public.product_knowledge') is not null and to_regclass('public.inspiration_image_vectors') is not null as ok`);
    ready = { value: Boolean(rows.rows[0]?.ok), at: Date.now() };
  } catch {
    ready = { value: false, at: Date.now() };
  }
  return ready.value;
}

/**
 * The fingerprint of what a profile is read from: the name, the description, the main picture and the gallery pictures
 * that are read (the first GALLERY_READ in gallery order). The same sums as fingerprintSql, so the two always agree.
 * A product with no gallery has the same fingerprint as before galleries counted, so only products whose gallery
 * arrives are profiled again.
 */
export function fingerprintOf(p: { name: string; description: string | null; imageBlobPathname: string | null }, gallery: string[] = []): string {
  const pictures = gallery.slice(0, GALLERY_READ);
  return createHash("md5").update(`${p.name}|${p.description ?? ""}|${p.imageBlobPathname ?? ""}${pictures.length ? `|${pictures.join(",")}` : ""}`).digest("hex").slice(0, 16);
}
const galleryFingerprintSql = sql`(select string_agg(g.blob_pathname, ',' order by g.sort_order, g.blob_pathname) from (select ${productImages.blobPathname} as blob_pathname, ${productImages.sortOrder} as sort_order from ${productImages} where ${productImages.productId} = ${products.id} order by ${productImages.sortOrder}, ${productImages.blobPathname} limit ${sql.raw(String(GALLERY_READ))}) g)`;
export const fingerprintSql = sql<string>`left(md5(${products.name} || '|' || coalesce(${products.description}, '') || '|' || coalesce(${products.imageBlobPathname}, '') || coalesce('|' || ${galleryFingerprintSql}, '')), 16)`;

/**
 * Products whose knowledge is missing or out of date: no row, an older profile version, a changed name, description
 * or picture, or a stored picture with no picture vector (tried again after a week). A product tried in the last 20
 * hours is left alone, so one the model cannot read is not paid for twice in a night.
 */
export const needsKnowledgeSql = sql`(
  not exists (select 1 from ${productKnowledge} k where k.product_id = ${products.id})
  or exists (
    select 1 from ${productKnowledge} k where k.product_id = ${products.id}
    and (k.attempted_at is null or k.attempted_at < now() - interval '20 hours')
    and (
      k.profile_version < ${PROFILE_VERSION}
      or k.fingerprint is distinct from ${fingerprintSql}
      or (${products.imageBlobPathname} is not null and k.image_embedding is null and (k.image_embedded_at is null or k.image_embedded_at < now() - interval '7 days'))
    )
  )
)`;

/**
 * Added or changed recently (an import, the weekly update, an edit). The ingest pipeline profiles only these, so the
 * weekly differential update pays only for new and changed products; the capped nightly backfill does the rest.
 */
export const freshSql = sql<boolean>`(${products.createdAt} > now() - interval '14 days' or ${products.updatedAt} > now() - interval '14 days')`;

type Row = {
  id: string;
  studioId: string;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  materials: string | null;
  colour: string | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  imageBlobPathname: string | null;
};

async function readPicture(pathname: string): Promise<(Picture & { pathname: string; bytes: number }) | null> {
  try {
    const data = await readPrivateFile(pathname);
    if (data.length > MAX_PICTURE_BYTES) return null;
    const type = sniffImage(data);
    if (!type) return null;
    // Sent to the model at most 1024 pixels on the long side: the model reads no finer detail, it keeps the cost to
    // the measured figure, and a very large original (over 8000 pixels) would otherwise be refused outright.
    const small = await sharp(data, { failOn: "none", limitInputPixels: 268_402_689, autoOrient: true })
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer()
      .catch(() => null);
    if (small) return { data: small, contentType: "image/jpeg", pathname, bytes: small.length };
    return { data, contentType: type.contentType, pathname, bytes: data.length };
  } catch {
    return null;
  }
}

/** The main picture and gallery of one product, read and picked: at most six, main first. */
async function picturesOf(row: Row, gallery: string[]) {
  const paths = [...(row.imageBlobPathname ? [{ pathname: row.imageBlobPathname, main: true }] : []), ...gallery.slice(0, GALLERY_READ).map((pathname) => ({ pathname, main: false }))];
  const read = await Promise.all(paths.map(async (p) => ({ ...p, picture: await readPicture(p.pathname) })));
  const usable = read.flatMap((r) => (r.picture ? [{ ...r.picture, main: r.main }] : []));
  return pickPictures(usable);
}

export type KnowledgeBatch = { tried: number; done: number; last: string | null; usage: KnowledgeUsage; costUsd: number };

/**
 * Profiles and embeds the products `where` picks, at most `limit`. `order` is id order (the ingest pipeline, which
 * carries on from the last id) or the given SQL (the backfill's priority order). A product that fails is stamped as
 * tried and left for a later run. Each one done is stamped with looked_at, which the AI Usage report counts.
 */
export async function profileBatch(where: SQL, limit: number, order?: SQL[]): Promise<KnowledgeBatch> {
  const rows: Row[] = await db
    .select({
      id: products.id,
      studioId: products.studioId,
      name: products.name,
      brand: products.brand,
      category: products.category,
      description: products.description,
      materials: products.materials,
      colour: products.colour,
      widthMm: products.widthMm,
      depthMm: products.depthMm,
      heightMm: products.heightMm,
      imageBlobPathname: products.imageBlobPathname,
    })
    .from(products)
    .where(where)
    .orderBy(...(order ?? [asc(products.id)]))
    .limit(limit);
  const empty = { tried: 0, done: 0, last: null, usage: noUsage(), costUsd: 0 };
  if (!rows.length) return empty;
  const ids = rows.map((r) => r.id);
  const last = [...ids].sort().at(-1)!;

  const [gallery, variants, clips] = await Promise.all([
    // In the same order as the fingerprint, so the pictures read are the pictures it counts.
    db.select({ productId: productImages.productId, pathname: productImages.blobPathname }).from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.sortOrder), asc(productImages.blobPathname)),
    db.select({ productId: productVariants.productId, name: productVariants.name }).from(productVariants).where(inArray(productVariants.productId, ids)),
    db.select({ productId: productClips.productId, finish: productClips.finish, leadTime: productClips.leadTime }).from(productClips).where(inArray(productClips.productId, ids)),
  ]);
  const group = <T extends { productId: string }, V>(list: T[], value: (t: T) => V | null) => {
    const map = new Map<string, V[]>();
    for (const item of list) {
      const v = value(item);
      if (v != null) map.set(item.productId, [...(map.get(item.productId) ?? []), v]);
    }
    return map;
  };
  const galleryOf = group(gallery, (g) => g.pathname);
  const variantsOf = group(variants, (v) => (v.name && v.name !== "Standard" ? v.name : null));
  const notesOf = group(clips, (c) => [c.finish && `finish ${c.finish}`, c.leadTime && `lead time ${c.leadTime}`].filter(Boolean).join(", ") || null);

  let usage = noUsage();
  const results = new Map<string, { profile: ProductProfile; pictures: Picture[] }>();
  const queue = [...rows];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          const pictures = await picturesOf(row, galleryOf.get(row.id) ?? []);
          const { profile, usage: u } = await profileProduct({ ...row, variants: [...new Set(variantsOf.get(row.id) ?? [])], notes: notesOf.get(row.id) ?? [], pictures });
          usage = addUsage(usage, { profileInputTokens: u.inputTokens, profileOutputTokens: u.outputTokens, pictureTokens: 0, textTokens: 0 });
          results.set(row.id, { profile, pictures });
        } catch (error) {
          console.error("Profiling a product failed", row.id, error instanceof Error ? error.message : error);
        }
      }
    }),
  );

  const now = new Date();
  const failed = rows.filter((r) => !results.has(r.id));
  if (failed.length) {
    await db
      .insert(productKnowledge)
      .values(failed.map((r) => ({ productId: r.id, studioId: r.studioId, attemptedAt: now })))
      .onConflictDoUpdate({ target: productKnowledge.productId, set: { attemptedAt: now } });
  }
  const done = rows.filter((r) => results.has(r.id));
  if (!done.length) return { ...empty, tried: rows.length, last };

  // The look vector, from the profile's words.
  const texts = done.map((r) => profileText(results.get(r.id)!.profile, r.name));
  let lookVectors: number[][];
  if (aiMocked()) lookVectors = texts.map((t) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, j) => (j === t.length % EMBEDDING_DIMENSIONS ? 1 : 0)));
  else {
    const embedded = await embedMany({ model: models.embedding, values: texts });
    lookVectors = embedded.embeddings;
    usage = addUsage(usage, { ...noUsage(), textTokens: embedded.usage?.tokens ?? 0 });
  }

  // Picture vectors: every picture of every product in one go. A failure here keeps the profiles; the pictures are
  // tried again after a week.
  const flat = done.flatMap((r) => results.get(r.id)!.pictures.map((picture) => ({ id: r.id, picture })));
  const pictureVectors = new Map<string, number[][]>();
  let picturesTried = false;
  if (flat.length) {
    try {
      const { vectors, tokens } = await embedPictures(flat.map((f) => f.picture));
      flat.forEach((f, i) => pictureVectors.set(f.id, [...(pictureVectors.get(f.id) ?? []), vectors[i]]));
      usage = addUsage(usage, { ...noUsage(), pictureTokens: tokens });
      picturesTried = true;
    } catch (error) {
      picturesTried = true;
      console.error("Embedding product pictures failed", error instanceof Error ? error.message : error);
    }
  }

  for (const [i, row] of done.entries()) {
    const { profile, pictures } = results.get(row.id)!;
    const look = lookFromProfile(profile);
    const vectors = pictureVectors.get(row.id) ?? [];
    const columns = profileColumns(profile);
    const knowledge = {
      profile,
      profileVersion: PROFILE_VERSION,
      profileModel: models.productProfile,
      profiledAt: now,
      attemptedAt: now,
      fingerprint: fingerprintOf(row, galleryOf.get(row.id) ?? []),
      ...columns,
      scale: profile.scale,
      indoorOutdoor: profile.indoorOutdoor,
      imageEmbedding: vectors[0] ?? null,
      galleryEmbedding: vectors.length > 1 ? averageVector(vectors) : (vectors[0] ?? null),
      imageModel: vectors.length ? models.imageEmbedding : null,
      imageCount: vectors.length,
      imageEmbeddedAt: pictures.length && picturesTried ? now : null,
      updatedAt: now,
    };
    await db.batch([
      db
        .update(products)
        .set({
          productType: look.productType,
          placeable: look.placeable,
          styleTags: look.styleTags,
          lookDescription: look.lookDescription,
          lookEmbedding: lookVectors[i],
          lookedAt: now,
          // Fill gaps only. A supplier's own wording wins.
          ...(row.materials ? {} : look.materials.length ? { materials: look.materials.join(", ") } : {}),
          ...(row.colour ? {} : look.colours.length ? { colour: look.colours.join(", ") } : {}),
        })
        .where(eq(products.id, row.id)),
      db
        .insert(productKnowledge)
        .values({ productId: row.id, studioId: row.studioId, ...knowledge })
        .onConflictDoUpdate({ target: productKnowledge.productId, set: knowledge }),
    ]);
  }
  await refreshProductRollups(done.map((r) => r.id));
  return { tried: rows.length, done: done.length, last, usage, costUsd: usageCostUsd(usage) };
}

/** A product's stored knowledge, for the matcher and Find Similar. Null before the migration or before it is profiled. */
export async function knowledgeOf(studioId: string, productIds: string[]): Promise<Map<string, { profile: ProductProfile | null; imageEmbedding: number[] | null; galleryEmbedding: number[] | null }>> {
  if (!productIds.length || !(await knowledgeReady())) return new Map();
  const rows = await db
    .select({ productId: productKnowledge.productId, profile: productKnowledge.profile, imageEmbedding: productKnowledge.imageEmbedding, galleryEmbedding: productKnowledge.galleryEmbedding })
    .from(productKnowledge)
    .where(and(eq(productKnowledge.studioId, studioId), inArray(productKnowledge.productId, productIds)));
  return new Map(rows.map((r) => [r.productId, { profile: r.profile ?? null, imageEmbedding: r.imageEmbedding ?? null, galleryEmbedding: r.galleryEmbedding ?? null }]));
}
