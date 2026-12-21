"use server";

import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { invoiceLines, invoices, memberships, projectFeeSettings, revisionRounds, studioTimeSettings, timeEntries } from "@/lib/db/schema";
import { getFinanceSettings } from "@/lib/finance/queries";
import { parseMoney } from "@/lib/pricing/money";
import { getProject } from "@/lib/projects/queries";
import { draftExtraHoursInvoice, elapsedMinutes, parseDuration } from "@/lib/time/burn";
import { getFeeSettings, runningTimer, unbilledEntries } from "@/lib/time/queries";
import { feeSettingsSchema, parseHoursAllowed, revisionRoundSchema, startTimerSchema, studioTimeSettingsSchema, timeEntrySchema } from "@/lib/validation/time";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or time entry no longer exists.");
const uuid = z.uuid();
const actor = (ctx: StudioContext) => ({ platformRole: ctx.user.platformRole, role: ctx.role });
// Studio admins can change anyone's time. Everyone else can change only their own.
const isAdmin = (ctx: StudioContext) => can(actor(ctx), "studio.manage_team");

// Time is for the studio only. Clients do not hold this permission, so they never get past here.
async function projectScope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

// ----- What the fee covers -----

export async function saveFeeSettings(projectId: string, input: unknown) {
  const parsed = feeSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const v = parsed.data;
  const values = {
    designFeeCents: v.designFee === "" ? null : parseMoney(v.designFee),
    hoursAllowedMinutes: v.hoursAllowed === "" ? null : parseHoursAllowed(v.hoursAllowed),
    hourlyRateCents: parseMoney(v.hourlyRate) ?? 0,
    revisionRoundsIncluded: Number(v.revisionRounds),
    updatedBy: s.ctx.user.id,
    updatedAt: new Date(),
  };
  await db
    .insert(projectFeeSettings)
    .values({ studioId: s.ctx.studio.id, projectId, ...values })
    .onConflictDoUpdate({ target: projectFeeSettings.projectId, set: values, setWhere: eq(projectFeeSettings.studioId, s.ctx.studio.id) });
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "time.fee_settings_saved", targetType: "project", targetId: projectId });
  return { ok: true as const };
}

export async function saveStudioTimeSettings(input: unknown) {
  const ctx = await requirePermission("studio.manage_accounting");
  const parsed = studioTimeSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const values = { hourlyRateCents: parseMoney(parsed.data.hourlyRate) ?? 0, revisionRoundsIncluded: Number(parsed.data.revisionRounds), updatedBy: ctx.user.id, updatedAt: new Date() };
  await db
    .insert(studioTimeSettings)
    .values({ studioId: ctx.studio.id, ...values })
    .onConflictDoUpdate({ target: studioTimeSettings.studioId, set: values });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "time.studio_settings_saved", targetType: "studio" });
  return { ok: true as const };
}

// ----- Logging time -----

// Each entry is its own record of who did what and when, so adding and changing time is not written to the
// project's activity as well. Deleting time is, because the entry itself is gone.

async function ownEntry(ctx: StudioContext, entryId: string) {
  if (!uuid.safeParse(entryId).success) return null;
  const [entry] = await db.select().from(timeEntries).where(and(eq(timeEntries.studioId, ctx.studio.id), eq(timeEntries.id, entryId))).limit(1);
  if (!entry) return null;
  return entry.userId === ctx.user.id || isAdmin(ctx) ? entry : null;
}

