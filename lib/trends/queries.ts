import "server-only";
import { and, asc, count, desc, eq, getTableColumns, inArray, isNotNull, max, sql } from "drizzle-orm";
import { knowledgeReady } from "@/lib/catalogue/knowledge";
import { familiesFromWords, traitsFromLook } from "@/lib/catalogue/match-rank";
import { db } from "@/lib/db";
import { productKnowledge, products, projectTrendSettings, schemeTrendNotes, studioTrendSettings, trendBriefs, trendItems, trendSources, trendThemes, users } from "@/lib/db/schema";
import type { ProjectTrendMode, TrendBriefStatus } from "@/lib/db/schema/trends";
import { isMissingTable } from "@/lib/learn/db-errors";
import { trendsReady } from "./ready";
import { activeBrief, buildTrendContext, DEFAULT_TREND_SETTINGS, trendScore, trendUseFor, type ScoringTheme, type TrendContext, type TrendScore, type TrendSettings, type TrendUse } from "./rules";
import { SOURCE_SEEDS } from "./sources";
import { safeError } from "@/lib/log/safe-error";

// Reading Trends. Every query takes the studio id and filters on it. Each one is safe before the migration is run:
// it answers as if trends were off.

/** The studio's switches. Every switch is off until an admin changes it, and before the migration. */
export async function getTrendSettings(studioId: string): Promise<TrendSettings> {
  if (!(await trendsReady())) return DEFAULT_TREND_SETTINGS;
  const [row] = await db.select().from(studioTrendSettings).where(eq(studioTrendSettings.studioId, studioId)).limit(1);
  return row ? { collect: row.collect, useProducts: row.useProducts, useFinishes: row.useFinishes, strength: row.strength, excludeFading: row.excludeFading } : DEFAULT_TREND_SETTINGS;
}

/** A project's own choice: Studio Default unless set. */
export async function getProjectTrendMode(studioId: string, projectId: string): Promise<ProjectTrendMode> {
  if (!(await trendsReady())) return "default";
  const [row] = await db
    .select({ mode: projectTrendSettings.mode })
    .from(projectTrendSettings)
    .where(and(eq(projectTrendSettings.studioId, studioId), eq(projectTrendSettings.projectId, projectId)))
    .limit(1);
  return row?.mode ?? "default";
}

/** Adds any default source the studio does not have yet. Sources a studio already has are left as they are. */
export async function ensureSources(studioId: string): Promise<void> {
  const have = new Set((await db.select({ key: trendSources.key }).from(trendSources).where(eq(trendSources.studioId, studioId))).map((r) => r.key));
  const missing = SOURCE_SEEDS.filter((s) => !have.has(s.key));
  if (!missing.length) return;
  await db
    .insert(trendSources)
    .values(missing.map((s) => ({ studioId, key: s.key, name: s.name, region: s.region, kind: s.kind, website: s.website, feedUrl: s.feedUrl, enabled: s.enabled, notes: s.notes })))
    .onConflictDoNothing();
}

// Every column of a source except its logo, which has its own migration and is read only once that has run
// (lib/trends/source-logo.ts). Selecting the logo columns before then would fail the whole Trends page.
type SourceColumns = Omit<ReturnType<typeof getTableColumns<typeof trendSources>>, "logoPathname" | "logoCheckedAt">;
export const sourceColumns = Object.fromEntries(Object.entries(getTableColumns(trendSources)).filter(([key]) => key !== "logoPathname" && key !== "logoCheckedAt")) as SourceColumns;

export type SourceRow = Omit<typeof trendSources.$inferSelect, "logoPathname" | "logoCheckedAt"> & { items: number; lastNote: { text: string; at: Date } | null; forecasts: number };

