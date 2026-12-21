"use server";

import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db";
import { presentationComments, presentationDecisions, presentationEvents, presentationSections, presentationSessions, presentations, roomSlots, shareLinks, slotOptions } from "@/lib/db/schema";
import { applyLateApprovals } from "@/lib/planning/server";
import { getViewer, viewerIds } from "@/lib/presentations/access";
import { advanceWhenApproved } from "@/lib/projects/stage";
import { loadSections, shownItems } from "@/lib/presentations/content";
import { decisionTargets, tally } from "@/lib/presentations/summary";
import { appOrigin, notifyDesigner } from "@/lib/presentations/notify";
import { hashToken, linkState, looksLikeToken, newToken, SESSION_COOKIE } from "@/lib/presentations/tokens";
import { allowRequest, clientIp } from "@/lib/security/rate-limit";
import { commentSchema, decisionSchema } from "@/lib/validation/presentations";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });

// An approval that comes after an item's order by date moves that date and its expected delivery later, and records
// it (see lib/planning). The client's approval stands whatever happens here.
async function shiftForLateApproval(studioId: string, projectId: string, slotIds: string[]) {
  try {
    await applyLateApprovals(studioId, projectId, slotIds, new Date());
  } catch (error) {
    console.error("Moving dates after a late approval failed", safeError(error));
  }
}
const denied = fail("This presentation is no longer available to you.");

// Exchanges a one time link for a viewing session. The link is spent in the same step, so it works exactly once.
// This runs when the visitor presses the button, not when the page loads, so a mail scanner that
// previews the link does not use it up.
export async function openShareLink(token: string) {
  const problem = { ok: false as const, reason: "invalid" as "invalid" | "used" | "expired" | "revoked" | "unpublished" };
  if (!looksLikeToken(token)) return problem;
  // Links are long random values. This stops anyone trying many of them from one address.
  if (!(await allowRequest(`link:${await clientIp()}`, 20, 10 * 60))) return problem;
  const [link] = await db.select().from(shareLinks).where(eq(shareLinks.tokenHash, hashToken(token))).limit(1);
  if (!link) return problem;
  const state = linkState(link);
  if (state !== "ok") return { ok: false as const, reason: state };
  const [presentation] = await db.select({ status: presentations.status }).from(presentations).where(eq(presentations.id, link.presentationId)).limit(1);
  if (presentation?.status !== "published") return { ok: false as const, reason: "unpublished" as const };

  // Only one request can claim the link: the update succeeds only while it is still unused.
  const claimed = await db.update(shareLinks).set({ usedAt: new Date() }).where(and(eq(shareLinks.id, link.id), isNull(shareLinks.usedAt), isNull(shareLinks.revokedAt))).returning({ id: shareLinks.id });
  if (!claimed.length) return { ok: false as const, reason: "used" as const };

  const session = newToken();
  // The session lasts as long as the link was meant to, so the client can come back on the same device.
  await db.insert(presentationSessions).values({ studioId: link.studioId, shareLinkId: link.id, presentationId: link.presentationId, sessionHash: session.hash, expiresAt: link.expiresAt });
  (await cookies()).set(SESSION_COOKIE, session.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: link.expiresAt });
  await db.insert(presentationEvents).values({ studioId: link.studioId, presentationId: link.presentationId, kind: "opened", viewerName: link.recipient, shareLinkId: link.id });
  return { ok: true as const, presentationId: link.presentationId };
}

export async function recordOpen(presentationId: string) {
  const access = await getViewer(presentationId);
  if (!access || access.viewer.kind !== "client") return;
  await db.insert(presentationEvents).values({ studioId: access.presentation.studioId, presentationId, kind: "opened", viewerName: access.viewer.name, userId: access.viewer.userId });
}

async function sectionOf(presentationId: string, sectionId: string) {
  if (!z.uuid().safeParse(sectionId).success) return null;
  const [section] = await db.select().from(presentationSections).where(and(eq(presentationSections.presentationId, presentationId), eq(presentationSections.id, sectionId))).limit(1);
  return section ?? null;
}

