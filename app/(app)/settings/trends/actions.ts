"use server";

import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { embedText } from "@/lib/ai/embed";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { COLOUR_FAMILIES } from "@/lib/catalogue/profile";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { projects, projectTrendSettings, studioTrendSettings, trendBriefs, trendItems, trendSources, trendThemes } from "@/lib/db/schema";
import type { ThemeAttributes } from "@/lib/db/schema/trends";
import { jobs } from "@/lib/jobs/start";
import { allowRequest } from "@/lib/security/rate-limit";
import { startBrief, themeEmbeddingText } from "@/lib/trends/brief";
import { readFeed } from "@/lib/trends/collect";
import { cleanHex } from "@/lib/trends/colour";
import { getTrendSettings } from "@/lib/trends/queries";
import { deleteSourceLogo } from "@/lib/trends/source-logo";
import { trendsReady } from "@/lib/trends/ready";
import { canApproveBrief, canEditBrief } from "@/lib/trends/rules";
import { isSeedKey } from "@/lib/trends/sources";
import { newSourceSchema, parseWords, projectTrendModeSchema, sourceNoteSchema, themeSchema, trendSettingsSchema } from "@/lib/trends/validation";

// Settings, Trends. Studio admins only. Every change is written to the audit log, and approving a brief most of all:
// only the latest approved brief can influence selection, and only once an admin has switched that on.

type Fail = { ok: false; formError: string } | { ok: false; fieldErrors: Record<string, string[] | undefined> };
const fail = (formError: string) => ({ ok: false as const, formError });
const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const notReady = fail("Trends is not ready yet. It needs a database update first.");
const uuid = z.uuid();

async function admin(): Promise<StudioContext | null> {
  const ctx = await requirePermission("studio.manage_team");
  return (await trendsReady()) ? ctx : null;
}

const log = (ctx: StudioContext, action: string, targetType: string, targetId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType, targetId, meta });

// ----- How It Is Used -----

export async function saveTrendSettings(input: unknown): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const parsed = trendSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const before = await getTrendSettings(ctx.studio.id);
  const values = { ...parsed.data, updatedBy: ctx.user.id, updatedAt: new Date() };
  await db.insert(studioTrendSettings).values({ studioId: ctx.studio.id, ...values }).onConflictDoUpdate({ target: studioTrendSettings.studioId, set: values });
  await log(ctx, "trends.settings_changed", "studio", ctx.studio.id, { before, after: parsed.data });
  return { ok: true };
}

// ----- Briefs -----

export async function makeBriefNow(): Promise<{ ok: true; briefId: string } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  if (!(await allowRequest(`trend-brief:${ctx.studio.id}`, 4, 60 * 60 * 24))) return fail("A brief has been made a few times today. Try again tomorrow.");
  const briefId = await startBrief(ctx.studio.id, ctx.user.id);
  if (!briefId) return fail("A brief is already being made. It will show here when it is ready.");
  await jobs.trendBrief(ctx.studio.id, briefId);
  await log(ctx, "trends.brief_requested", "trend_brief", briefId);
  return { ok: true, briefId };
}

async function briefOf(ctx: StudioContext, briefId: string) {
  if (!uuid.safeParse(briefId).success) return null;
  const [row] = await db.select().from(trendBriefs).where(and(eq(trendBriefs.studioId, ctx.studio.id), eq(trendBriefs.id, briefId))).limit(1);
  return row ?? null;
}

const themeCount = async (briefId: string) => (await db.select({ n: count() }).from(trendThemes).where(eq(trendThemes.briefId, briefId)))[0]?.n ?? 0;

export async function approveBrief(briefId: string): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const brief = await briefOf(ctx, briefId);
  if (!brief) return fail("That brief no longer exists.");
  const themes = await themeCount(briefId);
  if (!canApproveBrief(brief.status, themes)) return fail(brief.status === "approved" ? "This brief is already approved." : "Only a draft with at least one theme can be approved.");
  const now = new Date();
  await db.update(trendBriefs).set({ status: "approved", approvedAt: now, approvedBy: ctx.user.id, updatedAt: now }).where(and(eq(trendBriefs.studioId, ctx.studio.id), eq(trendBriefs.id, briefId), eq(trendBriefs.status, "draft")));
  await log(ctx, "trends.brief_approved", "trend_brief", briefId, { month: brief.month, themes });
  return { ok: true };
}

