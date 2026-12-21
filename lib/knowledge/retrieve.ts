import "server-only";
import { and, cosineDistance, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { aiMocked } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { knowledgeChunks, projects } from "@/lib/db/schema";
import { readable, type Viewer } from "./access";
import { keywordQuery, mergeResults } from "./merge";
import type { KnowledgeHit, SourceType } from "./types";
import { safeError } from "@/lib/log/safe-error";

// Hybrid search over the knowledge index: by meaning (the question's vector against each passage's) and by words
// (Postgres full text), merged and re-ranked in lib/knowledge/merge.ts. Every query names the studio and the
// reader's audiences, and every result is checked again with canRead before it is returned.

const CANDIDATES = 30;
const VECTOR_TTL_MS = 10 * 60 * 1000;
const vectorCache = new Map<string, { vector: number[]; at: number }>();

async function queryVector(text: string): Promise<number[] | null> {
  const key = text.trim().toLowerCase().slice(0, 2000);
  if (!key || aiMocked()) return null;
  const hit = vectorCache.get(key);
  if (hit && Date.now() - hit.at < VECTOR_TTL_MS) return hit.vector;
  try {
    const vector = await embedText(key);
    if (vectorCache.size >= 200) vectorCache.delete(vectorCache.keys().next().value!);
    vectorCache.set(key, { vector, at: Date.now() });
    return vector;
  } catch (error) {
    console.error("Embedding a question failed", safeError(error));
    return null;
  }
}

function accessFilter(studioId: string, viewer: Viewer): SQL {
  const audiences = viewer.audiences.length ? viewer.audiences : ["none"];
  const where: SQL[] = [eq(knowledgeChunks.studioId, studioId), inArray(knowledgeChunks.visibility, audiences)];
  if (viewer.projectIds !== null) {
    where.push(viewer.projectIds.length ? or(isNull(knowledgeChunks.projectId), inArray(knowledgeChunks.projectId, viewer.projectIds))! : isNull(knowledgeChunks.projectId));
  }
  return and(...where)!;
}

const columns = {
  id: knowledgeChunks.id,
  sourceType: sql<SourceType>`${knowledgeChunks.sourceType}`,
  sourceId: knowledgeChunks.sourceId,
  projectId: knowledgeChunks.projectId,
  projectName: projects.name,
  visibility: knowledgeChunks.visibility,
  title: knowledgeChunks.title,
  url: knowledgeChunks.url,
  text: knowledgeChunks.text,
};

export type SearchOptions = { limit?: number; projectId?: string | null; types?: SourceType[] };

export async function searchKnowledge(studioId: string, viewer: Viewer, query: string, opts: SearchOptions = {}): Promise<KnowledgeHit[]> {
  if (!viewer.audiences.length || !query.trim()) return [];
  const base = accessFilter(studioId, viewer);
  const where = opts.types?.length ? and(base, inArray(knowledgeChunks.sourceType, opts.types))! : base;
  const tsv = sql`to_tsvector('english', ${knowledgeChunks.title} || ' ' || ${knowledgeChunks.text})`;
  const words = keywordQuery(query);
  try {
    const vector = await queryVector(query);
    const [byMeaning, byWords] = await Promise.all([
      vector
        ? db
            .select(columns)
            .from(knowledgeChunks)
            .leftJoin(projects, eq(knowledgeChunks.projectId, projects.id))
            .where(and(where, isNotNull(knowledgeChunks.embedding)))
            .orderBy(cosineDistance(knowledgeChunks.embedding, vector))
            .limit(CANDIDATES)
        : Promise.resolve([]),
      words
        ? db
            .select(columns)
            .from(knowledgeChunks)
            .leftJoin(projects, eq(knowledgeChunks.projectId, projects.id))
            .where(and(where, sql`${tsv} @@ to_tsquery('english', ${words})`))
            .orderBy(sql`ts_rank(${tsv}, to_tsquery('english', ${words})) desc`)
            .limit(CANDIDATES)
        : Promise.resolve([]),
    ]);
    const merged = mergeResults(byMeaning as KnowledgeHit[], byWords as KnowledgeHit[], { limit: opts.limit ?? 8, query, projectId: opts.projectId });
    return readable(merged, viewer);
  } catch (error) {
    // The assistant still answers from its other tools if the index cannot be read.
    console.error("Searching the assistant's index failed", safeError(error));
    return [];
  }
}