export async function addComment(presentationId: string, sectionId: string, input: unknown) {
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, formError: parsed.error.issues[0].message };
  const access = await getViewer(presentationId);
  const section = access ? await sectionOf(presentationId, sectionId) : null;
  if (!access || !section) return denied;
  const { presentation, viewer } = access;

  const [{ total }] = await db.select({ total: count() }).from(presentationComments).where(eq(presentationComments.presentationId, presentationId));
  if (total >= 500) return fail("This presentation has reached its comment limit. Contact your designer directly.");

  await db.insert(presentationComments).values({ studioId: presentation.studioId, presentationId, sectionId, authorName: viewer.name, fromStudio: viewer.kind === "studio" ? "yes" : "no", ...viewerIds(viewer), body: parsed.data.body });
  if (viewer.kind !== "studio") {
    await db.insert(presentationEvents).values({ studioId: presentation.studioId, presentationId, kind: "commented", viewerName: viewer.name, ...viewerIds(viewer) });
    await notifyDesigner({ presentationId, viewerName: viewer.name, what: `commented on ${section.title}`, detail: parsed.data.body, origin: await appOrigin() });
  }
  return { ok: true as const };
}

// What the client's screen showed for an item when they pressed the button.
const seenSchema = z.object({ variantId: z.uuid(), priceCents: z.number().int().nullable() });
const changedMeanwhile = { ok: false as const, formError: "Your designer has just changed this item. Have a look at the update, then decide again.", stale: true as const };

// A client approves or declines a section, or one item in it. Approving an item locks that selection on the
// project so it is not changed by accident afterwards. For an item, the product and price the client was shown
// are recorded with the decision, so a later swap or price change can be flagged.
export async function decide(presentationId: string, sectionId: string, slotId: string | null, input: unknown) {
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return fail("Choose approve or decline.");
  const access = await getViewer(presentationId);
  const section = access ? await sectionOf(presentationId, sectionId) : null;
  if (!access || !section) return denied;
  const { presentation, viewer } = access;
  if (viewer.kind === "studio") return fail("Only the client can approve or decline. You are previewing.");
  if (section.kind === "note") return fail("There is nothing to approve on a note.");
  if (section.kind === "walkthrough") return fail("There is nothing to approve on the walkthrough. Leave a comment instead.");

  let itemName: string | null = null;
  let snapshot: { variantId: string | null; productName: string | null; clientPriceCents: number | null } = { variantId: null, productName: null, clientPriceCents: null };
  if (slotId !== null) {
    if (section.kind !== "items" || !z.uuid().safeParse(slotId).success) return denied;
    const [slot] = await db.select().from(roomSlots).where(and(eq(roomSlots.studioId, presentation.studioId), eq(roomSlots.projectId, presentation.projectId), eq(roomSlots.id, slotId))).limit(1);
    if (!slot || slot.roomId !== section.roomId) return denied;
    itemName = slot.name;
    const shown = (await shownItems(presentation.studioId, presentation.projectId)).get(slotId);
    if (!shown) return changedMeanwhile;
    const seen = seenSchema.safeParse((input as { seen?: unknown } | null)?.seen);
    if (seen.success && (seen.data.variantId !== shown.variantId || seen.data.priceCents !== shown.priceCents)) return changedMeanwhile;
    snapshot = { variantId: shown.variantId, productName: shown.product, clientPriceCents: shown.priceCents };
    if (parsed.data.decision === "approved") await db.update(slotOptions).set({ locked: true }).where(and(eq(slotOptions.studioId, presentation.studioId), eq(slotOptions.slotId, slotId), eq(slotOptions.selected, true)));
  }

  await db.insert(presentationDecisions).values({ studioId: presentation.studioId, presentationId, sectionId, slotId, decision: parsed.data.decision, note: parsed.data.note || null, decidedByName: viewer.name, ...snapshot, ...viewerIds(viewer) });
  await db.insert(presentationEvents).values({ studioId: presentation.studioId, presentationId, kind: parsed.data.decision, viewerName: viewer.name, ...viewerIds(viewer) });
  if (parsed.data.decision === "approved") await advanceWhenApproved(presentation.studioId, presentation.projectId, presentationId, viewerIds(viewer).userId);
  if (parsed.data.decision === "approved" && slotId) await shiftForLateApproval(presentation.studioId, presentation.projectId, [slotId]);
  await notifyDesigner({ presentationId, viewerName: viewer.name, what: `${parsed.data.decision} ${itemName ? `${itemName} in ${section.title}` : section.title}`, detail: parsed.data.note || null, origin: await appOrigin() });
  return { ok: true as const };
}

