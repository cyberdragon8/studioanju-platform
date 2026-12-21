import "server-only";
import { eq } from "drizzle-orm";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { studioMarginSettings } from "@/lib/db/schema";
import { assessMargin, canContinuePast, marginSettingsFrom, type MarginAction, type MarginAssessment, type MarginWarning } from "@/lib/pricing/guardrail";
import type { SellPolicy } from "@/lib/selection/figures";
import { scheduleMarginLines, type MarginAdjust } from "@/lib/selection/margin-lines";
import { loadSchedule } from "@/lib/selection/queries";
import { marginAckSchema } from "@/lib/validation/cashflow";
import { safeError } from "@/lib/log/safe-error";

// The server side of the margin guardrails. Every action that commits prices to a client calls marginGate before
// it does anything. Margin and trade cost never leave the studio: the warning is only ever returned to a person
// who is signed in to the studio, and its figures only to people who may see costs.

export type MarginSettings = { warnBelowBps: number | null; blockBelowBps: number | null; saved: boolean };

export async function getMarginSettings(studioId: string): Promise<MarginSettings> {
  try {
    const [row] = await db.select().from(studioMarginSettings).where(eq(studioMarginSettings.studioId, studioId)).limit(1);
    return marginSettingsFrom(row);
  } catch (error) {
    // Until the settings can be read, the default applies: warn below each project's target, never block.
    console.error("Reading margin settings failed", safeError(error));
    return marginSettingsFrom(null);
  }
}

type GateProject = { id: string; targetMarginBps: number };

/** A project's margin on what is selected now, or as it would be after a change that has not been saved yet. */
export type GateAdjust = MarginAdjust & {
  /** Client pricing that has not been saved yet. */
  policy?: SellPolicy;
  /** A target margin that has not been saved yet. */
  targetBps?: number;
  /** Products about to be selected in place of what is selected now, by item. */
  selectVariants?: Record<string, string>;
};

export async function projectMargin(studioId: string, project: GateProject, adjust: GateAdjust = {}, settings?: MarginSettings): Promise<MarginAssessment> {
  const [loaded, guardrails] = await Promise.all([loadSchedule(studioId, project.id, adjust.policy), settings ?? getMarginSettings(studioId)]);
  const swaps = adjust.selectVariants;
  // A swap only counts when the product is already one of the item's options, which is where its prices come from.
  const schedule = swaps
    ? { rooms: loaded.rooms.map((room) => ({ ...room, slots: room.slots.map((slot) => (swaps[slot.id] && slot.options.some((o) => o.variantId === swaps[slot.id]) ? { ...slot, options: slot.options.map((o) => ({ ...o, selected: o.variantId === swaps[slot.id] })) } : slot)) })) }
    : loaded;
  return assessMargin(scheduleMarginLines(schedule, adjust), { targetBps: project.targetMarginBps, warnBelowBps: guardrails.warnBelowBps, blockBelowBps: guardrails.blockBelowBps });
}

export type MarginStop = { ok: false; marginWarning: MarginWarning };

/**
 * Checks the project's margin before prices are committed to a client. Returns null when the action can go ahead:
 * the margin is fine, or the person gave a reason to continue, which is written to the audit log with who and when.
 * Otherwise returns the warning for the dialog. Below the studio's block figure only a studio admin can continue.
 */
export async function marginGate(ctx: StudioContext, project: GateProject, action: MarginAction, ack: unknown, adjust: GateAdjust = {}): Promise<MarginStop | null> {
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const check = await projectMargin(ctx.studio.id, { id: project.id, targetMarginBps: adjust.targetBps ?? project.targetMarginBps }, adjust);
  if (check.level === "ok") return null;
  const isAdmin = can(actor, "studio.manage_team");
  const allowed = canContinuePast(check.level, isAdmin);
  const given = marginAckSchema.safeParse(ack);
  if (allowed && given.success) {
    await audit({
      studioId: ctx.studio.id,
      userId: ctx.user.id,
      action: "project.margin_override",
      targetType: "project",
      targetId: project.id,
      meta: { doing: action, level: check.level, marginBps: check.marginBps, targetBps: check.targetBps, warnBelowBps: check.warnBelowBps, blockBelowBps: check.blockBelowBps, costUnknown: check.unknownCount, reason: given.data.reason },
    });
    return null;
  }
  const showFigures = can(actor, "projects.view_costs");
  return {
    ok: false,
    marginWarning: {
      action,
      level: check.level,
      canContinue: allowed,
      showFigures,
      marginBps: showFigures ? check.marginBps : null,
      targetBps: check.targetBps,
      warnBelowBps: check.warnBelowBps,
      blockBelowBps: check.blockBelowBps,
      pricedCount: check.pricedCount,
      unknownCount: check.unknownCount,
      // The lines that pull the margin down: the lowest first, then those with no cost on file.
      lines: showFigures ? check.lines.filter((l) => l.costUnknown || (l.marginBps ?? -1) < check.warnBelowBps).slice(0, 8).map((l) => ({ id: l.id, label: l.label, quantity: l.quantity, sellExGstCents: l.sellExGstCents, marginBps: l.marginBps, costUnknown: l.costUnknown })) : [],
      reviewHref: `/projects/${project.id}/schedule`,
    },
  };
}
