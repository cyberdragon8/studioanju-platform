import "server-only";
import { and, desc, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, memberships, products, productVariants, projects, scrapeConfigs, scrapeRuns, sourcingAlerts, studios, supplierUpdateNotices, supplierUpdateSettings, suppliers, users } from "@/lib/db/schema";
import { appBaseUrl, sendEmail } from "@/lib/email";
import { supplierUpdateFinishedEmail } from "@/lib/email/templates";
import type { InboxItem } from "@/lib/inbox/group";
import { isMissingTable } from "@/lib/learn/db-errors";
import { latestRound, type RoundRun } from "./rounds";
import { buildNoticeSummary, isRoundFinished, NOTICE_TITLE, noticeDetail, ROUND_NOTICE_HREF, slotStillToCome, summaryRecipients, withinNoticeWindow, type NoticePriceAlert, type NoticeSummary, type StudioMember } from "./round-notice";
import { recentRoundRuns } from "./round-runs";

// Sends the one summary when a supplier update round finishes: an in-app notice in each recipient's inbox and an
// email to each. Called when each supplier's import finishes (workflows/scrape-supplier.ts) and every five minutes
// by the cron (app/api/cron/scrape-due), which catches rounds closed by Stop or by runs that never got a turn.
// The notice row is claimed first, with a unique key on the round, so the summary goes once however many callers
// arrive at the same moment. Until the migration that adds the table is run, nothing is sent and nothing breaks.

/** The studio's choice under Settings, Suppliers: user ids, or null when nobody has chosen. */
export async function loadSummaryChoice(studioId: string): Promise<{ chosen: string[] | null; available: boolean }> {
  try {
    const [row] = await db.select({ chosen: supplierUpdateSettings.summaryRecipients }).from(supplierUpdateSettings).where(eq(supplierUpdateSettings.studioId, studioId)).limit(1);
    return { chosen: row?.chosen ?? null, available: true };
  } catch (error) {
    if (isMissingTable(error)) return { chosen: null, available: false };
    throw error;
  }
}

async function studioMembers(studioId: string) {
  return db
    .select({ userId: memberships.userId, role: memberships.role, name: users.name, email: users.email })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.studioId, studioId));
}

/** Who pressed Update All for a round, from the audit entry it wrote. */
async function presserOf(studioId: string, roundKey: string): Promise<string | null> {
  if (!roundKey.startsWith("all:")) return null;
  const [row] = await db
    .select({ userId: auditLog.userId })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, "suppliers.update_all"), sql`${auditLog.meta}->>'round' = ${roundKey}`))
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return row?.userId ?? null;
}