export async function listSources(studioId: string): Promise<SourceRow[]> {
  const [sources, counts, notes] = await Promise.all([
    db.select(sourceColumns).from(trendSources).where(eq(trendSources.studioId, studioId)).orderBy(asc(trendSources.region), asc(trendSources.name)),
    db
      .select({ sourceId: trendItems.sourceId, kind: trendItems.kind, n: count() })
      .from(trendItems)
      .where(and(eq(trendItems.studioId, studioId), isNotNull(trendItems.sourceId)))
      .groupBy(trendItems.sourceId, trendItems.kind),
    db
      .select({ sourceId: trendItems.sourceId, summary: trendItems.summary, at: trendItems.collectedAt })
      .from(trendItems)
      .where(and(eq(trendItems.studioId, studioId), eq(trendItems.kind, "note")))
      .orderBy(desc(trendItems.collectedAt))
      .limit(400),
  ]);
  return sources.map((s) => {
    const note = notes.find((n) => n.sourceId === s.id);
    return {
      ...s,
      items: counts.filter((c) => c.sourceId === s.id && c.kind === "feed").reduce((n, c) => n + c.n, 0),
      forecasts: counts.filter((c) => c.sourceId === s.id && c.kind === "forecast").reduce((n, c) => n + c.n, 0),
      lastNote: note?.summary ? { text: note.summary, at: note.at } : null,
    };
  });
}

export type BriefRow = {
  id: string;
  month: string;
  status: TrendBriefStatus;
  summary: string | null;
  progress: string | null;
  error: string | null;
  createdAt: Date;
  approvedAt: Date | null;
  approvedByName: string | null;
  madeByName: string | null;
  estimatedCostUsd: number | null;
  costUsd: number | null;
  signals: (typeof trendBriefs.$inferSelect)["signals"];
  themes: number;
};

/** Every brief, newest first, with who approved it and how many themes it has. */
export async function listBriefs(studioId: string, limit = 36): Promise<BriefRow[]> {
  const approver = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${trendBriefs.approvedBy})`;
  const maker = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${trendBriefs.madeBy})`;
  const themeCount = sql<number>`(select count(*) from ${trendThemes} t where t.brief_id = ${trendBriefs.id})`.mapWith(Number);
  const rows = await db
    .select({
      id: trendBriefs.id,
      month: trendBriefs.month,
      status: trendBriefs.status,
      summary: trendBriefs.summary,
      progress: trendBriefs.progress,
      error: trendBriefs.error,
      createdAt: trendBriefs.createdAt,
      approvedAt: trendBriefs.approvedAt,
      approvedByName: approver,
      madeByName: maker,
      estimatedCostUsd: trendBriefs.estimatedCostUsd,
      costUsd: trendBriefs.costUsd,
      signals: trendBriefs.signals,
      themes: themeCount,
    })
    .from(trendBriefs)
    .where(eq(trendBriefs.studioId, studioId))
    .orderBy(desc(trendBriefs.month), desc(trendBriefs.createdAt))
    .limit(limit);
  return rows;
}

export type ThemeRow = Omit<typeof trendThemes.$inferSelect, "embedding">;

const themeColumns = {
  id: trendThemes.id,
  studioId: trendThemes.studioId,
  briefId: trendThemes.briefId,
  kind: trendThemes.kind,
  name: trendThemes.name,
  description: trendThemes.description,
  colourHex: trendThemes.colourHex,
  momentum: trendThemes.momentum,
  confidence: trendThemes.confidence,
  strength: trendThemes.strength,
  evidence: trendThemes.evidence,
  attributes: trendThemes.attributes,
  position: trendThemes.position,
  edited: trendThemes.edited,
  createdAt: trendThemes.createdAt,
};

/** The themes of some briefs, in their order, without their vectors. */
export async function themesOf(studioId: string, briefIds: string[]): Promise<ThemeRow[]> {
  if (!briefIds.length) return [];
  return db
    .select(themeColumns)
    .from(trendThemes)
    .where(and(eq(trendThemes.studioId, studioId), inArray(trendThemes.briefId, briefIds)))
    .orderBy(asc(trendThemes.position), asc(trendThemes.createdAt));
}