// Adds an entry, or changes one. People change their own entries, and studio admins change anyone's.
export async function saveTimeEntry(entryId: string | null, input: unknown) {
  const parsed = timeEntrySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  const s = await projectScope(v.projectId);
  if (!s) return { ok: false as const, fieldErrors: { projectId: ["Choose a project"] } };
  const { ctx } = s;
  // A day's grace covers someone logging late at night from another time zone.
  if (v.entryDate > addDays(todayInBrisbane(), 1)) return { ok: false as const, fieldErrors: { entryDate: ["The date cannot be in the future"] } };

  let userId = ctx.user.id;
  if (v.userId && v.userId !== ctx.user.id) {
    if (!isAdmin(ctx)) return { ok: false as const, fieldErrors: { userId: ["Only a studio admin can log time for someone else"] } };
    const [member] = await db.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.studioId, ctx.studio.id), eq(memberships.userId, v.userId))).limit(1);
    if (!member || member.role === "client") return { ok: false as const, fieldErrors: { userId: ["Choose someone in the studio"] } };
    userId = v.userId;
  }
  const values = { projectId: v.projectId, entryDate: v.entryDate, minutes: parseDuration(v.duration) ?? 0, category: v.category, note: v.note || null, billable: v.billable, updatedAt: new Date() };

  if (entryId) {
    const entry = await ownEntry(ctx, entryId);
    if (!entry) return missing;
    if (entry.timerStartedAt) return fail("Stop the timer before changing this entry.");
    if (entry.invoiceId) return fail("This time is on an invoice, so it cannot be changed. Delete the draft invoice first.");
    // Only an admin moves an entry to another person.
    await db
      .update(timeEntries)
      .set({ ...values, userId: v.userId && isAdmin(ctx) ? userId : entry.userId })
      .where(and(eq(timeEntries.studioId, ctx.studio.id), eq(timeEntries.id, entryId), isNull(timeEntries.invoiceId)));
    return { ok: true as const, id: entryId };
  }
  const [created] = await db.insert(timeEntries).values({ studioId: ctx.studio.id, userId, ...values }).returning({ id: timeEntries.id });
  return { ok: true as const, id: created.id };
}

export async function deleteTimeEntry(entryId: string) {
  const ctx = await requirePermission("projects.manage");
  const entry = await ownEntry(ctx, entryId);
  if (!entry) return missing;
  if (entry.invoiceId) return fail("This time is on an invoice, so it cannot be deleted. Delete the draft invoice first.");
  await db.delete(timeEntries).where(and(eq(timeEntries.studioId, ctx.studio.id), eq(timeEntries.id, entryId), isNull(timeEntries.invoiceId)));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "time.entry_deleted", targetType: "project", targetId: entry.projectId, meta: { minutes: entry.minutes } });
  return { ok: true as const };
}

// ----- Timer -----

// Starts a timer for the signed-in person. It is saved as a running entry, so it keeps going when they change
// page, close the browser or pick up another device.
export async function startTimer(input: unknown) {
  const parsed = startTimerSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(parsed.data.projectId);
  if (!s) return { ok: false as const, fieldErrors: { projectId: ["Choose a project"] } };
  const { ctx } = s;
  const running = await runningTimer(ctx.studio.id, ctx.user.id);
  if (running) return fail(`A timer is already running on ${running.projectName}. Stop it before starting another.`);
  const now = new Date();
  try {
    await db.insert(timeEntries).values({ studioId: ctx.studio.id, projectId: parsed.data.projectId, userId: ctx.user.id, entryDate: todayInBrisbane(now), minutes: 0, category: parsed.data.category, note: parsed.data.note || null, billable: parsed.data.billable, timerStartedAt: now });
  } catch (error) {
    // Two starts at once: the database allows one running timer for each person.
    console.error("Starting a timer failed", safeError(error));
    return fail("A timer is already running. Stop it before starting another.");
  }
  return { ok: true as const };
}

// Stops the signed-in person's timer and keeps the time, rounded to the minute.
export async function stopTimer() {
  const ctx = await requirePermission("projects.manage");
  const running = await runningTimer(ctx.studio.id, ctx.user.id);
  if (!running) return fail("No timer is running.");
  const minutes = elapsedMinutes(running.startedAt);
  const stopped = await db
    .update(timeEntries)
    .set({ minutes, timerStartedAt: null, updatedAt: new Date() })
    .where(and(eq(timeEntries.studioId, ctx.studio.id), eq(timeEntries.id, running.id), isNotNull(timeEntries.timerStartedAt)))
    .returning({ id: timeEntries.id });
  if (!stopped.length) return fail("That timer was already stopped.");
  return { ok: true as const, minutes, projectId: running.projectId };
}

