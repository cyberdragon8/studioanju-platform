import "server-only";
import { and, desc, eq, gte, ilike, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailLog, projects, users } from "@/lib/db/schema";
import { isKindId, type MessageKind } from "./kinds";
import { addEvent, emailLogRetentionCutoff, isLogStatus, nextLogStatus, redactForLog, type LogEvent, type LogStatus, type SkipReason } from "./rules";
import { safeError } from "@/lib/log/safe-error";

// The Email Log: one row for every email and text message the platform tried to send, whether it went or not.
// Writing to it never stops or undoes a message, so every function here catches its own errors.

export type EmailLogRow = typeof emailLog.$inferSelect;
export type Related = { type: "thread" | "message" | "signature_request" | "agreement" | "invoice" | "presentation" | "supplier_request" | "calendar_event" | "card_payment" | "support_request" | "lead" | "supplier_update"; id: string };

export type LogStart = {
  studioId: string | null;
  channel: "email" | "sms";
  kind: MessageKind;
  to: string[];
  ccCount?: number;
  subject: string;
  text: string;
  html?: string | null;
  projectId?: string | null;
  related?: Related | null;
  triggeredBy?: string | null;
  skipped?: SkipReason | null;
};

// "Sam Lee <sam@example.com>" is kept whole in the list of recipients, and as the bare address for searching.
const bare = (address: string) => (address.match(/<([^>]+)>/)?.[1] ?? address).trim().toLowerCase();

/** Starts a log entry as queued, or as skipped with the reason. Returns its id, or null if it could not be written. */
export async function startLog(input: LogStart): Promise<string | null> {
  try {
    const kept = redactForLog(input.kind, { subject: input.subject, text: input.text, html: input.html });
    const status: LogStatus = input.skipped ? "skipped" : "queued";
    const [row] = await db
      .insert(emailLog)
      .values({
        studioId: input.studioId,
        channel: input.channel,
        kind: input.kind.id,
        messageClass: input.kind.class,
        toAddress: bare(input.to[0] ?? "").slice(0, 320),
        toAddresses: input.to.slice(0, 50),
        ccCount: input.ccCount ?? 0,
        subject: kept.subject,
        projectId: input.projectId ?? null,
        relatedType: input.related?.type ?? null,
        relatedId: input.related?.id ?? null,
        status,
        skipReason: input.skipped ?? null,
        events: addEvent([], status, new Date(), input.skipped ?? null),
        bodyText: kept.text,
        bodyHtml: kept.html,
        triggeredBy: input.triggeredBy ?? null,
      })
      .returning({ id: emailLog.id });
    return row?.id ?? null;
  } catch (error) {
    console.error("Writing the email log failed", safeError(error));
    return null;
  }
}

/** Moves an entry on after the provider has answered: sent with its id, or failed with the error. */
export async function finishLog(logId: string | null, status: "sent" | "failed", detail: { providerId?: string | null; error?: string | null } = {}) {
  if (!logId) return;
  try {
    const [row] = await db.select({ status: emailLog.status, events: emailLog.events }).from(emailLog).where(eq(emailLog.id, logId)).limit(1);
    if (!row) return;
    const now = new Date();
    await db
      .update(emailLog)
      .set({ status: nextLogStatus(isLogStatus(row.status) ? row.status : "queued", status), providerId: detail.providerId ?? null, error: detail.error ? detail.error.slice(0, 500) : null, events: addEvent(row.events as LogEvent[], status, now, detail.error), updatedAt: now })
      .where(eq(emailLog.id, logId));
  } catch (error) {
    console.error("Updating the email log failed", safeError(error));
  }
}

/**
 * A delivery update from the mail provider, matched on the provider's id. Returns the entry it changed, so the
 * caller can flag a bounced address, or null when the id is not one of ours.
 */
export async function recordLogDelivery(providerId: string, status: LogStatus, detail: string | null): Promise<{ studioId: string | null; to: string[] } | null> {
  try {
    const [row] = await db.select().from(emailLog).where(eq(emailLog.providerId, providerId)).limit(1);
    if (!row) return null;
    const current = isLogStatus(row.status) ? row.status : "sent";
    const next = nextLogStatus(current, status);
    const now = new Date();
    await db
      .update(emailLog)
      .set({ status: next, error: next === status && detail && status !== "delivered" && status !== "sent" ? detail.slice(0, 500) : row.error, events: addEvent(row.events as LogEvent[], status, now, detail), updatedAt: now })
      .where(eq(emailLog.id, row.id));
    return { studioId: row.studioId, to: row.toAddresses };
  } catch (error) {
    console.error("Recording a delivery update in the email log failed", safeError(error));
    return null;
  }
}

