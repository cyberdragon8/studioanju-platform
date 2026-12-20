// The rules of the product knowledge backfill, with no database or AI in sight: what it costs, how much a night may
// do, and which products go first. Keep this file free of imports: the durable workflow (workflows/product-knowledge.ts)
// runs it in a sandbox that only allows plain, deterministic code. The work itself is in lib/catalogue/knowledge.ts.

/** Gateway prices in US dollars per token (December 2026 live list). */
export const PRICES = {
  // anthropic/claude-haiku-5.5
  profileInput: 0.1 / 1e6,
  profileOutput: 0.5 / 1e6,
  // google/gemini-embedding-2, pictures counted as input tokens
  pictureEmbedding: 0.2 / 1e6,
  // openai/text-embedding-3-small
  textEmbedding: 0.02 / 1e6,
} as const;

/**
 * What one product typically uses, measured on 200 live products (December 2026): about 2,900 tokens of system prompt,
 * schema and words, about 1,100 tokens per picture at up to 1024 pixels, and a 650 token answer. Pictures are embedded
 * at 768 pixels, about 258 tokens each. Most products have one picture today; three is planned for, as galleries fill.
 */
export const TYPICAL = {
  picturesPerProduct: 3,
  profileInputTokensBase: 2900,
  profileInputTokensPerPicture: 1100,
  profileOutputTokens: 650,
  pictureEmbeddingTokens: 258,
  textEmbeddingTokens: 350,
} as const;

export type KnowledgeUsage = { profileInputTokens: number; profileOutputTokens: number; pictureTokens: number; textTokens: number };

export const noUsage = (): KnowledgeUsage => ({ profileInputTokens: 0, profileOutputTokens: 0, pictureTokens: 0, textTokens: 0 });

export const addUsage = (a: KnowledgeUsage, b: KnowledgeUsage): KnowledgeUsage => ({
  profileInputTokens: a.profileInputTokens + b.profileInputTokens,
  profileOutputTokens: a.profileOutputTokens + b.profileOutputTokens,
  pictureTokens: a.pictureTokens + b.pictureTokens,
  textTokens: a.textTokens + b.textTokens,
});

/** The cost of measured usage, in US dollars. */
export const usageCostUsd = (u: KnowledgeUsage) =>
  u.profileInputTokens * PRICES.profileInput + u.profileOutputTokens * PRICES.profileOutput + u.pictureTokens * PRICES.pictureEmbedding + u.textTokens * PRICES.textEmbedding;

/** The expected cost of profiling and embedding `products` products, in US dollars. */
export function estimateCostUsd(products: number, picturesPerProduct: number = TYPICAL.picturesPerProduct): number {
  const pictures = Math.max(0, Math.min(6, picturesPerProduct));
  const one = usageCostUsd({
    profileInputTokens: TYPICAL.profileInputTokensBase + pictures * TYPICAL.profileInputTokensPerPicture,
    profileOutputTokens: TYPICAL.profileOutputTokens,
    pictureTokens: pictures * TYPICAL.pictureEmbeddingTokens,
    textTokens: TYPICAL.textEmbeddingTokens,
  });
  return Math.max(0, products) * one;
}

export type NightlyLimits = { maxProducts: number; budgetUsd: number; batchSize: number };

/** A night's limits: from KNOWLEDGE_NIGHTLY_MAX and KNOWLEDGE_NIGHTLY_BUDGET_USD when set, otherwise 3,000 products and US$5. */
export function nightlyLimits(env: Record<string, string | undefined>): NightlyLimits {
  const num = (value: string | undefined, fallback: number, max: number) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
  };
  return { maxProducts: Math.floor(num(env.KNOWLEDGE_NIGHTLY_MAX, 3000, 20000)), budgetUsd: num(env.KNOWLEDGE_NIGHTLY_BUDGET_USD, 5, 100), batchSize: 25 };
}

export type BackfillProgress = { tried: number; done: number; spentUsd: number; batches: number };

/** A run never does more batches than this, whatever the limits say. */
export const MAX_BACKFILL_BATCHES = 800;

/**
 * Whether the backfill may take another batch: under the product cap, under the batch cap, and the money spent so far
 * plus what the next batch is expected to cost is within the night's budget. Products that fail count toward the cap
 * at half weight, so a night of failures still ends.
 */
export function mayContinue(progress: BackfillProgress, limits: NightlyLimits): boolean {
  if (progress.batches >= MAX_BACKFILL_BATCHES) return false;
  if (progress.done + (progress.tried - progress.done) / 2 >= limits.maxProducts) return false;
  const next = Math.min(limits.batchSize, limits.maxProducts - progress.done);
  return next > 0 && progress.spentUsd + estimateCostUsd(next) <= limits.budgetUsd;
}

/** How many products the next batch takes, so the night never goes over its product cap. */
export const nextBatchSize = (progress: BackfillProgress, limits: NightlyLimits) => Math.max(0, Math.min(limits.batchSize, limits.maxProducts - progress.done));

/** The order products are profiled in: those on a project first, then those added in the last 30 days, then the rest. */
export const PRIORITY_TIERS = ["in_project", "newest", "rest"] as const;
export type PriorityTier = (typeof PRIORITY_TIERS)[number];

export const NEWEST_DAYS = 30;

export function priorityTier(p: { inProject: boolean; createdAt: Date | string }, now: Date): PriorityTier {
  if (p.inProject) return "in_project";
  return now.getTime() - new Date(p.createdAt).getTime() <= NEWEST_DAYS * 86400000 ? "newest" : "rest";
}

/** Sorts products into backfill order: by tier, then newest first, then by id so the order is stable. */
export function backfillOrder<T extends { id: string; inProject: boolean; createdAt: Date | string }>(rows: T[], now: Date): T[] {
  const tier = (r: T) => PRIORITY_TIERS.indexOf(priorityTier(r, now));
  return [...rows].sort((a, b) => tier(a) - tier(b) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Why a product needs profiling, or null when it is up to date. Mirrors the SQL in lib/catalogue/knowledge.ts. */
export function profileNeed(
  p: { profileVersion: number | null; fingerprint: string | null; currentFingerprint: string; hasPicture: boolean; imageEmbedded: boolean },
  version: number,
): "new" | "outdated" | "changed" | "picture" | null {
  if (p.profileVersion == null) return "new";
  if (p.profileVersion < version) return "outdated";
  if (p.fingerprint !== p.currentFingerprint) return "changed";
  if (p.hasPicture && !p.imageEmbedded) return "picture";
  return null;
}

/** "US$1.15" for the reports. */
export const usd = (n: number) => `US$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString("en-AU")}`;
