"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { supportRequests } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { supportRequestEmail } from "@/lib/email/templates";
import { allowRequest } from "@/lib/security/rate-limit";
import { supportRequestSchema, supportTopics } from "@/lib/validation/support";
import { safeError } from "@/lib/log/safe-error";

export async function submitSupportRequest(input: unknown) {
  const ctx = await requirePermission("support.request");
  const parsed = supportRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors };

  if (!(await allowRequest(`support:${ctx.user.id}`, 5, 60 * 60))) return { ok: false as const, fieldErrors: { message: ["You have sent several requests in the last hour. We have them. Try again later if you need to add more."] } };

  const { topic, subject, message, pageUrl } = parsed.data;
  const [row] = await db
    .insert(supportRequests)
    .values({ studioId: ctx.studio.id, userId: ctx.user.id, email: ctx.user.email, topic, subject, message, pageUrl })
    .returning({ id: supportRequests.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "support.requested", targetType: "support_request", targetId: row.id });

  // The request is already saved, so a mail problem never loses it.
  const inbox = process.env.SUPPORT_EMAIL;
  if (inbox) {
    const topicLabel = supportTopics.find((t) => t.value === topic)?.label ?? topic;
    try {
      await sendEmail({
        kind: "support_request",
        studioId: ctx.studio.id,
        triggeredBy: ctx.user.id,
        related: { type: "support_request", id: row.id },
        to: inbox,
        replyTo: ctx.user.email,
        ...supportRequestEmail({ subject, fromName: ctx.user.name, fromEmail: ctx.user.email, studioName: ctx.studio.name, topic: topicLabel, page: pageUrl ?? null, reference: row.id, message }),
      });
    } catch (error) {
      console.error("Support email failed", safeError(error));
    }
  }
  return { ok: true as const, reference: row.id.slice(0, 8).toUpperCase() };
}
