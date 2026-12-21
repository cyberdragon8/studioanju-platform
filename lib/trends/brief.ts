import "server-only";
import { embedMany } from "ai";
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { aiMocked, models } from "@/lib/ai/models";
import { draftTrendBrief, type DraftTheme } from "@/lib/ai/trends";
import { embedText } from "@/lib/ai/embed";
import { COLOUR_FAMILIES } from "@/lib/catalogue/profile";
import { db } from "@/lib/db";
import { EMBEDDING_DIMENSIONS, studioTrendSettings, trendBriefs, trendThemes } from "@/lib/db/schema";
import type { BriefSignals, ThemeAttributes, ThemeEvidence, TrendThemeKind } from "@/lib/db/schema/trends";
import { collectFeeds } from "./collect";
import { cleanHex } from "./colour";
import { estimateBriefCostUsd, MAX_BRIEF_ITEMS, MAX_ITEMS_PER_SOURCE, measuredCostUsd } from "./cost";
import { clip } from "./feed";
import { ensureSources, itemsSince } from "./queries";
import { fetchSourceLogos } from "./source-logo";
import { momentumOf, monthLabel, monthOf, themeStrength, type ThemeSnapshot } from "./rules";
import { describeCounts, themeAgreement } from "./signal-counts";
import { studioSignals, type StudioSignals } from "./signals";

// Making a Trend Brief: collect the month's feeds, read the studio's own signals, draft themes with the trends model,
// work out each theme's momentum against earlier briefs, embed each theme in the look vector space, and save it as a
// Draft. Nothing a draft says reaches selection until an admin approves it (and turns the switches on).

const MAKING_TIMEOUT_MINUTES = 30;
const MAX_THEMES = 12;

/**
 * Starts a brief for this month: a row marked as being made. A draft or failed brief from earlier this month is
 * replaced, so Make Again never piles up drafts. Approved briefs are never touched. Null when one is already being
 * made for the studio.
 */
export async function startBrief(studioId: string, userId: string | null, now = new Date()): Promise<string | null> {
  const month = monthOf(now);
  const [busy] = await db
    .select({ id: trendBriefs.id })
    .from(trendBriefs)
    .where(and(eq(trendBriefs.studioId, studioId), eq(trendBriefs.status, "making"), gt(trendBriefs.createdAt, new Date(now.getTime() - MAKING_TIMEOUT_MINUTES * 60_000))))
    .limit(1);
  if (busy) return null;
  await db.delete(trendBriefs).where(and(eq(trendBriefs.studioId, studioId), eq(trendBriefs.month, month), inArray(trendBriefs.status, ["draft", "failed", "making"])));
  const [row] = await db.insert(trendBriefs).values({ studioId, month, status: "making", progress: "Reading the feeds", madeBy: userId, model: models.trends }).returning({ id: trendBriefs.id });
  return row.id;
}

const say = (briefId: string, progress: string) => db.update(trendBriefs).set({ progress, updatedAt: new Date() }).where(eq(trendBriefs.id, briefId));

