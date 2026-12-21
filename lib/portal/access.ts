import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { appOrigin } from "@/lib/presentations/notify";
import { platformFrom, sendEmail } from "@/lib/email";
import { studioIdentity } from "@/lib/email/identity";
import { portalInviteEmail } from "@/lib/email/templates";
import { buildInvitePreview, type InvitePreview } from "./invite-preview";
import { recordConsent } from "@/lib/email/preferences";
import { memberships, users } from "@/lib/db/schema";
import { safeError } from "@/lib/log/safe-error";

// Client portal access: who a client sign in belongs to, and the email that tells someone their portal is ready.

export type ClientUserPlan =
  | { ok: true; userId: string; newUser: { id: string; email: string; name: string } | null; needsMembership: boolean }
  | { ok: false; reason: "other_studio" | "team_member" };

// Works out the sign in for a client, without changing anything: their existing account, or a new one to make.
// An email that belongs to another studio, or to someone on this studio's team, cannot be given client access.
export async function planClientUser(studioId: string, person: { name: string; email: string }, newId: string): Promise<ClientUserPlan> {
  const email = person.email.trim().toLowerCase();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (!user) return { ok: true, userId: newId, newUser: { id: newId, email, name: person.name.trim() || email }, needsMembership: true };
  const theirs = await db.select({ studioId: memberships.studioId, role: memberships.role }).from(memberships).where(eq(memberships.userId, user.id));
  if (theirs.some((m) => m.studioId !== studioId)) return { ok: false, reason: "other_studio" };
  if (theirs.some((m) => m.role !== "client")) return { ok: false, reason: "team_member" };
  return { ok: true, userId: user.id, newUser: null, needsMembership: theirs.length === 0 };
}

// Tells someone they can now sign in to see their project. A failed email never undoes the action that sent it.
export async function emailPortalWelcome(input: { studioId: string; to: string; name: string; studioName: string; projectNames: string[]; origin?: string; signed?: boolean }): Promise<boolean> {
  const link = `${input.origin ?? (await appOrigin())}/sign-in`;
  // An invited client gets service messages, and reminders about their own project until they turn them off.
  await recordConsent({ studioId: input.studioId, address: input.to, source: "invited_client", detail: "Invited to the client portal." }).catch((error: Error) => console.error("Recording where consent came from failed", safeError(error)));
  try {
    await sendEmail({
      kind: "portal_invite",
      studioId: input.studioId,
      to: input.to,
      fromName: input.studioName,
      ...portalInviteEmail({ name: input.name, studioName: input.studioName, projectNames: input.projectNames, link, signed: input.signed }),
    });
    return true;
  } catch (error) {
    console.error("Portal welcome email failed", safeError(error));
    return false;
  }
}

// The portal invite as one person would get it, for the Portal page's live preview. Pictures load from this app.
export async function invitePreviewFor(studio: { id: string; name: string }, projectNames: string[], name: string, origin?: string): Promise<InvitePreview> {
  const found = await studioIdentity(studio.id).catch(() => null);
  return buildInvitePreview({
    name,
    studioName: found?.studioName ?? studio.name,
    projectNames,
    origin: origin ?? (await appOrigin()),
    identity: found?.identity ?? { name: studio.name },
    platformFrom,
    localAssets: true,
  });
}