// Throws the running timer away without keeping any time.
export async function discardTimer() {
  const ctx = await requirePermission("projects.manage");
  await db.delete(timeEntries).where(and(eq(timeEntries.studioId, ctx.studio.id), eq(timeEntries.userId, ctx.user.id), isNotNull(timeEntries.timerStartedAt)));
  return { ok: true as const };
}

// ----- Revision rounds -----

export async function addRevisionRound(projectId: string, input: unknown) {
  const parsed = revisionRoundSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  await db.insert(revisionRounds).values({ studioId: s.ctx.studio.id, projectId, roundDate: parsed.data.roundDate, note: parsed.data.note, createdBy: s.ctx.user.id });
  return { ok: true as const };
}

export async function deleteRevisionRound(projectId: string, roundId: string) {
  const s = await projectScope(projectId);
  if (!s || !uuid.safeParse(roundId).success) return missing;
  await db.delete(revisionRounds).where(and(eq(revisionRounds.studioId, s.ctx.studio.id), eq(revisionRounds.projectId, projectId), eq(revisionRounds.id, roundId)));
  return { ok: true as const };
}

// ----- Invoicing extra hours -----

// Creates a draft invoice for the out of scope time that has not been invoiced, at the project's hourly rate plus
// GST, and marks that time as invoiced. Invoices show money, so this needs the right to see costs too.
export async function invoiceExtraHours(projectId: string) {
  const s = await projectScope(projectId);
  if (!s) return missing;
  const { ctx, project } = s;
  if (!can(actor(ctx), "projects.view_costs")) return fail("You do not have access to invoices on this project.");
  if (!project.clientId) return fail("This project has no client. Add one on the project's edit screen before invoicing.");
  const studioId = ctx.studio.id;
  const [entries, fee, finance] = await Promise.all([unbilledEntries(studioId, projectId), getFeeSettings(studioId, projectId), getFinanceSettings(studioId)]);
  const draft = draftExtraHoursInvoice({ entries, hourlyRateCents: fee.hourlyRateCents, gstRegistered: finance.gstRegistered, projectName: project.name });
  if (!draft.ok) return fail(draft.problem);

  const today = todayInBrisbane();
  const [invoice] = await db
    .insert(invoices)
    .values({ studioId, projectId, clientId: project.clientId, kind: "time", title: draft.title, issueDate: today, dueDate: addDays(today, finance.paymentTermsDays), totalCents: draft.totalCents, createdBy: ctx.user.id })
    .returning({ id: invoices.id });
  // Only time that is still unbilled is claimed, so two people pressing the button together cannot invoice it twice.
  const claimed = await db
    .update(timeEntries)
    .set({ invoiceId: invoice.id, updatedAt: new Date() })
    .where(and(eq(timeEntries.studioId, studioId), eq(timeEntries.projectId, projectId), inArray(timeEntries.id, draft.entryIds), isNull(timeEntries.invoiceId)))
    .returning({ id: timeEntries.id, minutes: timeEntries.minutes, category: timeEntries.category });
  const final = claimed.length === draft.entryIds.length ? draft : draftExtraHoursInvoice({ entries: claimed, hourlyRateCents: fee.hourlyRateCents, gstRegistered: finance.gstRegistered, projectName: project.name });
  if (!final.ok) {
    await db.delete(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoice.id)));
    return fail("That time was invoiced a moment ago. Refresh to see.");
  }
  if (final !== draft) await db.update(invoices).set({ totalCents: final.totalCents }).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoice.id)));
  await db.insert(invoiceLines).values(final.lines.map((line, i) => ({ studioId, invoiceId: invoice.id, slotId: null, description: line.description, quantity: line.quantity, unitCents: line.unitCents, offSchedule: true, sortOrder: i })));
  await audit({ studioId, userId: ctx.user.id, action: "invoice.created", targetType: "invoice", targetId: invoice.id, meta: { kind: "time", minutes: final.minutes } });
  return { ok: true as const, invoiceId: invoice.id, totalCents: final.totalCents, minutes: final.minutes };
}
