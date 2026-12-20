import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productKnowledge, products, productVariants, schemePieces, slotComponents, slotOptions } from "@/lib/db/schema";
import { readyForLook } from "./ingest-plan";
import { fingerprintSql, knowledgeReady, needsKnowledgeSql, profileBatch, type KnowledgeBatch } from "./knowledge";
import { NEWEST_DAYS } from "./knowledge-plan";
import { PROFILE_VERSION } from "./profile";

// The nightly backfill of product knowledge: products with no profile, an older profile version, a changed name,
// description or picture, or a picture not yet embedded. Products on a project go first, then the newest, then the
// rest, a batch at a time, within the night's product cap and budget (lib/catalogue/knowledge-plan.ts). It only takes
// products whose picture has been copied, or tried, so it always runs after picture copy.
// The durable version, one batch per step, is workflows/product-knowledge.ts.

/** On a project: an option on an item, a component, or a piece in a room scheme. */
export const inProjectSql = sql<boolean>`(
  exists (select 1 from ${slotOptions} o join ${productVariants} v on v.id = o.variant_id where v.product_id = ${products.id})
  or exists (select 1 from ${slotComponents} c join ${productVariants} v on v.id = c.variant_id where v.product_id = ${products.id})
  or exists (select 1 from ${schemePieces} p join ${productVariants} v on v.id = p.variant_id where v.product_id = ${products.id})
)`;

const backfillWhere = () => and(isNull(products.discontinuedAt), readyForLook, needsKnowledgeSql)!;

/** The backfill's order: on a project, then added in the last 30 days, then newest first, then by id. */
const backfillOrder = () => [
  desc(inProjectSql),
  desc(sql`${products.createdAt} > now() - make_interval(days => ${NEWEST_DAYS})`),
  desc(products.createdAt),
  asc(products.id),
];

/** One batch of the backfill, across every studio. */
export async function backfillBatch(limit: number): Promise<KnowledgeBatch> {
  if (!(await knowledgeReady())) return { tried: 0, done: 0, last: null, usage: { profileInputTokens: 0, profileOutputTokens: 0, pictureTokens: 0, textTokens: 0 }, costUsd: 0 };
  return profileBatch(backfillWhere(), limit, backfillOrder());
}

export type KnowledgeCounts = {
  products: number;
  current: number;
  profiled: number;
  upToDate: number;
  pictured: number;
  pictureVectors: number;
  waiting: { inProject: number; newest: number; rest: number };
  notReady: number;
};

/** Read only counts for the report and the AI Usage page. Works before the migration too: nothing is profiled then. */
export async function knowledgeCounts(): Promise<KnowledgeCounts> {
  const ready = await knowledgeReady();
  const [base] = await db
    .select({
      products: sql<number>`count(*)::int`,
      current: sql<number>`count(*) filter (where ${products.discontinuedAt} is null)::int`,
      pictured: sql<number>`count(*) filter (where ${products.imageBlobPathname} is not null)::int`,
      notReady: sql<number>`count(*) filter (where ${products.discontinuedAt} is null and not ${readyForLook})::int`,
    })
    .from(products);
  if (!ready) {
    const [w] = await db
      .select({
        inProject: sql<number>`count(*) filter (where ${inProjectSql})::int`,
        newest: sql<number>`count(*) filter (where not ${inProjectSql} and ${products.createdAt} > now() - make_interval(days => ${NEWEST_DAYS}))::int`,
        all: sql<number>`count(*)::int`,
      })
      .from(products)
      .where(and(isNull(products.discontinuedAt), readyForLook));
    return { ...base, profiled: 0, upToDate: 0, pictureVectors: 0, waiting: { inProject: w.inProject, newest: w.newest, rest: w.all - w.inProject - w.newest } };
  }
  const [k] = await db
    .select({
      profiled: sql<number>`count(*) filter (where ${productKnowledge.profile} is not null)::int`,
      upToDate: sql<number>`count(*) filter (where ${productKnowledge.profileVersion} >= ${PROFILE_VERSION} and ${productKnowledge.fingerprint} = ${fingerprintSql})::int`,
      pictureVectors: sql<number>`count(*) filter (where ${productKnowledge.imageEmbedding} is not null)::int`,
    })
    .from(productKnowledge)
    .innerJoin(products, eq(products.id, productKnowledge.productId));
  const [w] = await db
    .select({
      inProject: sql<number>`count(*) filter (where ${inProjectSql})::int`,
      newest: sql<number>`count(*) filter (where not ${inProjectSql} and ${products.createdAt} > now() - make_interval(days => ${NEWEST_DAYS}))::int`,
      all: sql<number>`count(*)::int`,
    })
    .from(products)
    .where(backfillWhere());
  return { ...base, ...k, waiting: { inProject: w.inProject, newest: w.newest, rest: w.all - w.inProject - w.newest } };
}
