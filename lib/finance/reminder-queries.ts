import "server-only";
import { and, desc, eq, gte, inArray, max, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { cardPayments, clients, invoiceReminders, invoices, payments, projects, reminderHolds, studioReminderSettings, studios } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { paymentReminderHtml } from "@/lib/email/templates";
import { skipLabels, type SkipReason } from "@/lib/email/rules";
import { overdueFrom, type InboxItem } from "@/lib/inbox/group";
import { cardPaymentsEnabled } from "@/lib/payments/stripe";
import { formatMoney } from "@/lib/pricing/money";
import { brisbaneToday } from "./cashflow";
import { brisbaneDate, daysBetween } from "./periods";
import { notPractice } from "@/lib/learn/practice";
import {
  composeReminder,
  decideReminder,
  defaultReminderSettings,
  manualReminderKey,
  mergeValues,
  nextReminder,
  reminderBlock,
  reminderKey,
  reminderStepsFrom,
  stepLabel,
  type NextReminder,
  type ReminderDecision,
  type ReminderEmail,
  type ReminderHold,
  type ReminderRecord,
  type ReminderSettings,
  type ReminderStep,
} from "./reminders";
import { safeError } from "@/lib/log/safe-error";

// Every query takes the studio id and filters on it. Reminders go to clients and never mention trade cost or margin.

export async function getReminderSettings(studioId: string): Promise<ReminderSettings> {
  try {
    const [row] = await db.select().from(studioReminderSettings).where(eq(studioReminderSettings.studioId, studioId)).limit(1);
    if (!row) return defaultReminderSettings;
    return { enabled: row.enabled, steps: reminderStepsFrom(row.steps), copyTo: Array.isArray(row.copyTo) ? row.copyTo.filter((e) => typeof e === "string") : [], bankDetails: row.bankDetails ?? "", saved: true };
  } catch (error) {
    // Reminders stay off if the settings cannot be read.
    console.error("Reading reminder settings failed", safeError(error));
    return defaultReminderSettings;
  }
}

export type ReminderLog = ReminderRecord & { id: string; sequence: number | null; manual: boolean; subject: string | null; error: string | null; createdAt: Date };

export type ReminderCandidate = {
  invoice: { id: string; projectId: string; clientId: string; kind: string; title: string; number: string | null; status: string; xeroStatus: string | null; dueDate: string; totalCents: number; amountPaidCents: number; onlineUrl: string | null };
  projectName: string;
  clientName: string;
  clientEmail: string | null;
  records: ReminderLog[];
  hold: ReminderHold | null;
  holdReason: string | null;
  lastPaymentOn: string | null;
};

/** Every client invoice that is out with a client and not fully paid, with what has been sent and any pause. */
export async function loadReminderCandidates(studioId: string, filter: { projectId?: string; invoiceId?: string } = {}): Promise<ReminderCandidate[]> {
  const rows = await db
    .select({
      invoice: { id: invoices.id, projectId: invoices.projectId, clientId: invoices.clientId, kind: invoices.kind, title: invoices.title, number: invoices.xeroNumber, status: invoices.status, xeroStatus: invoices.xeroStatus, dueDate: invoices.dueDate, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents, onlineUrl: invoices.onlineUrl },
      projectName: projects.name,
      clientName: clients.name,
      clientEmail: clients.email,
    })
    .from(invoices)
    .innerJoin(projects, and(eq(invoices.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
    .innerJoin(clients, and(eq(invoices.clientId, clients.id), eq(clients.studioId, studioId)))
    .where(and(eq(invoices.studioId, studioId), inArray(invoices.status, ["in_xero", "part_paid"]), filter.projectId ? eq(invoices.projectId, filter.projectId) : undefined, filter.invoiceId ? eq(invoices.id, filter.invoiceId) : undefined))
    .orderBy(invoices.dueDate);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.invoice.id);
  const clientIds = [...new Set(rows.map((r) => r.invoice.clientId))];
  const [logs, holds, paid, cards] = await Promise.all([
    db.select().from(invoiceReminders).where(and(eq(invoiceReminders.studioId, studioId), inArray(invoiceReminders.invoiceId, ids))).orderBy(invoiceReminders.createdAt),
    db.select().from(reminderHolds).where(and(eq(reminderHolds.studioId, studioId), or(inArray(reminderHolds.invoiceId, ids), inArray(reminderHolds.clientId, clientIds)))),
    db.select({ invoiceId: payments.invoiceId, last: max(payments.paidOn) }).from(payments).where(and(eq(payments.studioId, studioId), inArray(payments.invoiceId, ids))).groupBy(payments.invoiceId),
    db.select({ invoiceId: cardPayments.invoiceId, last: max(cardPayments.paidAt) }).from(cardPayments).where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.status, "paid"), inArray(cardPayments.invoiceId, ids))).groupBy(cardPayments.invoiceId),
  ]);
  return rows.map((row) => {
    const own = holds.find((h) => h.invoiceId === row.invoice.id);
    const client = holds.find((h) => h.clientId === row.invoice.clientId);
    const hold: ReminderHold | null = own ? (own.kind === "disputed" ? "disputed" : "paused_invoice") : client ? "paused_client" : null;
    const card = cards.find((c) => c.invoiceId === row.invoice.id)?.last;
    const lastPaid = [paid.find((p) => p.invoiceId === row.invoice.id)?.last ?? null, card ? brisbaneDate(card) : null].filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;
    return {
      ...row,
      records: logs.filter((l) => l.invoiceId === row.invoice.id).map((l) => ({ id: l.id, stepKey: l.stepKey, status: l.status, sentOn: l.sentOn, sequence: l.sequence, manual: l.manual, subject: l.subject, error: l.error, createdAt: l.createdAt })),
      hold,
      holdReason: (own ?? client)?.reason ?? null,
      lastPaymentOn: lastPaid,
    };
  });
}

