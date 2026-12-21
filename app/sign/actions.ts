"use server";

import { and, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, leads, signatureRequests, signatures, studios } from "@/lib/db/schema";
import { statusAfter } from "@/lib/leads/pipeline";
import { getLead, leadStatusOf } from "@/lib/leads/queries";
import { emailPortalWelcome } from "@/lib/portal/access";
import { appOrigin } from "@/lib/presentations/notify";
import { advanceStage } from "@/lib/projects/stage";
import { convertSignedAgreement, type Conversion } from "@/lib/proposals/conversion";
import { notifyStudioOfAgreement } from "@/lib/proposals/notify";
import { storeSignedPdf } from "@/lib/proposals/pdf";
import { getAgreement } from "@/lib/proposals/queries";
import { allowRequest } from "@/lib/security/rate-limit";
import { buildDocument } from "@/lib/signatures/build";
import { agreedTextFor, documentHash, firstIp, isSignatureKind, requestState } from "@/lib/signatures/document";
import { notifyStudioOfResponse } from "@/lib/signatures/notify";
import { accessBySession, accessByToken, recordRequestView, type SignatureRequest, type SigningAccess } from "@/lib/signatures/queries";
import { declineSchema, signSchema } from "@/lib/validation/signatures";
import { variationApproved, variationDeclined } from "@/lib/variations/workflow";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });
const unavailable = fail("This document is no longer available to sign. Ask your designer to send it again.");
const refSchema = z.union([z.object({ token: z.string().max(100) }), z.object({ requestId: z.uuid() })]);

async function evidence() {
  const h = await headers();
  return { ipAddress: firstIp(h.get("x-forwarded-for"), h.get("x-real-ip")), userAgent: (h.get("user-agent") ?? "unknown").slice(0, 500) };
}

// Finds the request from the emailed link or the signed-in client. Someone from the studio can look but never sign.
async function resolve(ref: unknown): Promise<SigningAccess | null> {
  const parsed = refSchema.safeParse(ref);
  if (!parsed.success) return null;
  if ("token" in parsed.data) {
    // Links are long random values. This stops anyone trying many of them from one address.
    const { ipAddress } = await evidence();
    if (!(await allowRequest(`sign:${ipAddress}`, 30, 10 * 60))) return null;
    return accessByToken(parsed.data.token);
  }
  return accessBySession(parsed.data.requestId);
}

// Moves the agreement and its lead on when the agreement is signed or declined. Never throws: the signature or
// the decline has already been saved.
async function moveLead(request: SignatureRequest, event: "proposal_signed" | "proposal_declined") {
  try {
    const agreement = await getAgreement(request.studioId, request.targetId);
    if (!agreement) return;
    const now = new Date();
    await db
      .update(agreements)
      .set({ status: event === "proposal_signed" ? "signed" : "declined", ...(event === "proposal_signed" ? { signedAt: now } : {}), updatedAt: now })
      .where(and(eq(agreements.studioId, request.studioId), eq(agreements.id, agreement.id)));
    const lead = agreement.leadId ? await getLead(request.studioId, agreement.leadId) : null;
    if (lead) await db.update(leads).set({ status: statusAfter(leadStatusOf(lead), event), updatedAt: now }).where(and(eq(leads.studioId, request.studioId), eq(leads.id, lead.id)));
  } catch (error) {
    console.error("Moving the lead on failed", safeError(error));
  }
}

async function studioNameFor(studioId: string) {
  const [row] = await db.select({ name: studios.name }).from(studios).where(eq(studios.id, studioId)).limit(1);
  return row?.name ?? "Your designer";
}

// A signed agreement becomes a client and a project straight away. If that fails, the signature still stands and
// the studio can finish it from the lead page.
async function completeAgreement(request: SignatureRequest, signer: { name: string; email: string }): Promise<Conversion | null> {
  await moveLead(request, "proposal_signed");
  let conversion: Conversion | null = null;
  try {
    conversion = await convertSignedAgreement(request.studioId, request.targetId, signer);
  } catch (error) {
    console.error("Setting up the project from a signed agreement failed", safeError(error));
  }
  const origin = await appOrigin();
  const agreement = await getAgreement(request.studioId, request.targetId);
  if (conversion && agreement) {
    const { projectId, documentId } = conversion;
    // An agreement for a project that was already under way starts the design work, as a signed proposal does.
    // A project made just now starts at the Brief.
    if (!conversion.created) await advanceStage(request.studioId, projectId, "concept", { reason: "proposal_signed" });
    // The PDF copy is made once the signer has their answer, so they are never kept waiting for it.
    after(() => storeSignedPdf(request.studioId, agreement, projectId, documentId, origin));
    if (conversion.portal === "invited" && conversion.portalEmail) {
      await emailPortalWelcome({ studioId: request.studioId, to: conversion.portalEmail, name: signer.name, studioName: await studioNameFor(request.studioId), projectNames: [conversion.projectName], origin, signed: true });
    }
  }
  await notifyStudioOfAgreement({
    studioId: request.studioId,
    sentBy: request.sentBy,
    title: request.title,
    clientName: agreement?.content.client.name ?? signer.name,
    signerName: signer.name,
    outcome: "signed",
    agreementId: request.targetId,
    conversion,
    origin,
  });
  return conversion;
}