/** Deletes entries older than 12 months. Run daily. */
export async function purgeOldEmailLog(now: Date = new Date()) {
  await db.delete(emailLog).where(lt(emailLog.createdAt, emailLogRetentionCutoff(now)));
}

// ---------- Reading, for the Email Log screens ----------

export type LogFilters = { q?: string; kind?: string; status?: string; projectId?: string; from?: string; to?: string; channel?: string };

const isDay = (value: string | undefined): value is string => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");
const isUuid = (value: string | undefined): value is string => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value ?? "");
// Days are read in Brisbane time, where the studio works.
const dayStart = (day: string) => new Date(`${day}T00:00:00+10:00`);

function conditions(studioId: string, f: LogFilters): SQL[] {
  const where: SQL[] = [eq(emailLog.studioId, studioId)];
  const q = (f.q ?? "").trim().slice(0, 100).replace(/[%_\\]/g, (c) => `\\${c}`);
  if (q) where.push(or(ilike(emailLog.toAddress, `%${q}%`), ilike(emailLog.subject, `%${q}%`), sql`${emailLog.toAddresses}::text ilike ${`%${q}%`}`)!);
  if (isKindId(f.kind)) where.push(eq(emailLog.kind, f.kind));
  if (isLogStatus(f.status)) where.push(eq(emailLog.status, f.status));
  if (isUuid(f.projectId)) where.push(eq(emailLog.projectId, f.projectId));
  if (f.channel === "email" || f.channel === "sms") where.push(eq(emailLog.channel, f.channel));
  if (isDay(f.from)) where.push(gte(emailLog.createdAt, dayStart(f.from)));
  if (isDay(f.to)) where.push(lte(emailLog.createdAt, new Date(dayStart(f.to).getTime() + 86_400_000 - 1)));
  return where;
}

const listColumns = {
  id: emailLog.id,
  channel: emailLog.channel,
  kind: emailLog.kind,
  messageClass: emailLog.messageClass,
  toAddress: emailLog.toAddress,
  toAddresses: emailLog.toAddresses,
  ccCount: emailLog.ccCount,
  subject: emailLog.subject,
  projectId: emailLog.projectId,
  projectName: projects.name,
  relatedType: emailLog.relatedType,
  relatedId: emailLog.relatedId,
  providerId: emailLog.providerId,
  status: emailLog.status,
  skipReason: emailLog.skipReason,
  error: emailLog.error,
  triggeredByName: users.name,
  createdAt: emailLog.createdAt,
  updatedAt: emailLog.updatedAt,
};

export async function listEmailLog(studioId: string, filters: LogFilters, page: { limit: number; offset: number }) {
  const where = and(...conditions(studioId, filters));
  const [rows, [count]] = await Promise.all([
    db.select(listColumns).from(emailLog).leftJoin(projects, eq(emailLog.projectId, projects.id)).leftJoin(users, eq(emailLog.triggeredBy, users.id)).where(where).orderBy(desc(emailLog.createdAt)).limit(page.limit).offset(page.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(emailLog).where(where),
  ]);
  return { rows, total: count?.n ?? 0 };
}

export type EmailLogListRow = Awaited<ReturnType<typeof listEmailLog>>["rows"][number];

/** One entry with its timeline and the kept copy of the message. Limited to the studio. */
export async function getEmailLogEntry(studioId: string, id: string, projectId?: string) {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select({ ...listColumns, events: emailLog.events, bodyText: emailLog.bodyText, bodyHtml: emailLog.bodyHtml })
    .from(emailLog)
    .leftJoin(projects, eq(emailLog.projectId, projects.id))
    .leftJoin(users, eq(emailLog.triggeredBy, users.id))
    .where(and(eq(emailLog.studioId, studioId), eq(emailLog.id, id), projectId ? eq(emailLog.projectId, projectId) : undefined))
    .limit(1);
  return row ?? null;
}
