import { cronAuthorised } from "@/lib/security/cron-auth";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, auditLog, signatureRequests, studios } from "@/lib/db/schema";
import { canSend } from "@/lib/email";
import { newToken } from "@/lib/presentations/tokens";
import { emailAgreementRequest } from "@/lib/proposals/notify";
import { getProposalSettings } from "@/lib/proposals/queries";
import { reminderDue } from "@/lib/proposals/reminders";

// Runs daily. Sends one reminder for a proposal still waiting to be signed, the number of days before its link runs
// out that the studio chose in Proposal Settings. Only a hash of each link is kept, so the reminder carries a fresh
// link with the same expiry, and the earlier link stops working.
//
// The reminder is an optional message (the signing_reminder kind), so it carries an unsubscribe link and is not
// sent to someone who has opted out or whose address bounced. That is checked before the link is replaced, so a
// person who gets no reminder keeps the link they already have.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  const now = new Date();
  const waiting = await db
    .select({ request: signatureRequests, studioName: studios.name, siteAddress: sql<string>`${agreements.content}->>'siteAddress'` })
    .from(signatureRequests)
    .innerJoin(studios, eq(signatureRequests.studioId, studios.id))
    .innerJoin(agreements, and(eq(agreements.id, signatureRequests.targetId), eq(agreements.studioId, signatureRequests.studioId)))
    .where(and(eq(signatureRequests.kind, "agreement"), eq(signatureRequests.status, "sent"), gt(signatureRequests.expiresAt, now), lt(signatureRequests.expiresAt, sql`now() + interval '31 days'`)))
    .limit(200);
  if (!waiting.length) return Response.json({ sent: 0, skipped: 0 });

  const reminded = new Set(
    (
      await db
        .select({ requestId: sql<string>`${auditLog.meta}->>'requestId'` })
        .from(auditLog)
        .where(and(eq(auditLog.action, "agreement.reminded"), inArray(sql`${auditLog.meta}->>'requestId'`, waiting.map((w) => w.request.id))))
    ).map((r) => r.requestId),
  );

  const settingsByStudio = new Map<string, Awaited<ReturnType<typeof getProposalSettings>>>();
  const origin = `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
  let sent = 0;
  let skipped = 0;
  for (const { request: r, studioName, siteAddress } of waiting) {
    if (reminded.has(r.id)) continue;
    if (!settingsByStudio.has(r.studioId)) settingsByStudio.set(r.studioId, await getProposalSettings(r.studioId));
    const settings = settingsByStudio.get(r.studioId)!;
    if (!reminderDue({ sentAt: r.sentAt, expiresAt: r.expiresAt }, settings.sending.reminderDays, now)) continue;
    const allowed = await canSend(r.studioId, r.recipientEmail, "signing_reminder");
    if (!allowed.ok) {
      skipped++;
      // Their choice is settled, so this request is not looked at again. When the choices could not be read, try tomorrow.
      if (allowed.reason !== "preferences_unavailable") await audit({ studioId: r.studioId, userId: null, action: "agreement.reminded", targetType: "agreement", targetId: r.targetId, meta: { requestId: r.id, skipped: allowed.reason } });
      continue;
    }
    const token = newToken();
    const done = await db
      .update(signatureRequests)
      .set({ tokenHash: token.hash, updatedAt: now })
      .where(and(eq(signatureRequests.id, r.id), eq(signatureRequests.status, "sent")))
      .returning({ id: signatureRequests.id });
    if (!done.length) continue;
    await audit({ studioId: r.studioId, userId: null, action: "agreement.reminded", targetType: "agreement", targetId: r.targetId, meta: { requestId: r.id } });
    const ok = await emailAgreementRequest({
      studioId: r.studioId,
      agreementId: r.targetId,
      to: r.recipientEmail,
      name: r.recipientName,
      studioName,
      title: r.snapshot.title,
      siteAddress: siteAddress ?? "",
      link: `${origin}/sign/${token.token}`,
      expiresAt: r.expiresAt,
      reminder: true,
    });
    if (ok) sent++;
  }
  return Response.json({ sent, skipped });
}
