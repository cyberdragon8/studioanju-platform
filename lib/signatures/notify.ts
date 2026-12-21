import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { signingOutcomeEmail, signingRequestEmail } from "@/lib/email/templates";
import { signableHref } from "./document";
import type { SignatureRequest } from "./queries";
import { safeError } from "@/lib/log/safe-error";

// Emails for e-signatures. A failed email never undoes the action that sent it.

// project: keeps a copy on the project's mail timeline, with the private signing link taken out.
export async function emailSigningRequest(input: { studioId: string; requestId?: string; to: string; name: string; studioName: string; title: string; link: string; expiresAt: Date; again?: boolean; project?: { studioId: string; projectId: string } }): Promise<boolean> {
  try {
    await sendEmail({
      kind: "signing_request",
      studioId: input.studioId,
      related: input.requestId ? { type: "signature_request", id: input.requestId } : undefined,
      to: input.to,
      fromName: input.studioName,
      project: input.project,
      ...signingRequestEmail({ name: input.name, studioName: input.studioName, title: input.title, link: input.link, expiresAt: input.expiresAt, again: input.again }),
    });
    return true;
  } catch (error) {
    console.error("Signing request email failed", safeError(error));
    return false;
  }
}

// Tells the person who sent the request that it has been signed or declined.
export async function notifyStudioOfResponse(input: { request: SignatureRequest; signerName: string; outcome: "signed" | "declined"; reason?: string | null; origin: string }) {
  try {
    if (!input.request.sentBy) return;
    const [sender] = await db.select({ email: users.email }).from(users).where(eq(users.id, input.request.sentBy)).limit(1);
    if (!sender) return;
    const link = `${input.origin}${signableHref(input.request.kind, input.request.projectId, input.request.targetId)}`;
    await sendEmail({
      kind: "signing_outcome_notice",
      studioId: input.request.studioId,
      related: { type: "signature_request", id: input.request.id },
      to: sender.email,
      ...signingOutcomeEmail({ signerName: input.signerName, outcome: input.outcome, title: input.request.title, reason: input.reason, link }),
    });
  } catch (error) {
    console.error("Signature notice failed", safeError(error));
  }
}