/** Step one: collect every enabled feed. Never fails the brief; a feed that cannot be read is noted on its source. */
export async function collectForBrief(studioId: string, briefId: string) {
  try {
    await ensureSources(studioId);
    await say(briefId, "Reading the feeds");
    const collected = await collectFeeds(studioId);
    // Any source still without a logo has its site icon looked for, at most once a month a site.
    await fetchSourceLogos(studioId, { budgetMs: 60_000 });
    return collected;
  } catch (error) {
    console.error("Collecting trend feeds failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The last few briefs' themes, newest month first, one brief a month (an approved one when there is one). */
async function history(studioId: string, beforeBriefId: string): Promise<{ month: string; themes: (ThemeSnapshot & { momentum: string })[] }[]> {
  const briefs = await db
    .select({ id: trendBriefs.id, month: trendBriefs.month, status: trendBriefs.status })
    .from(trendBriefs)
    .where(and(eq(trendBriefs.studioId, studioId), ne(trendBriefs.id, beforeBriefId), inArray(trendBriefs.status, ["approved", "draft"])))
    .orderBy(desc(trendBriefs.month), sql`case when ${trendBriefs.status} = 'approved' then 0 else 1 end`, desc(trendBriefs.createdAt))
    .limit(12);
  const perMonth: typeof briefs = [];
  for (const b of briefs) if (!perMonth.some((p) => p.month === b.month)) perMonth.push(b);
  const chosen = perMonth.slice(0, 3);
  if (!chosen.length) return [];
  const themes = await db
    .select({ briefId: trendThemes.briefId, name: trendThemes.name, kind: trendThemes.kind, strength: trendThemes.strength, momentum: trendThemes.momentum, embedding: trendThemes.embedding })
    .from(trendThemes)
    .where(and(eq(trendThemes.studioId, studioId), inArray(trendThemes.briefId, chosen.map((b) => b.id))));
  return chosen.map((b) => ({ month: b.month, themes: themes.filter((t) => t.briefId === b.id) }));
}

const words = (list: unknown, max = 8) => [...new Set((Array.isArray(list) ? list : []).map((w) => String(w).trim().toLowerCase().slice(0, 40)).filter((w) => w.length >= 3))].slice(0, max);

/** The words a theme is embedded from, shaped like a product's look text so the two compare well. */
export const themeEmbeddingText = (t: { name: string; description: string; attributes: ThemeAttributes }) =>
  [t.name, t.description, t.attributes.materials.length ? `Materials: ${t.attributes.materials.join(", ")}` : "", t.attributes.colourFamilies.length ? `Colours: ${t.attributes.colourFamilies.join(", ")}` : "", t.attributes.styles.length ? `Style: ${t.attributes.styles.join(", ")}` : "", t.attributes.words.join(", ")]
    .filter(Boolean)
    .join(". ");

const signalText = (s: StudioSignals) =>
  [
    `New catalogue arrivals, last 60 days (${s.catalogue.total} products). Styles: ${describeCounts(s.catalogue.styles) || "none"}. Materials: ${describeCounts(s.catalogue.materials) || "none"}. Colours: ${describeCounts(s.catalogue.colours) || "none"}.`,
    `Chosen by the studio's designers, last 60 days (${s.chosen.total}). Styles: ${describeCounts(s.chosen.styles) || "none"}. Materials: ${describeCounts(s.chosen.materials) || "none"}. Colours: ${describeCounts(s.chosen.colours) || "none"}.`,
    `Saved as inspiration, last 60 days (${s.inspiration.total}). Styles: ${describeCounts(s.inspiration.styles) || "none"}. Materials: ${describeCounts(s.inspiration.materials) || "none"}. Colours: ${describeCounts(s.inspiration.colours) || "none"}.`,
    `Pins synced from linked Pinterest boards, last 60 days (${s.pinterest.total}). Styles: ${describeCounts(s.pinterest.styles) || "none"}. Materials: ${describeCounts(s.pinterest.materials) || "none"}. Colours: ${describeCounts(s.pinterest.colours) || "none"}.`,
  ].join("\n");

/** Step two: read what was collected and the studio's signals, draft the themes and save the brief as a Draft. */
export async function draftBrief(studioId: string, briefId: string, now = new Date()) {
  try {
    const [brief] = await db.select().from(trendBriefs).where(and(eq(trendBriefs.studioId, studioId), eq(trendBriefs.id, briefId))).limit(1);
    if (!brief || brief.status !== "making") return;
    await say(briefId, "Reading your own signals");

    const [collected, signals, previous] = await Promise.all([itemsSince(studioId, new Date(now.getTime() - 400 * 86_400_000), 2000), studioSignals(studioId, now), history(studioId, briefId)]);
    const feedCutoff = now.getTime() - 45 * 86_400_000;
    // Feed items from the last 45 days, newest first, a few per source, so one busy site does not drown the rest.
    const perSource = new Map<string, number>();
    const seenUrls = new Set<string>();
    const feed = collected
      .filter((i) => i.kind === "feed" && (i.publishedAt ?? i.collectedAt).getTime() >= feedCutoff)
      .sort((a, b) => (b.publishedAt ?? b.collectedAt).getTime() - (a.publishedAt ?? a.collectedAt).getTime())
      .filter((i) => {
        const key = i.sourceId ?? "none";
        if ((i.url && seenUrls.has(i.url)) || (perSource.get(key) ?? 0) >= MAX_ITEMS_PER_SOURCE) return false;
        if (i.url) seenUrls.add(i.url);
        perSource.set(key, (perSource.get(key) ?? 0) + 1);
        return true;
      })
      .slice(0, MAX_BRIEF_ITEMS);
    const notes = collected.filter((i) => i.kind === "note" && i.collectedAt.getTime() >= now.getTime() - 60 * 86_400_000).slice(0, 12);
    const forecasts = collected.filter((i) => i.kind === "forecast").slice(0, 6);
    const lastThemes = previous[0]?.themes ?? [];

    const estimate = estimateBriefCostUsd({ items: feed.length, notes: notes.length, forecasts: forecasts.length, previousThemes: lastThemes.length });
    await db.update(trendBriefs).set({ estimatedCostUsd: estimate, progress: "Drafting the themes", updatedAt: new Date() }).where(eq(trendBriefs.id, briefId));
    if (!feed.length && !notes.length && !forecasts.length && !signals.catalogue.total && !signals.chosen.total && !signals.inspiration.total && !signals.pinterest.total) {
      throw new Error("Nothing was collected yet. Switch on some sources with feeds, or add a note or forecast, then make the brief again.");
    }

    const draft = await draftTrendBrief({
      monthLabel: monthLabel(brief.month),
      items: feed.map((i, n) => ({ n: n + 1, source: i.sourceName ?? "Unknown", region: i.region ?? "", title: i.title, summary: i.summary ? clip(i.summary, 240) : null, date: i.publishedAt ? i.publishedAt.toISOString().slice(0, 10) : null })),
      notes: notes.map((i) => ({ source: i.sourceName ?? "Studio", text: i.summary ?? i.title })),
      forecasts: forecasts.map((i) => ({ source: i.sourceName ?? "Forecast", title: i.title, text: i.summary ?? "" })),
      signals: signalText(signals),
      previous: lastThemes.map((t) => ({ name: t.name, kind: t.kind, momentum: t.momentum })),
    });

    await say(briefId, "Working out momentum");
    const firstPartyTotal = signals.catalogue.total + signals.chosen.total + signals.inspiration.total + signals.pinterest.total;
    const seenNames = new Set<string>();
    const themes = draft.themes
      .filter((t) => t.name.trim() && !seenNames.has(t.name.trim().toLowerCase()) && seenNames.add(t.name.trim().toLowerCase()))
      .slice(0, MAX_THEMES)
      .map((t: DraftTheme, position) => {
        const attributes: ThemeAttributes = {
          materials: words(t.materials),
          colourFamilies: words(t.colourFamilies).filter((f) => (COLOUR_FAMILIES as readonly string[]).includes(f)),
          styles: words(t.styles),
          words: words(t.words),
        };
        const cited = [...new Set(t.items.map((n) => Math.round(n)))].map((n) => feed[n - 1]).filter(Boolean).slice(0, 6);
        const agree = themeAgreement(signals, attributes);
        const evidence: ThemeEvidence = { items: cited.map((i) => ({ title: i.title, url: i.url, source: i.sourceName ?? "Unknown", sourceId: i.sourceId, date: i.publishedAt ? i.publishedAt.toISOString().slice(0, 10) : null })), catalogue: agree.catalogue, studio: agree.studio, pinterest: agree.pinterest };
        const confidence = Math.max(0, Math.min(1, Number.isFinite(t.confidence) ? t.confidence : 0.5));
        const strength = themeStrength({ feedItems: cited.length, totalFeedItems: feed.length, firstParty: agree.catalogue + agree.studio + agree.pinterest, firstPartyTotal, confidence });
        const kind: TrendThemeKind = t.kind;
        return { kind, name: clip(t.name.trim(), 60), description: clip(t.description.trim(), 400), colourHex: cleanHex(t.colourHex), confidence: Math.round(confidence * 100) / 100, strength, evidence, attributes, position };
      });
    if (!themes.length) throw new Error("No themes could be drafted from this month's material.");

    await say(briefId, "Preparing the themes for matching");
    let embeddings: (number[] | null)[] = themes.map(() => null);
    let embeddingTokens = 0;
    try {
      if (aiMocked()) embeddings = await Promise.all(themes.map((t) => embedText(themeEmbeddingText(t))));
      else {
        const embedded = await embedMany({ model: models.embedding, values: themes.map(themeEmbeddingText) });
        embeddings = embedded.embeddings.map((e) => (e.length === EMBEDDING_DIMENSIONS ? e : null));
        embeddingTokens = embedded.usage?.tokens ?? 0;
      }
    } catch (error) {
      // Themes still match on their words without a vector.
      console.error("Embedding trend themes failed", error instanceof Error ? error.message : error);
    }

    const historySnapshots = previous.map((p) => p.themes);
    const rows = themes.map((t, i) => ({ ...t, studioId, briefId, embedding: embeddings[i], momentum: momentumOf({ name: t.name, kind: t.kind, strength: t.strength, embedding: embeddings[i] }, historySnapshots) }));
    const briefSignals: BriefSignals = { feedItems: feed.length, notes: notes.length, forecasts: forecasts.length, sources: new Set(feed.map((i) => i.sourceId)).size, ...signals };
    await db.batch([
      db.delete(trendThemes).where(eq(trendThemes.briefId, briefId)),
      db.insert(trendThemes).values(rows),
      db
        .update(trendBriefs)
        .set({ status: "draft", summary: clip(draft.summary.trim(), 800), signals: briefSignals, progress: null, error: null, costUsd: measuredCostUsd({ ...draft.usage, embeddingTokens }), updatedAt: new Date() })
        .where(eq(trendBriefs.id, briefId)),
    ]);
  } catch (error) {
    console.error("Making a trend brief failed", briefId, error instanceof Error ? error.message : error);
    const message = error instanceof Error && error.message.startsWith("Nothing was collected") ? error.message : "The brief could not be made just now. Try again in a moment.";
    await db.update(trendBriefs).set({ status: "failed", progress: null, error: message, updatedAt: new Date() }).where(eq(trendBriefs.id, briefId));
  }
}

/** The studios whose admins switched on Collect Monthly Trend Briefs. */
export async function studiosCollecting(): Promise<string[]> {
  const rows = await db.select({ studioId: studioTrendSettings.studioId }).from(studioTrendSettings).where(eq(studioTrendSettings.collect, true));
  return rows.map((r) => r.studioId);
}
