"use server";

import { and, eq } from "drizzle-orm";
import { start } from "workflow/api";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getScrapeConfig } from "@/lib/catalogue/queries";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { scrapeConfigs, scrapeRuns } from "@/lib/db/schema";
import { announceFinishedRoundSafely } from "@/lib/scraping/round-notice-server";
import { isRoundKey, retryTrigger, updateAllTrigger } from "@/lib/scraping/rounds";
import { cleanSlot, describeSchedule, nextSlotTime, WAITING_NOTE } from "@/lib/scraping/schedule";
import { importableSuppliers, loadUpdateStatus, queueRuns, stopRound } from "@/lib/scraping/updates";
import { updateSuppliersWorkflow } from "@/workflows/update-suppliers";
import { safeError } from "@/lib/log/safe-error";

// Update All Suppliers, Stop, Retry and the schedule on a supplier's page. Starting, stopping and scheduling are for
// studio admins. Anyone who can see the catalogue can read the status.

const fail = (formError: string) => ({ ok: false as const, formError });

async function adminContext() {
  const ctx = await requirePermission("suppliers.manage");
  return can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team") ? ctx : null;
}

/** The latest round for the banner and the Update All control. Polled every few seconds while a round is going. */
export async function supplierUpdateStatus() {
  const ctx = await requirePermission("suppliers.manage");
  return loadUpdateStatus(ctx.studio.id);
}

/** Queues the runs, then starts the job that hands out places. Undoes the queue if the job cannot start. */
async function queueAndDrive(studioId: string, supplierIds: string[], trigger: string, full: boolean) {
  const queued = await queueRuns(studioId, supplierIds, trigger, { full });
  if (!queued) return 0;
  try {
    await start(updateSuppliersWorkflow, [trigger]);
  } catch (error) {
    console.error("Supplier update could not start", safeError(error));
    await db.delete(scrapeRuns).where(and(eq(scrapeRuns.studioId, studioId), eq(scrapeRuns.trigger, trigger), eq(scrapeRuns.status, "queued"), eq(scrapeRuns.error, WAITING_NOTE)));
    return -1;
  }
  return queued;
}

/**
 * Update All Suppliers. "changes", the default, reads only new and changed products. "full" reads every product
 * page again, which is slower and harder on the suppliers' sites.
 */
export async function updateAllSuppliers(mode: unknown = "changes") {
  const ctx = await adminContext();
  if (!ctx) return fail("Only studio admins can update every supplier.");
  const parsed = z.enum(["changes", "full"]).safeParse(mode);
  if (!parsed.success) return fail("Choose New and Changed or Full Refresh.");
  const status = await loadUpdateStatus(ctx.studio.id);
  if (status.state === "running") return fail("An update is already running. Stop it first, or wait for it to finish.");
  const ids = await importableSuppliers(ctx.studio.id);
  if (!ids.length) return fail("No supplier has a website import set up yet. Set one up on the supplier's page.");
  const roundId = crypto.randomUUID();
  const queued = await queueAndDrive(ctx.studio.id, ids, updateAllTrigger(roundId), parsed.data === "full");
  if (queued < 0) return fail("The update could not be started. Try again in a minute.");
  if (!queued) return fail("Every supplier is already being updated.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "suppliers.update_all", targetType: "studio", targetId: ctx.studio.id, meta: { queued, mode: parsed.data, round: `all:${roundId}` } });
  return { ok: true as const, queued };
}

export async function stopSupplierUpdate() {
  const ctx = await adminContext();
  if (!ctx) return fail("Only studio admins can stop an update.");
  const status = await loadUpdateStatus(ctx.studio.id);
  if (!status.round || status.state !== "running") return { ok: true as const, removed: 0 };
  const removed = await stopRound(ctx.studio.id, status.round.key);
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "suppliers.update_stopped", targetType: "studio", targetId: ctx.studio.id, meta: { removed } });
  // With nothing left running, stopping finishes the round, so its summary goes now.
  await announceFinishedRoundSafely(ctx.studio.id);
  return { ok: true as const, removed };
}

/** Retry the failed suppliers of a round, or one supplier when named. The new runs join the same round. */
export async function retrySupplierUpdate(roundKey: string, supplierId?: string) {
  const ctx = await adminContext();
  if (!ctx) return fail("Only studio admins can retry an update.");
  if (!isRoundKey(roundKey) || (supplierId !== undefined && !z.uuid().safeParse(supplierId).success)) return fail("That update could not be found. Refresh the page.");
  const status = await loadUpdateStatus(ctx.studio.id);
  const round = status.round?.key === roundKey ? status.round : null;
  if (!round) return fail("Only the latest update can be retried. Refresh the page.");
  const wanted = supplierId ? [supplierId] : round.rows.filter((r) => r.status === "failed").map((r) => r.supplierId);
  const ids = await importableSuppliers(ctx.studio.id, wanted);
  if (!ids.length) return fail(supplierId ? "This supplier has no website import set up, or is paused." : "Nothing failed, so there is nothing to retry.");
  // A retry reads the same way as the round it retries.
  const queued = await queueAndDrive(ctx.studio.id, ids, retryTrigger(roundKey), round.full);
  if (queued < 0) return fail("The retry could not be started. Try again in a minute.");
  if (!queued) return fail("Already being updated.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "suppliers.update_retried", targetType: "studio", targetId: ctx.studio.id, meta: { queued, supplierId: supplierId ?? null } });
  return { ok: true as const, queued };
}

const scheduleSchema = z.object({
  schedule: z.enum(["off", "daily", "weekly", "monthly"], "Choose how often to update"),
  weekday: z.number().int().min(0).max(6),
  minute: z.number().int().min(0).max(24 * 60 - 1),
});

/** The schedule on a supplier's page: how often, which day and what time, in Brisbane time. */
export async function saveSupplierSchedule(supplierId: string, input: unknown) {
  const ctx = await adminContext();
  if (!ctx) return fail("Only studio admins can change when a supplier updates.");
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(supplierId).success) return fail("Choose how often, the day and the time.");
  const config = await getScrapeConfig(ctx.studio.id, supplierId);
  if (!config?.startUrls.length) return fail("Set up the website import first, under Import Settings.");
  const slot = cleanSlot(parsed.data);
  const nextRunAt = nextSlotTime(parsed.data.schedule, slot, new Date());
  await db
    .update(scrapeConfigs)
    .set({ schedule: parsed.data.schedule, nextRunAt, updatedAt: new Date() })
    .where(and(eq(scrapeConfigs.studioId, ctx.studio.id), eq(scrapeConfigs.supplierId, supplierId)));
  const text = describeSchedule(parsed.data.schedule, slot);
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "supplier.schedule_saved", targetType: "supplier", targetId: supplierId, meta: { schedule: parsed.data.schedule, ...slot } });
  return { ok: true as const, text, nextRunAt };
}