const forRules = (c: ReminderCandidate) => ({ invoice: { id: c.invoice.id, status: c.invoice.status, xeroStatus: c.invoice.xeroStatus, dueDate: c.invoice.dueDate, totalCents: c.invoice.totalCents, amountPaidCents: c.invoice.amountPaidCents, clientEmail: c.clientEmail }, records: c.records, hold: c.hold, lastPaymentOn: c.lastPaymentOn });

export type QueueRow = ReminderCandidate & { today: ReminderDecision; next: NextReminder | null; block: string | null; owingCents: number; daysOverdue: number };

/** What will be sent next for each open invoice, soonest first. */
export function reminderQueue(candidates: ReminderCandidate[], steps: ReminderStep[], today: string): QueueRow[] {
  return candidates
    .map((c) => {
      const rules = forRules(c);
      return {
        ...c,
        today: decideReminder({ ...rules, steps, day: today }),
        next: nextReminder({ ...rules, steps, today }),
        block: reminderBlock(rules.invoice, c.hold),
        owingCents: c.invoice.totalCents - c.invoice.amountPaidCents,
        daysOverdue: Math.max(0, daysBetween(c.invoice.dueDate, today)),
      };
    })
    .sort((a, b) => (a.next?.date ?? "9999").localeCompare(b.next?.date ?? "9999") || a.invoice.dueDate.localeCompare(b.invoice.dueDate));
}