export async function withdrawApproval(briefId: string): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const brief = await briefOf(ctx, briefId);
  if (!brief || brief.status !== "approved") return fail("That brief is not approved.");
  await db.update(trendBriefs).set({ status: "draft", approvedAt: null, approvedBy: null, updatedAt: new Date() }).where(and(eq(trendBriefs.studioId, ctx.studio.id), eq(trendBriefs.id, briefId)));
  await log(ctx, "trends.brief_withdrawn", "trend_brief", briefId, { month: brief.month });
  return { ok: true };
}

/** A theme's words as attributes: colour families by name, the rest kept as materials, styles or words. */
function attributesFrom(list: string[], kind: string, before: ThemeAttributes | null): ThemeAttributes {
  const families = list.filter((w) => (COLOUR_FAMILIES as readonly string[]).includes(w));
  const rest = list.filter((w) => !families.includes(w));
  const materials = rest.filter((w) => before?.materials.includes(w));
  const styles = rest.filter((w) => before?.styles.includes(w) || (kind === "style" && !materials.includes(w)));
  const words = rest.filter((w) => !materials.includes(w) && !styles.includes(w));
  return { materials: kind === "material" || kind === "finish" ? [...new Set([...materials, ...words])] : materials, colourFamilies: families, styles, words: kind === "material" || kind === "finish" ? [] : words };
}

export async function saveTheme(briefId: string, themeId: string | null, input: unknown): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const brief = await briefOf(ctx, briefId);
  if (!brief) return fail("That brief no longer exists.");
  if (!canEditBrief(brief.status)) return fail("Only a draft can be changed. Withdraw the approval first.");
  const d = parsed.data;
  const [before] = themeId && uuid.safeParse(themeId).success ? await db.select().from(trendThemes).where(and(eq(trendThemes.briefId, briefId), eq(trendThemes.id, themeId))).limit(1) : [];
  if (themeId && !before) return fail("That theme no longer exists.");
  const attributes = attributesFrom(parseWords(d.words), d.kind, before?.attributes ?? null);
  const values = { kind: d.kind, name: d.name, description: d.description, colourHex: cleanHex(d.colourHex), momentum: d.momentum, attributes, edited: true };
  // A new vector for the changed words, so matching follows the edit. Without one the theme matches on its words.
  const embedding = await embedText(themeEmbeddingText({ name: d.name, description: d.description, attributes })).catch(() => null);
  if (before) {
    await db.update(trendThemes).set({ ...values, embedding }).where(and(eq(trendThemes.briefId, briefId), eq(trendThemes.id, before.id)));
    await log(ctx, "trends.theme_changed", "trend_brief", briefId, { themeId: before.id, name: d.name });
  } else {
    const position = await themeCount(briefId);
    const [row] = await db.insert(trendThemes).values({ studioId: ctx.studio.id, briefId, ...values, embedding, confidence: 0.6, strength: 0.4, position }).returning({ id: trendThemes.id });
    await log(ctx, "trends.theme_added", "trend_brief", briefId, { themeId: row.id, name: d.name });
  }
  return { ok: true };
}

export async function removeTheme(briefId: string, themeId: string): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const brief = await briefOf(ctx, briefId);
  if (!brief || !uuid.safeParse(themeId).success) return fail("That theme no longer exists.");
  if (!canEditBrief(brief.status)) return fail("Only a draft can be changed. Withdraw the approval first.");
  const removed = await db.delete(trendThemes).where(and(eq(trendThemes.studioId, ctx.studio.id), eq(trendThemes.briefId, briefId), eq(trendThemes.id, themeId))).returning({ name: trendThemes.name });
  if (removed[0]) await log(ctx, "trends.theme_removed", "trend_brief", briefId, { themeId, name: removed[0].name });
  return { ok: true };
}

// ----- Sources -----