/** The latest approved brief, the only one that may influence selection. */
export async function getActiveBrief(studioId: string): Promise<{ id: string; month: string } | null> {
  const rows = await db
    .select({ id: trendBriefs.id, month: trendBriefs.month, status: trendBriefs.status, approvedAt: trendBriefs.approvedAt, createdAt: trendBriefs.createdAt })
    .from(trendBriefs)
    .where(and(eq(trendBriefs.studioId, studioId), eq(trendBriefs.status, "approved")))
    .orderBy(desc(trendBriefs.month), desc(trendBriefs.approvedAt))
    .limit(5);
  const brief = activeBrief(rows);
  return brief ? { id: brief.id, month: brief.month } : null;
}

const toScoring = (t: ThemeRow): ScoringTheme => ({ id: t.id, name: t.name, kind: t.kind, momentum: t.momentum, confidence: t.confidence, colourHex: t.colourHex, attributes: t.attributes });

/**
 * What selection gets for a project: the approved brief's themes and the cap, or null when trends play no part
 * (the switches are off, the project is set to Off, there is no approved brief, or the migration is not run). Any
 * database trouble also gives null, so selection carries on exactly as before.
 */
export async function trendContextFor(studioId: string, projectId: string | null, use: TrendUse): Promise<TrendContext | null> {
  try {
    if (!(await trendsReady())) return null;
    const [settings, projectMode] = await Promise.all([getTrendSettings(studioId), projectId ? getProjectTrendMode(studioId, projectId) : Promise.resolve(null)]);
    // No switch on for this project means no further reads.
    if (!trendUseFor(settings, projectMode, use)) return null;
    const brief = await getActiveBrief(studioId);
    if (!brief) return null;
    const themes = (await themesOf(studioId, [brief.id])).map(toScoring);
    return buildTrendContext({ ready: true, settings, projectMode, use, brief, themes });
  } catch (error) {
    if (!isMissingTable(error)) console.error("Reading trends failed", safeError(error));
    return null;
  }
}

/**
 * Each product's trend score against the approved themes: its look vector's likeness to each theme's vector (worked
 * out in the database), plus its materials, colour families and styles. Products with no look vector are scored on
 * their words alone. Empty on any failure, which leaves the order as it was.
 */
export async function productTrendScores(studioId: string, ctx: TrendContext, productIds: string[]): Promise<Map<string, TrendScore>> {
  const out = new Map<string, TrendScore>();
  if (!ctx.themes.length || !productIds.length) return out;
  const ids = [...new Set(productIds)].slice(0, 600);
  const themeIds = ctx.themes.map((t) => t.id);
  const profiled = await knowledgeReady();
  const [sims, rows, known] = await Promise.all([
    db
      .select({ productId: products.id, themeId: trendThemes.id, sim: sql<number>`1 - (${products.lookEmbedding} <=> ${trendThemes.embedding})`.mapWith(Number) })
      .from(products)
      .innerJoin(trendThemes, and(eq(trendThemes.studioId, studioId), inArray(trendThemes.id, themeIds), isNotNull(trendThemes.embedding)))
      .where(and(eq(products.studioId, studioId), inArray(products.id, ids), isNotNull(products.lookEmbedding))),
    db
      .select({ id: products.id, name: products.name, productType: products.productType, colour: products.colour, materials: products.materials, styleTags: products.styleTags, lookDescription: products.lookDescription })
      .from(products)
      .where(and(eq(products.studioId, studioId), inArray(products.id, ids))),
    profiled
      ? db
          .select({ id: productKnowledge.productId, material: productKnowledge.primaryMaterial, family: productKnowledge.colourFamily, styles: productKnowledge.styleTags })
          .from(productKnowledge)
          .where(and(eq(productKnowledge.studioId, studioId), inArray(productKnowledge.productId, ids)))
      : Promise.resolve([] as { id: string; material: string | null; family: string | null; styles: string[] | null }[]),
  ]);
  const similarity = new Map<string, Record<string, number>>();
  for (const s of sims) similarity.set(s.productId, { ...(similarity.get(s.productId) ?? {}), [s.themeId]: s.sim });
  const knowledge = new Map(known.map((k) => [k.id, k]));
  for (const r of rows) {
    const traits = traitsFromLook(r);
    const k = knowledge.get(r.id);
    const score = trendScore(ctx.themes, {
      text: [traits.text, k?.material].filter(Boolean).join(" "),
      colourFamilies: [...new Set([...traits.colourFamilies, ...(k?.family ? [k.family] : []), ...familiesFromWords(r.materials ?? "")])],
      styles: [...new Set([...traits.styles, ...(k?.styles ?? []).map((s) => s.toLowerCase())])],
      similarity: similarity.get(r.id),
    });
    if (score.score > 0) out.set(r.id, score);
  }
  return out;
}