/** How many of the studio's scheduled suppliers are still to start on the round's night. */
async function slotsStillToCome(studioId: string, roundKey: string): Promise<number> {
  if (!roundKey.startsWith("night:")) return 0;
  const configs = await db
    .select({ nextRunAt: scrapeConfigs.nextRunAt, startUrls: scrapeConfigs.startUrls })
    .from(scrapeConfigs)
    .innerJoin(suppliers, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(and(eq(scrapeConfigs.studioId, studioId), ne(scrapeConfigs.schedule, "off"), eq(suppliers.active, true)));
  return configs.filter((c) => c.startUrls.length > 0 && slotStillToCome(roundKey, c.nextRunAt)).length;
}

/** Price alerts the round raised on products chosen on projects, newest first. */
async function roundPriceAlerts(studioId: string, supplierIds: string[], since: Date): Promise<NoticePriceAlert[]> {
  if (!supplierIds.length) return [];
  const rows = await db
    .select({ productName: products.name, supplierName: suppliers.name, projectName: projects.name, oldCents: sourcingAlerts.oldRetailCents, newCents: sourcingAlerts.newRetailCents })
    .from(sourcingAlerts)
    .innerJoin(projects, and(eq(sourcingAlerts.projectId, projects.id), eq(projects.studioId, studioId)))
    .innerJoin(productVariants, eq(sourcingAlerts.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(sourcingAlerts.studioId, studioId), eq(sourcingAlerts.kind, "price"), gte(sourcingAlerts.createdAt, since), inArray(products.supplierId, supplierIds)))
    .orderBy(desc(sourcingAlerts.createdAt))
    .limit(200);
  return rows;
}

export type AnnounceResult = "sent" | "not_finished" | "already_sent" | "too_old" | "unavailable";

type Member = StudioMember & { name: string; email: string };

/** What announcing needs from the outside world, so the tests can stand in for the database and the mail. */
export type AnnounceDeps = {
  runs: (studioId: string) => Promise<RoundRun[]>;
  slotsStillToCome: (studioId: string, roundKey: string) => Promise<number>;
  choice: (studioId: string) => Promise<{ chosen: string[] | null; available: boolean }>;
  alreadySent: (studioId: string, roundKey: string) => Promise<boolean>;
  members: (studioId: string) => Promise<Member[]>;
  presser: (studioId: string, roundKey: string) => Promise<string | null>;
  priceAlerts: (studioId: string, supplierIds: string[], since: Date) => Promise<NoticePriceAlert[]>;
  studioName: (studioId: string) => Promise<string | null>;
  /** Writes the notice. Returns its id, or null when another caller wrote it first. */
  claim: (row: { studioId: string; roundKey: string; recipients: string[]; summary: NoticeSummary; finishedAt: Date }) => Promise<string | null>;
  send: (input: { studioId: string; to: string; noticeId: string; email: { subject: string; text: string; html: string } }) => Promise<unknown>;
  baseUrl: () => string;
};

const dbDeps: AnnounceDeps = {
  runs: recentRoundRuns,
  slotsStillToCome,
  choice: loadSummaryChoice,
  alreadySent: async (studioId, roundKey) => {
    const [row] = await db.select({ id: supplierUpdateNotices.id }).from(supplierUpdateNotices).where(and(eq(supplierUpdateNotices.studioId, studioId), eq(supplierUpdateNotices.roundKey, roundKey))).limit(1);
    return Boolean(row);
  },
  members: async (studioId) => (await studioMembers(studioId)) as Member[],
  presser: presserOf,
  priceAlerts: roundPriceAlerts,
  studioName: async (studioId) => (await db.select({ name: studios.name }).from(studios).where(eq(studios.id, studioId)).limit(1))[0]?.name ?? null,
  claim: async (row) => {
    const claimed = await db
      .insert(supplierUpdateNotices)
      .values({ ...row, summary: row.summary as unknown as Record<string, unknown> })
      .onConflictDoNothing({ target: [supplierUpdateNotices.studioId, supplierUpdateNotices.roundKey] })
      .returning({ id: supplierUpdateNotices.id });
    return claimed[0]?.id ?? null;
  },
  send: ({ studioId, to, noticeId, email }) => sendEmail({ kind: "supplier_update_summary", studioId, to, ...email, related: { type: "supplier_update", id: noticeId } }),
  baseUrl: appBaseUrl,
};

/**
 * Announces the studio's latest round if it has just finished and has not been announced. Returns what happened.
 * The notice is claimed before any email goes, so two callers at once send it once. A failed email is noted in the
 * Email Log and never sends the summary again.
 */
export async function announceFinishedRound(studioId: string, now = new Date(), deps: AnnounceDeps = dbDeps): Promise<AnnounceResult> {
  const round = latestRound(await deps.runs(studioId));
  if (!isRoundFinished(round)) return "not_finished";
  if (!withinNoticeWindow(round.finishedAt, now)) return "too_old";
  if (!isRoundFinished(round, await deps.slotsStillToCome(studioId, round.key))) return "not_finished";

  const choice = await deps.choice(studioId);
  if (!choice.available) return "unavailable";
  if (await deps.alreadySent(studioId, round.key)) return "already_sent";

  const [members, presserId, alerts, studioName] = await Promise.all([
    deps.members(studioId),
    deps.presser(studioId, round.key),
    deps.priceAlerts(
      studioId,
      round.rows.map((r) => r.supplierId),
      round.startedAt,
    ),
    deps.studioName(studioId),
  ]);
  const recipients = summaryRecipients({ members, chosen: choice.chosen, presserId, kind: round.kind });
  const summary = buildNoticeSummary(round, alerts);

  const noticeId = await deps.claim({ studioId, roundKey: round.key, recipients, summary, finishedAt: round.finishedAt });
  if (!noticeId) return "already_sent";

  const base = deps.baseUrl();
  const links = { catalogue: `${base}${ROUND_NOTICE_HREF}`, alerts: `${base}/catalogue/alerts`, settings: `${base}/settings/suppliers` };
  for (const id of recipients) {
    const person = members.find((m) => m.userId === id);
    if (!person) continue;
    const email = supplierUpdateFinishedEmail({ name: person.name, studioName: studioName ?? "your studio", summary, links });
    try {
      await deps.send({ studioId, to: person.email, noticeId, email });
    } catch (error) {
      console.error("Supplier update summary email failed", error instanceof Error ? error.message : error);
    }
  }
  return "sent";
}

/** The same, never throwing, so an import or the cron always finishes. */
export async function announceFinishedRoundSafely(studioId: string): Promise<AnnounceResult | "error"> {
  try {
    return await announceFinishedRound(studioId);
  } catch (error) {
    if (isMissingTable(error)) return "unavailable";
    console.error("Supplier update summary failed", error instanceof Error ? error.message : error);
    return "error";
  }
}

/** For the cron: every studio with a scheduled, Update All or Retry run in the last day and a half. */
export async function announceFinishedRounds(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 36 * 60 * 60 * 1000);
  const rows = await db
    .selectDistinct({ studioId: scrapeRuns.studioId })
    .from(scrapeRuns)
    .where(and(ne(scrapeRuns.trigger, "manual"), gt(scrapeRuns.startedAt, since)));
  let sent = 0;
  for (const { studioId } of rows) if ((await announceFinishedRoundSafely(studioId)) === "sent") sent++;
  return sent;
}

/** The notices for this person's inbox from the last two weeks. Empty until the migration is run. */
export async function supplierUpdateInboxItems(studioId: string, userId: string, limit: number, now = new Date()): Promise<InboxItem[]> {
  try {
    const rows = await db
      .select({ id: supplierUpdateNotices.id, summary: supplierUpdateNotices.summary, finishedAt: supplierUpdateNotices.finishedAt })
      .from(supplierUpdateNotices)
      .where(and(eq(supplierUpdateNotices.studioId, studioId), gte(supplierUpdateNotices.createdAt, new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000)), sql`${supplierUpdateNotices.recipients} @> ${JSON.stringify([userId])}::jsonb`))
      .orderBy(desc(supplierUpdateNotices.createdAt))
      .limit(limit);
    return rows.map((r) => {
      const s = r.summary as unknown as NoticeSummary;
      return { id: `supplier_update:${r.id}`, kind: "supplier_update" as const, title: NOTICE_TITLE, detail: noticeDetail(s), projectName: s.title, at: r.finishedAt.toISOString(), href: ROUND_NOTICE_HREF, problem: s.failed > 0 || undefined };
    });
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}