const rootOrigin = () => `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;

/** The reminder as it would be sent, for the preview and the email itself. */
export function reminderEmailFor(candidate: ReminderCandidate, step: ReminderStep, settings: ReminderSettings, studioName: string, today: string, origin = rootOrigin()): ReminderEmail {
  // Clients pay by card from their portal, where the invoice is waiting for them.
  const payLink = cardPaymentsEnabled() ? `${origin}/portal` : null;
  const values = mergeValues({ clientName: candidate.clientName, invoiceNumber: candidate.invoice.number, invoiceTitle: candidate.invoice.title, owingCents: candidate.invoice.totalCents - candidate.invoice.amountPaidCents, dueDate: candidate.invoice.dueDate, today, payLink: payLink ?? candidate.invoice.onlineUrl, studioName });
  return composeReminder({ step, values, invoice: { title: candidate.invoice.title, number: candidate.invoice.number, totalCents: candidate.invoice.totalCents, amountPaidCents: candidate.invoice.amountPaidCents, dueDate: candidate.invoice.dueDate }, projectName: candidate.projectName, payLink, onlineUrl: candidate.invoice.onlineUrl, bankDetails: settings.bankDetails });
}

/**
 * The one place a reminder reaches sendEmail. A payment reminder is an optional message, so it goes to exactly one
 * person, the client, with their own unsubscribe link, and sendEmail holds it back when they have unsubscribed or
 * their address has bounced. The footer that names the studio and says why they are receiving it is added there.
 *
 * The studio's copy addresses cannot ride along as Cc on an optional message. Each gets its own separate send
 * after the client's has gone, marked as a copy, with its own unsubscribe link. A copy is never sent when the
 * client's reminder was held back, and a copy that fails never changes what is recorded for the client.
 */
export async function deliverReminder(input: { studioId: string; invoiceId: string; projectId: string; final: boolean; to: string; copyTo: string[]; studioName: string; email: ReminderEmail }): Promise<{ ok: boolean; skipped?: SkipReason }> {
  const html = paymentReminderHtml(input.email);
  const client = input.to.trim().toLowerCase();
  const copies = [...new Set(input.copyTo.map((address) => address.trim().toLowerCase()).filter((address) => address && address !== client))];
  const result = await sendEmail({
    kind: input.final ? "payment_reminder_final" : "payment_reminder",
    studioId: input.studioId,
    related: { type: "invoice", id: input.invoiceId },
    project: { studioId: input.studioId, projectId: input.projectId },
    to: input.to,
    subject: input.email.subject,
    text: input.email.text,
    html,
    fromName: input.studioName,
    replyTo: input.copyTo[0],
  });
  if (!result.ok) return { ok: false, skipped: result.skipped };
  for (const copy of copies) {
    await sendEmail({
      kind: input.final ? "payment_reminder_final" : "payment_reminder",
      studioId: input.studioId,
      related: { type: "invoice", id: input.invoiceId },
      // The client's own send is the one kept on the project's mail timeline.
      project: { studioId: input.studioId, projectId: input.projectId, timeline: false },
      to: copy,
      subject: `Copy: ${input.email.subject}`,
      text: `A copy of the reminder sent to ${input.to}.\n\n${input.email.text}`,
      html,
      fromName: input.studioName,
      reason: `You are receiving this because ${input.studioName} sends a copy of each payment reminder to this address.`,
    }).catch((error) => console.error("Sending a copy of a payment reminder failed", safeError(error)));
  }
  return { ok: true };
}

/** skipped is set when the email was held back by the person's own choice or a flagged address, not by a fault. */
export type SendOutcome = { ok: true; sequence: number } | { ok: false; reason: string; skipped?: SkipReason };

/**
 * Sends one reminder. The row is written first under a key that can only exist once, so the same reminder never
 * goes twice, however often the daily job runs. It is then recorded on the invoice and on the project's activity.
 */
export async function sendReminder(input: { studioId: string; studioName: string; candidate: ReminderCandidate; step: ReminderStep; sequence: number; settings: ReminderSettings; today: string; key: string; manual?: boolean; userId?: string | null; origin?: string }): Promise<SendOutcome> {
  const { studioId, candidate, step, today } = input;
  if (!candidate.clientEmail) return { ok: false, reason: "The client has no email address." };
  const email = reminderEmailFor(candidate, step, input.settings, input.studioName, today, input.origin);
  const values = { studioId, invoiceId: candidate.invoice.id, projectId: candidate.invoice.projectId, stepKey: step.key, sequence: input.sequence, status: "sending", sentOn: today, idempotencyKey: input.key, toEmail: candidate.clientEmail, subject: email.subject.slice(0, 300), manual: Boolean(input.manual), createdBy: input.userId ?? null };
  let [claim] = await db.insert(invoiceReminders).values(values).onConflictDoNothing().returning({ id: invoiceReminders.id });
  if (!claim) {
    // One that failed earlier may be tried again. Anything else under this key has been dealt with.
    [claim] = await db
      .update(invoiceReminders)
      .set({ status: "sending", sentOn: today, sequence: input.sequence, error: null, manual: Boolean(input.manual), createdBy: input.userId ?? null })
      .where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.idempotencyKey, input.key), eq(invoiceReminders.status, "failed")))
      .returning({ id: invoiceReminders.id });
  }
  if (!claim) return { ok: false, reason: "That reminder has already been sent or skipped." };

  let delivered: { ok: boolean; skipped?: SkipReason };
  try {
    delivered = await deliverReminder({ studioId, invoiceId: candidate.invoice.id, projectId: candidate.invoice.projectId, final: step.key === "final", to: candidate.clientEmail, copyTo: input.settings.copyTo, studioName: input.studioName, email });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The email could not be sent.";
    await db.update(invoiceReminders).set({ status: "failed", error: message.slice(0, 300) }).where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.id, claim.id)));
    return { ok: false, reason: "The email could not be sent. It will be tried again." };
  }
  if (!delivered.ok) {
    const why = delivered.skipped ?? "unsubscribed";
    if (why === "preferences_unavailable") {
      // The person's choices could not be read just now. That is a fault, not their choice, so it is tried again.
      await db.update(invoiceReminders).set({ status: "failed", error: skipLabels[why] }).where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.id, claim.id)));
      return { ok: false, reason: "The client's email choices could not be checked. It will be tried again." };
    }
    // The email was held back because the person has unsubscribed, or their address bounced or marked mail as spam.
    // The step counts as dealt with, so it is never tried again, and the invoice's timeline says why nothing went.
    await db.update(invoiceReminders).set({ status: "skipped", error: skipLabels[why] }).where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.id, claim.id)));
    return { ok: false, reason: `${skipLabels[why]}. The client's email choices are on their client page.`, skipped: why };
  }
  await db.update(invoiceReminders).set({ status: "sent" }).where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.id, claim.id)));
  await audit({ studioId, userId: input.userId ?? null, action: "invoice.reminder_sent", targetType: "invoice", targetId: candidate.invoice.id, meta: { projectId: candidate.invoice.projectId, sequence: input.sequence, step: step.key, manual: Boolean(input.manual) } }).catch((error) => console.error("Recording a reminder failed", safeError(error)));
  return { ok: true, sequence: input.sequence };
}