async function sourceOf(ctx: StudioContext, sourceId: string) {
  if (!uuid.safeParse(sourceId).success) return null;
  const [row] = await db.select({ id: trendSources.id, key: trendSources.key, name: trendSources.name }).from(trendSources).where(and(eq(trendSources.studioId, ctx.studio.id), eq(trendSources.id, sourceId))).limit(1);
  return row ?? null;
}

export async function setSourceEnabled(sourceId: string, enabled: boolean): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const source = await sourceOf(ctx, sourceId);
  if (!source) return fail("That source no longer exists.");
  await db.update(trendSources).set({ enabled: Boolean(enabled), updatedAt: new Date() }).where(eq(trendSources.id, source.id));
  await log(ctx, enabled ? "trends.source_on" : "trends.source_off", "trend_source", source.id, { name: source.name });
  return { ok: true };
}

/** A few lines on what an admin read in a source this month. Kept as a note and read into the next brief. */
export async function addSourceNote(sourceId: string, input: unknown): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const parsed = sourceNoteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const source = await sourceOf(ctx, sourceId);
  if (!source) return fail("That source no longer exists.");
  await db.insert(trendItems).values({ studioId: ctx.studio.id, sourceId: source.id, kind: "note", title: `Note on ${source.name}`, summary: parsed.data.text, key: `note:${randomUUID()}`, createdBy: ctx.user.id });
  await log(ctx, "trends.note_added", "trend_source", source.id, { name: source.name });
  return { ok: true };
}

/** Adds a source of the studio's own. A feed address is read once first, and kept only if it works and robots.txt allows it. */
export async function addSource(input: unknown): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const parsed = newSourceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  const key = `own-${randomUUID().slice(0, 8)}`;
  if (d.feedUrl) {
    try {
      const items = await readFeed({ id: "check", key, name: d.name, feedUrl: d.feedUrl }, new Date());
      if (!items.length) return { ok: false, fieldErrors: { feedUrl: ["That feed has no recent items. Leave it empty to keep this as a reference link."] } };
    } catch (error) {
      return { ok: false, fieldErrors: { feedUrl: [error instanceof Error && error.message.length < 140 ? error.message : "That feed could not be read. Check the address, or leave it empty."] } };
    }
  }
  const [row] = await db.insert(trendSources).values({ studioId: ctx.studio.id, key, name: d.name, region: d.region, kind: d.kind, website: d.website, feedUrl: d.feedUrl || null, enabled: true }).returning({ id: trendSources.id });
  await log(ctx, "trends.source_added", "trend_source", row.id, { name: d.name, feed: Boolean(d.feedUrl) });
  return { ok: true };
}

/** Removes a source the studio added. The starting sources can only be switched off. */
export async function removeSource(sourceId: string): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const source = await sourceOf(ctx, sourceId);
  if (!source) return fail("That source no longer exists.");
  if (isSeedKey(source.key)) return fail("A starting source can be switched off but not removed.");
  await deleteSourceLogo(ctx.studio.id, source.id);
  await db.delete(trendSources).where(eq(trendSources.id, source.id));
  await log(ctx, "trends.source_removed", "trend_source", source.id, { name: source.name });
  return { ok: true };
}

// ----- A project's own choice -----

/** Studio Default, On or Off for one project. Studio admins only, since On uses trends whatever the studio's switch. */
export async function setProjectTrendMode(projectId: string, mode: unknown): Promise<{ ok: true } | Fail> {
  const ctx = await admin();
  if (!ctx) return notReady;
  const parsed = projectTrendModeSchema.safeParse(mode);
  if (!parsed.success || !uuid.safeParse(projectId).success) return fail("Choose Studio Default, On or Off.");
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1);
  if (!project) return fail("That project no longer exists.");
  const values = { mode: parsed.data, updatedBy: ctx.user.id, updatedAt: new Date() };
  await db.insert(projectTrendSettings).values({ projectId, studioId: ctx.studio.id, ...values }).onConflictDoUpdate({ target: projectTrendSettings.projectId, set: values });
  await log(ctx, "trends.project_mode", "project", projectId, { mode: parsed.data });
  return { ok: true };
}