export async function signDocument(ref: unknown, input: unknown) {
  const parsed = signSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const access = await resolve(ref);
  if (!access || access.viewer.kind === "studio") return unavailable;
  const { request, viewer } = access;
  const state = requestState(request);
  if (state === "signed") return fail("This document has already been signed.");
  if (state === "expired") return fail("This link has expired. Ask your designer to send you a new one.");
  if (state !== "sent") return unavailable;
  if (!isSignatureKind(request.kind)) return unavailable;
  const kind = request.kind;

  // What is signed must still be exactly what was sent. If the studio has changed it, it has to be sent again.
  const built = await buildDocument(request.studioId, request.projectId, kind, request.targetId);
  if (!built || documentHash(built.document) !== request.documentHash) return fail("This document has changed since it was sent to you. Ask your designer to send the latest version.");

  // Only one signature can claim the request: the update succeeds only while it is still waiting and in date.
  const now = new Date();
  const claimed = await db
    .update(signatureRequests)
    .set({ status: "signed", respondedAt: now, updatedAt: now })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, "sent"), gt(signatureRequests.expiresAt, now)))
    .returning({ id: signatureRequests.id });
  if (!claimed.length) return fail("This document has just been signed or is no longer available. Refresh to see.");

  const { ipAddress, userAgent } = await evidence();
  try {
    await db.insert(signatures).values({
      studioId: request.studioId,
      requestId: request.id,
      signerUserId: viewer.kind === "client" ? viewer.userId : null,
      signerName: viewer.name,
      signerEmail: viewer.email,
      typedName: parsed.data.typedName,
      drawnSignature: parsed.data.drawnSignature || null,
      agreedText: agreedTextFor(kind),
      ipAddress,
      userAgent,
      signedAt: now,
    });
  } catch (error) {
    // Put the request back so it can be signed again.
    await db.update(signatureRequests).set({ status: "sent", respondedAt: null }).where(eq(signatureRequests.id, request.id));
    console.error("Saving a signature failed", safeError(error));
    return fail("Your signature could not be saved. Check your connection and try again.");
  }

  await audit({ studioId: request.studioId, userId: viewer.kind === "client" ? viewer.userId : null, action: "signature.signed", targetType: request.kind, targetId: request.targetId, meta: { requestId: request.id, signer: viewer.name } });
  if (kind === "agreement") {
    await completeAgreement(request, { name: viewer.name, email: viewer.email });
    return { ok: true as const };
  }
  // A signed variation is approved, and the schedule is changed to match it. A signed proposal starts the design
  // work. Signed final selections mean the project is approved.
  if (kind === "variation") await variationApproved(request.studioId, request.targetId, `Signed online by ${viewer.name}.`);
  else if (request.projectId) {
    if (kind === "proposal") await advanceStage(request.studioId, request.projectId, "concept", { reason: "proposal_signed" });
    else await advanceStage(request.studioId, request.projectId, "approved", { reason: "selections_signed" });
  }
  await notifyStudioOfResponse({ request, signerName: viewer.name, outcome: "signed", origin: await appOrigin() });
  return { ok: true as const };
}

export async function declineDocument(ref: unknown, input: unknown) {
  const parsed = declineSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const access = await resolve(ref);
  if (!access || access.viewer.kind === "studio") return unavailable;
  const { request, viewer } = access;
  if (requestState(request) !== "sent") return unavailable;
  const now = new Date();
  const done = await db
    .update(signatureRequests)
    .set({ status: "declined", declineReason: parsed.data.reason || null, respondedAt: now, updatedAt: now })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, "sent")))
    .returning({ id: signatureRequests.id });
  if (!done.length) return unavailable;
  if (request.kind === "variation") await variationDeclined(request.studioId, request.targetId, parsed.data.reason ? `Declined by ${viewer.name}: ${parsed.data.reason}`.slice(0, 400) : `Declined by ${viewer.name}.`);
  await audit({ studioId: request.studioId, userId: viewer.kind === "client" ? viewer.userId : null, action: "signature.declined", targetType: request.kind, targetId: request.targetId, meta: { requestId: request.id, signer: viewer.name } });
  if (request.kind === "agreement") {
    await moveLead(request, "proposal_declined");
    const agreement = await getAgreement(request.studioId, request.targetId);
    await notifyStudioOfAgreement({
      studioId: request.studioId,
      sentBy: request.sentBy,
      title: request.title,
      clientName: agreement?.content.client.name ?? viewer.name,
      signerName: viewer.name,
      outcome: "declined",
      reason: parsed.data.reason || null,
      agreementId: request.targetId,
      origin: await appOrigin(),
    });
    return { ok: true as const };
  }
  await notifyStudioOfResponse({ request, signerName: viewer.name, outcome: "declined", reason: parsed.data.reason || null, origin: await appOrigin() });
  return { ok: true as const };
}

// Notes that the person the document was sent to has opened it, so the studio sees it as Viewed. Called from the
// page once it has loaded in a browser, so a mail app checking the link does not count.
export async function recordView(ref: unknown) {
  const access = await resolve(ref);
  if (!access || access.viewer.kind === "studio" || requestState(access.request) !== "sent") return { ok: false as const };
  const firstTime = !access.request.firstViewedAt;
  await recordRequestView(access.request.id);
  if (firstTime && access.request.kind === "agreement") {
    await audit({ studioId: access.request.studioId, userId: access.viewer.kind === "client" ? access.viewer.userId : null, action: "agreement.viewed", targetType: "agreement", targetId: access.request.targetId, meta: { requestId: access.request.id, viewer: access.viewer.name } });
  }
  return { ok: true as const };
}