export type RunResult = { enabled: boolean; due: { invoiceId: string; invoice: string; client: string; project: string; step: string; email: ReminderEmail; to: string | null }[]; sent: number; failed: number; skipped: number; waiting: number };

/**
 * The daily run for one studio. With preview on, nothing is sent: the result lists exactly what would go today.
 * Reminders that are switched off send nothing, and preview still shows what would go if they were on.
 */
export async function runReminders(studio: { id: string; name: string }, options: { preview?: boolean; today?: string; origin?: string } = {}): Promise<RunResult> {
  const today = options.today ?? brisbaneToday();
  const settings = await getReminderSettings(studio.id);
  const result: RunResult = { enabled: settings.enabled, due: [], sent: 0, failed: 0, skipped: 0, waiting: 0 };
  if (!settings.enabled && !options.preview) return result;
  const queue = reminderQueue(await loadReminderCandidates(studio.id), settings.steps, today);
  for (const row of queue) {
    if (row.today.action === "wait") result.waiting++;
    if (row.today.action !== "send") continue;
    const step = row.today.step;
    result.due.push({ invoiceId: row.invoice.id, invoice: row.invoice.number ?? row.invoice.title, client: row.clientName, project: row.projectName, step: step.label, email: reminderEmailFor(row, step, settings, studio.name, today, options.origin), to: row.clientEmail });
    if (options.preview) continue;
    const outcome = await sendReminder({ studioId: studio.id, studioName: studio.name, candidate: row, step, sequence: row.today.sequence, settings, today, key: reminderKey(row.invoice.id, step.key), origin: options.origin });
    if (outcome.ok) result.sent++;
    else if (outcome.skipped) result.skipped++;
    else result.failed++;
  }
  return result;
}

/** Every studio that has reminders switched on. For the daily job. */
export async function studiosWithReminders(): Promise<{ id: string; name: string }[]> {
  return db.select({ id: studios.id, name: studios.name }).from(studioReminderSettings).innerJoin(studios, eq(studioReminderSettings.studioId, studios.id)).where(eq(studioReminderSettings.enabled, true));
}