/** The studio note on each scheme that leans to an approved theme. Empty before the migration. */
export async function schemeTrendNotesFor(studioId: string, schemeIds: string[]): Promise<Map<string, string>> {
  if (!schemeIds.length || !(await trendsReady())) return new Map();
  try {
    const rows = await db
      .select({ schemeId: schemeTrendNotes.schemeId, note: schemeTrendNotes.note })
      .from(schemeTrendNotes)
      .where(and(eq(schemeTrendNotes.studioId, studioId), inArray(schemeTrendNotes.schemeId, schemeIds)));
    return new Map(rows.map((r) => [r.schemeId, r.note]));
  } catch {
    return new Map();
  }
}

/** Feed items, notes and forecasts collected for the studio since a moment, newest first. */
export async function itemsSince(studioId: string, since: Date, limit = 600) {
  return db
    .select({ id: trendItems.id, kind: trendItems.kind, title: trendItems.title, url: trendItems.url, summary: trendItems.summary, publishedAt: trendItems.publishedAt, collectedAt: trendItems.collectedAt, sourceId: trendItems.sourceId, sourceName: trendSources.name, region: trendSources.region })
    .from(trendItems)
    .leftJoin(trendSources, eq(trendItems.sourceId, trendSources.id))
    .where(and(eq(trendItems.studioId, studioId), sql`${trendItems.collectedAt} >= ${since}`))
    .orderBy(desc(trendItems.collectedAt))
    .limit(limit);
}

/**
 * For a theme's evidence: each collected article's source id and date, by its link. Older briefs kept only the
 * source's name, so the page fills these in. Empty on any trouble: the name and initials still show.
 */
export async function evidenceDetails(studioId: string, urls: string[]): Promise<Map<string, { sourceId: string | null; date: string | null }>> {
  const unique = [...new Set(urls.filter(Boolean))].slice(0, 500);
  if (!unique.length) return new Map();
  try {
    const rows = await db
      .select({ url: trendItems.url, sourceId: trendItems.sourceId, publishedAt: trendItems.publishedAt })
      .from(trendItems)
      .where(and(eq(trendItems.studioId, studioId), eq(trendItems.kind, "feed"), inArray(trendItems.url, unique)));
    return new Map(rows.filter((r) => r.url).map((r) => [r.url as string, { sourceId: r.sourceId, date: r.publishedAt ? r.publishedAt.toISOString().slice(0, 10) : null }]));
  } catch {
    return new Map();
  }
}

/** When the studio last collected anything, and whether a brief is being made right now. */
export async function trendActivity(studioId: string): Promise<{ lastCollected: Date | null; making: boolean }> {
  const [[collected], [making]] = await Promise.all([
    db.select({ at: max(trendSources.lastCollectedAt) }).from(trendSources).where(eq(trendSources.studioId, studioId)),
    db.select({ n: count() }).from(trendBriefs).where(and(eq(trendBriefs.studioId, studioId), eq(trendBriefs.status, "making"), sql`${trendBriefs.createdAt} > now() - interval '30 minutes'`)),
  ]);
  return { lastCollected: collected?.at ?? null, making: (making?.n ?? 0) > 0 };
}

