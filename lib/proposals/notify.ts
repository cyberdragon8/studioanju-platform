import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { agreementOutcomeEmail, agreementRequestEmail } from "@/lib/email/templates";
import type { Conversion } from "./conversion";
import { safeError } from "@/lib/log/safe-error";

// Emails for interior design agreements. A failed email never undoes the action that sent it.

// message is the studio's own note from Proposal Settings, added under the opening line. A reminder says the
// proposal is still waiting instead of saying it is new. A reminder is an optional message: it goes to one person,
// carries an unsubscribe link, and is skipped when they have opted out, in which case this returns false.
export async function emailAgreementRequest(input: {
  studioId: string;
  agreementId?: string;
  to: string;
  name: string;
  studioName: string;
  title: string;
  siteAddress: string;
  link: string;
  expiresAt: Date;
  again?: boolean;
  reminder?: boolean;
  message?: string;
}): Promise<boolean> {
  try {
    const result = await sendEmail({
      kind: input.reminder ? "signing_reminder" : "agreement_request",
      studioId: input.studioId,
      related: input.agreementId ? { type: "agreement", id: input.agreementId } : undefined,
      to: input.to,
      fromName: input.studioName,
      ...agreementRequestEmail({ name: input.name, studioName: input.studioName, title: input.title, siteAddress: input.siteAddress, link: input.link, expiresAt: input.expiresAt, again: input.again, reminder: input.reminder, message: input.message }),
    });
    return result.ok;
  } catch (error) {
    console.error("Agreement email failed", safeError(error));
    return false;
  }
}

// Tells the designer who sent it that the agreement was signed or declined. When signed, it says what was set up.
export async function notifyStudioOfAgreement(input: {
  studioId: string;
  sentBy: string | null;
  title: string;
  clientName: string;
  signerName: string;
  outcome: "signed" | "declined";
  reason?: string | null;
  agreementId: string;
  conversion?: Conversion | null;
  origin: string;
}) {
  try {
    if (!input.sentBy) return;
    const [sender] = await db.select({ email: users.email }).from(users).where(eq(users.id, input.sentBy)).limit(1);
    if (!sender) return;
    const c = input.conversion;
    const link = c ? `${input.origin}/projects/${c.projectId}` : `${input.origin}/proposals/${input.agreementId}`;
    await sendEmail({
      kind: "signing_outcome_notice",
      studioId: input.studioId,
      related: { type: "agreement", id: input.agreementId },
      to: sender.email,
      ...agreementOutcomeEmail({ signerName: input.signerName, clientName: input.clientName, title: input.title, outcome: input.outcome, reason: input.reason, link, conversion: c }),
    });
  } catch (error) {
    console.error("Agreement notice failed", safeError(error));
  }
}