/** Send Now for one invoice: the step it is up to, or one more nudge once the schedule has run. Quiet rules are the person's call. */
export async function sendNow(studio: { id: string; name: string }, invoiceId: string, userId: string, origin: string): Promise<SendOutcome> {
  const today = brisbaneToday();
  const [candidate] = await loadReminderCandidates(studio.id, { invoiceId });
  if (!candidate) return { ok: false, reason: "That invoice is paid, or is not out with the client." };
  const settings = await getReminderSettings(studio.id);
  const rules = forRules(candidate);
  const blocked = reminderBlock(rules.invoice, null);
  if (blocked) return { ok: false, reason: `No reminder can be sent: ${blocked.toLowerCase()}.` };
  const sentSoFar = candidate.records.filter((r) => r.status === "sent").length;
  const next = nextReminder({ ...rules, hold: null, steps: settings.steps, today });
  // The step that would go next, or the last one on the schedule once every step has run.
  const step = next?.step ?? settings.steps.filter((s) => s.enabled).at(-1) ?? settings.steps.at(-1)!;
  const key = next ? reminderKey(invoiceId, step.key) : manualReminderKey(invoiceId, today);
  return sendReminder({ studioId: studio.id, studioName: studio.name, candidate, step, sequence: sentSoFar + 1, settings, today, key, manual: true, userId, origin });
}

/** Skip Once: the next step is marked as dealt with, so the schedule moves on to the one after. */
export async function skipNext(studioId: string, invoiceId: string, userId: string): Promise<{ ok: true; step: string } | { ok: false; reason: string }> {
  const today = brisbaneToday();
  const [candidate] = await loadReminderCandidates(studioId, { invoiceId });
  if (!candidate) return { ok: false, reason: "That invoice is paid, or is not out with the client." };
  const settings = await getReminderSettings(studioId);
  const next = nextReminder({ ...forRules(candidate), steps: settings.steps, today });
  if (!next) return { ok: false, reason: "No reminder is waiting to be sent for this invoice." };
  const added = await db
    .insert(invoiceReminders)
    .values({ studioId, invoiceId, projectId: candidate.invoice.projectId, stepKey: next.step.key, status: "skipped", sentOn: today, idempotencyKey: reminderKey(invoiceId, next.step.key), createdBy: userId })
    .onConflictDoNothing()
    .returning({ id: invoiceReminders.id });
  if (!added.length) return { ok: false, reason: "That reminder has already been sent or skipped." };
  return { ok: true, step: next.step.label };
}

/** Final notices that have gone and are still unpaid, for the studio's inbox. Client prices only. */
export async function reminderInboxItems(studioId: string, limit: number, now: Date): Promise<InboxItem[]> {
  try {
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const rows = await db
      .select({ id: invoiceReminders.id, sentOn: invoiceReminders.sentOn, at: invoiceReminders.createdAt, title: invoices.title, number: invoices.xeroNumber, totalCents: invoices.totalCents, paidCents: invoices.amountPaidCents, projectId: projects.id, projectName: projects.name, clientName: clients.name })
      .from(invoiceReminders)
      .innerJoin(invoices, and(eq(invoiceReminders.invoiceId, invoices.id), eq(invoices.studioId, studioId)))
      .innerJoin(projects, and(eq(invoices.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .innerJoin(clients, and(eq(invoices.clientId, clients.id), eq(clients.studioId, studioId)))
      .where(and(eq(invoiceReminders.studioId, studioId), eq(invoiceReminders.stepKey, "final"), eq(invoiceReminders.status, "sent"), gte(invoiceReminders.createdAt, since), inArray(invoices.status, ["in_xero", "part_paid"])))
      .orderBy(desc(invoiceReminders.createdAt))
      .limit(limit);
    return rows.map((r): InboxItem => ({
      id: `final_notice:${r.id}`,
      kind: "invoice",
      title: `Final Notice Sent${r.number ? `: ${r.number}` : ""}`,
      detail: `${r.clientName} still owes ${formatMoney(r.totalCents - r.paidCents)} on ${r.title}. Decide what happens next.`,
      projectName: r.projectName,
      at: r.at?.toISOString() ?? overdueFrom(r.sentOn),
      href: `/projects/${r.projectId}/money#reminders`,
      problem: true,
    }));
  } catch (error) {
    // The rest of the inbox still loads.
    console.error("Reminder inbox items failed", safeError(error));
    return [];
  }
}

export { stepLabel };