const everythingSchema = z.object({
  seen: z
    .array(z.object({ sectionId: z.uuid(), slotId: z.uuid().nullable(), variantId: z.uuid().nullable(), priceCents: z.number().int().nullable() }))
    .min(1)
    .max(500),
});

// Approves everything the client's closing screen listed as waiting, in one go. Only what is still waiting and
// still exactly as the client saw it is approved. Anything the designer changed in the meantime is left for the
// client to look at again.
export async function approveEverything(presentationId: string, input: unknown) {
  const parsed = everythingSchema.safeParse(input);
  if (!parsed.success) return fail("There is nothing waiting to approve.");
  const access = await getViewer(presentationId);
  if (!access) return denied;
  const { presentation, viewer } = access;
  if (viewer.kind === "studio") return fail("Only the client can approve or decline. You are previewing.");

  const sections = await loadSections(presentation.studioId, presentation.projectId, presentation.id);
  const waiting = tally(decisionTargets(sections)).waitingList;
  const products = new Map<string, string>(sections.flatMap((s) => (s.kind === "items" ? s.items.map((i) => [`${s.id}:${i.slotId}`, i.product] as const) : [])));
  const key = (t: { sectionId: string; slotId: string | null }) => `${t.sectionId}:${t.slotId ?? ""}`;
  const seen = new Map(parsed.data.seen.map((t) => [key(t), t]));

  const approve = waiting.filter((t) => {
    const saw = seen.get(key(t));
    return saw && saw.variantId === t.variantId && saw.priceCents === t.priceCents;
  });
  const skipped = parsed.data.seen.length - approve.length;
  if (!approve.length) return { ok: true as const, approved: 0, skipped };

  await db.insert(presentationDecisions).values(
    approve.map((t) => ({
      studioId: presentation.studioId,
      presentationId,
      sectionId: t.sectionId,
      slotId: t.slotId,
      decision: "approved" as const,
      decidedByName: viewer.name,
      variantId: t.slotId ? t.variantId : null,
      productName: t.slotId ? (products.get(key(t)) ?? null) : null,
      clientPriceCents: t.slotId ? t.priceCents : null,
      ...viewerIds(viewer),
    })),
  );
  const slots = approve.flatMap((t) => (t.slotId ? [t.slotId] : []));
  if (slots.length) await db.update(slotOptions).set({ locked: true }).where(and(eq(slotOptions.studioId, presentation.studioId), inArray(slotOptions.slotId, slots), eq(slotOptions.selected, true)));
  await db.insert(presentationEvents).values({ studioId: presentation.studioId, presentationId, kind: "approved", viewerName: viewer.name, ...viewerIds(viewer) });
  await advanceWhenApproved(presentation.studioId, presentation.projectId, presentationId, viewerIds(viewer).userId);
  await shiftForLateApproval(presentation.studioId, presentation.projectId, slots);
  await notifyDesigner({ presentationId, viewerName: viewer.name, what: `approved everything shown (${approve.length === 1 ? "1 decision" : `${approve.length} decisions`})`, detail: approve.map((t) => t.label).join("\n"), origin: await appOrigin() });
  return { ok: true as const, approved: approve.length, skipped };
}
