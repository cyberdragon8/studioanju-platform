import "server-only";
import { and, eq } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { embedTextForPictures } from "@/lib/ai/embed-image";
import { aiMocked, models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { searchEmbeddings } from "@/lib/db/schema";
import { normaliseQuery } from "./search-query";

// The vector for a search's words. Asking the embedding model takes a third of a second to a second, so every
// vector is kept: in this server's memory for repeat searches and paging, and in the search_embeddings table so
// every server, and the next deploy, finds it without asking again. scripts/prewarm-search-embeddings.ts fills the
// table with product type names and common style words ahead of time.

const MEMORY_MAX = 500;
const memory = new Map<string, number[]>();


function remember(key: string, vector: number[]) {
  memory.delete(key);
  if (memory.size >= MEMORY_MAX) memory.delete(memory.keys().next().value!);
  memory.set(key, vector);
}

const toVector = (value: unknown): number[] | null => {
  if (Array.isArray(value)) return value.map(Number);
  if (typeof value === "string" && value.startsWith("[")) return JSON.parse(value) as number[];
  return null;
};

/** A vector already worked out for these words, from memory or the table. Never asks the embedding model. */
export async function knownQueryVector(text: string): Promise<{ vector: number[]; from: "memory" | "table" } | null> {
  const key = normaliseQuery(text);
  if (!key || aiMocked()) return null;
  const hit = memory.get(key);
  if (hit) {
    remember(key, hit);
    return { vector: hit, from: "memory" };
  }
  try {
    const [row] = await db
      .select({ embedding: searchEmbeddings.embedding })
      .from(searchEmbeddings)
      .where(and(eq(searchEmbeddings.model, models.embedding), eq(searchEmbeddings.query, key)))
      .limit(1);
    const vector = toVector(row?.embedding);
    if (!vector) return null;
    remember(key, vector);
    return { vector, from: "table" };
  } catch (error) {
    // Before the table exists, or if it cannot be read, the model is asked instead.
    console.error("Reading a saved search vector failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Asks the embedding model, then keeps the answer. Null when the model cannot be reached: search works on words alone. */
export async function embedQuery(text: string): Promise<number[] | null> {
  const key = normaliseQuery(text);
  if (!key || aiMocked()) return null;
  try {
    const vector = await embedText(key);
    remember(key, vector);
    // Not waited for: the results do not depend on it.
    void saveQueryVectors([{ query: key, vector }]);
    return vector;
  } catch (error) {
    console.error("Embedding a search failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The vector for these words: kept, or asked for. */
export async function queryVector(text: string): Promise<number[] | null> {
  return (await knownQueryVector(text))?.vector ?? embedQuery(text);
}

/** Saves vectors for later searches. A failure only means the model is asked again next time. */
export async function saveQueryVectors(rows: { query: string; vector: number[] }[]) {
  if (!rows.length) return;
  try {
    await db
      .insert(searchEmbeddings)
      .values(rows.map((r) => ({ model: models.embedding, query: normaliseQuery(r.query), embedding: r.vector })))
      .onConflictDoNothing();
  } catch (error) {
    console.error("Saving a search vector failed", error instanceof Error ? error.message : error);
  }
}

// ----- Words in the picture space -----
// The same words as a vector in the picture space (models.imageEmbedding), so a search can be matched against product
// pictures as well as their descriptions. Kept the same way, in memory and in search_embeddings under that model's name.

const pictureMemory = new Map<string, number[]>();

function rememberPicture(key: string, vector: number[]) {
  pictureMemory.delete(key);
  if (pictureMemory.size >= MEMORY_MAX) pictureMemory.delete(pictureMemory.keys().next().value!);
  pictureMemory.set(key, vector);
}

/** A picture space vector already worked out for these words. Never asks the model. */
export async function knownPictureQueryVector(text: string): Promise<number[] | null> {
  const key = normaliseQuery(text);
  if (!key || aiMocked()) return null;
  const hit = pictureMemory.get(key);
  if (hit) return hit;
  try {
    const [row] = await db
      .select({ embedding: searchEmbeddings.embedding })
      .from(searchEmbeddings)
      .where(and(eq(searchEmbeddings.model, models.imageEmbedding), eq(searchEmbeddings.query, key)))
      .limit(1);
    const vector = toVector(row?.embedding);
    if (vector) rememberPicture(key, vector);
    return vector;
  } catch {
    return null;
  }
}

/** The picture space vector for these words: kept, or asked for. Null when the model cannot be reached. */
export async function pictureQueryVector(text: string): Promise<number[] | null> {
  const known = await knownPictureQueryVector(text);
  if (known) return known;
  const key = normaliseQuery(text);
  if (!key || aiMocked()) return null;
  try {
    const vector = await embedTextForPictures(key);
    rememberPicture(key, vector);
    // Only search sized words are kept in the table. Long descriptions are rarely asked for twice.
    if (key.length <= 200)
      void db
      .insert(searchEmbeddings)
      .values({ model: models.imageEmbedding, query: key, embedding: vector })
      .onConflictDoNothing()
      .catch((error: unknown) => console.error("Saving a picture search vector failed", error instanceof Error ? error.message : error));
    return vector;
  } catch (error) {
    console.error("Embedding a search for pictures failed", error instanceof Error ? error.message : error);
    return null;
  }
}
