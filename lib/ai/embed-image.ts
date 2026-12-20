import "server-only";
import { embed, embedMany } from "ai";
import sharp from "sharp";
import { IMAGE_EMBEDDING_DIMENSIONS } from "@/lib/db/schema";
import { aiMocked, models } from "./models";

export { averageVector } from "@/lib/catalogue/match-rank";

// Picture vectors: a picture (or words) turned into a vector in one shared space, so a product's photo, an
// inspiration image and a photo of a room can be compared directly. Anyone matching pictures to products should use
// these, so every vector is from the same model and size (product_knowledge, inspiration_image_vectors).

export type Picture = { data: Buffer; contentType: string };

/** Pictures are shrunk to this many pixels on the long side before they are sent. Enough for shape, colour and texture. */
const MAX_SIDE = 768;
/** How many pictures go in one request. */
const PER_CALL = 8;

type Part = { inlineData: { mimeType: string; data: string } };
const providerOptions = (content?: Part[][]) => ({ google: { outputDimensionality: IMAGE_EMBEDDING_DIMENSIONS, ...(content ? { content } : {}) } });

/** Shrinks a picture to a modest JPEG. A picture that cannot be read is sent as it is. */
export async function shrinkPicture(picture: Picture, maxSide = MAX_SIDE): Promise<Picture> {
  try {
    const data = await sharp(picture.data, { failOn: "none" }).rotate().resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    return { data, contentType: "image/jpeg" };
  } catch {
    return picture;
  }
}

/** A stand in vector for tests and local work, the same every time for the same bytes. */
function mockVector(seed: Buffer | string): number[] {
  const bytes = typeof seed === "string" ? Buffer.from(seed) : seed;
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i += Math.max(1, Math.floor(bytes.length / 512))) h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
  return Array.from({ length: IMAGE_EMBEDDING_DIMENSIONS }, (_, i) => Math.sin(h + i * 0.37));
}

function check(vector: number[]) {
  if (vector.length !== IMAGE_EMBEDDING_DIMENSIONS) throw new Error(`Picture vector has ${vector.length} dimensions, expected ${IMAGE_EMBEDDING_DIMENSIONS}`);
  return vector;
}

/** One vector per picture, in order. */
export async function embedPictures(pictures: Picture[]): Promise<{ vectors: number[][]; tokens: number }> {
  if (!pictures.length) return { vectors: [], tokens: 0 };
  if (aiMocked()) return { vectors: pictures.map((p) => mockVector(p.data)), tokens: 0 };
  const small = await Promise.all(pictures.map((p) => shrinkPicture(p)));
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < small.length; i += PER_CALL) {
    const part = small.slice(i, i + PER_CALL);
    const result = await embedMany({
      model: models.imageEmbedding,
      // The words are empty: each value's content is its picture, given below.
      values: part.map(() => ""),
      providerOptions: providerOptions(part.map((p) => [{ inlineData: { mimeType: p.contentType, data: p.data.toString("base64") } }])),
    });
    vectors.push(...result.embeddings.map(check));
    tokens += result.usage?.tokens ?? 0;
  }
  return { vectors, tokens };
}

/** Words as a vector in the picture space, so "curved boucle sofa" can be matched against product pictures. */
export async function embedTextForPictures(text: string): Promise<number[]> {
  const value = text.trim().slice(0, 2000);
  if (aiMocked()) return mockVector(value);
  const { embedding } = await embed({ model: models.imageEmbedding, value, providerOptions: providerOptions() });
  return check(embedding);
}
