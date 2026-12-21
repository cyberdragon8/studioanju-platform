import "server-only";
import { embedMany } from "ai";
import { and, asc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { describeProduct, lookText, type ProductLook } from "@/lib/ai/describe-product";
import { aiMocked, models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, products } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { readPrivateFile } from "@/lib/storage";
import { freshSql, knowledgeReady, profileBatch } from "./knowledge";
import { refreshProductRollups } from "./rollups";
import { safeError } from "@/lib/log/safe-error";

// Part of every import: each new or changed product has its photo looked at by AI and gets a type, colours,
// materials, style words and a look vector. Until then it is not proposed for any room.

// Anthropic accepts images up to 5 MB. Larger photos are described from their words instead.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const PARALLEL = 8;

async function photoOf(row: { imageBlobPathname: string | null }) {
  if (!row.imageBlobPathname) return null;
  try {
    const data = await readPrivateFile(row.imageBlobPathname);
    const type = sniffImage(data);
    if (!type || type.contentType === "image/gif" || data.length > MAX_IMAGE_BYTES) return null;
    return { data, contentType: type.contentType };
  } catch {
    return null;
  }
}

// Describes up to `limit` products that have no look yet. Returns how many were described, so a caller looping
// until fewer than `limit` come back stops when the AI is failing rather than retrying the same products.
// A product waits until its photo has been copied, or copying has been tried, so the photo is used when there is one.
export async function describeMissingLooks(studioId: string, supplierId: string | null, limit = 40): Promise<number> {
  const where = and(
    eq(products.studioId, studioId),
    supplierId ? eq(products.supplierId, supplierId) : sql`true`,
    isNull(products.lookedAt),
    or(sql`${products.imageBlobPathname} is not null`, sql`${products.imageCheckedAt} is not null`, isNull(products.imageUrl)),
  )!;
  return (await describeLookBatch(where, limit)).done;
}

// One batch of looks for the products `where` picks, in id order so a caller can carry on from the last id tried
// and never pays for the same product twice in one run. A product that fails is left for a later run.
// Each look described is stamped with looked_at, which is what the AI Usage report counts.
// Once the product_knowledge table exists, each product gets its full profile instead (lib/catalogue/knowledge.ts),
// which fills the same look fields and more, from all of its pictures. Only new and recently changed products are
// profiled here; older products waiting for a profile are left to the capped nightly backfill (knowledge-backfill.ts).
export async function describeLookBatch(where: SQL, limit = 40): Promise<{ tried: number; done: number; last: string | null }> {
  if (await knowledgeReady()) {
    const { tried, done, last } = await profileBatch(and(where, freshSql)!, limit);
    return { tried, done, last };
  }
  const rows = await db
    .select({ id: products.id, name: products.name, category: products.category, description: products.description, imageBlobPathname: products.imageBlobPathname, materials: products.materials, colour: products.colour })
    .from(products)
    .where(where)
    .orderBy(asc(products.id))
    .limit(limit);
  if (!rows.length) return { tried: 0, done: 0, last: null };
  const last = rows.at(-1)!.id;

  const looks = new Map<string, ProductLook>();
  const queue = [...rows];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          looks.set(row.id, await describeProduct({ name: row.name, category: row.category, description: row.description, image: await photoOf(row) }));
        } catch (error) {
          // Left for the next run.
          console.error("Describing a product failed", row.id, safeError(error));
        }
      }
    }),
  );

  const done = rows.filter((r) => looks.has(r.id));
  if (!done.length) return { tried: rows.length, done: 0, last };
  const texts = done.map((r) => lookText(looks.get(r.id)!, r.name));
  const vectors = aiMocked()
    ? texts.map((t) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, j) => (j === t.length % EMBEDDING_DIMENSIONS ? 1 : 0)))
    : (await embedMany({ model: models.embedding, values: texts })).embeddings;

  const now = new Date();
  for (const [i, row] of done.entries()) {
    const look = looks.get(row.id)!;
    await db
      .update(products)
      .set({
        productType: look.productType,
        placeable: look.placeable,
        styleTags: look.styleTags,
        lookDescription: look.description,
        lookEmbedding: vectors[i],
        lookedAt: now,
        // Fill gaps only. A supplier's own wording wins.
        ...(row.materials ? {} : look.materials.length ? { materials: look.materials.join(", ") } : {}),
        ...(row.colour ? {} : look.colours.length ? { colour: look.colours.join(", ") } : {}),
      })
      .where(eq(products.id, row.id));
  }
  // The look's words are part of what a search matches. A new type reaches the Type filter within a minute or two,
  // when the cached list of types next refreshes (lib/catalogue/cached.ts).
  await refreshProductRollups(done.map((r) => r.id));
  return { tried: rows.length, done: done.length, last };
}
