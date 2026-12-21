"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { isEmailAddress } from "@/lib/validation/common";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { projects, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { portalInviteEmail } from "@/lib/email/templates";
import { emailPortalWelcome, invitePreviewFor } from "@/lib/portal/access";
import { projectAccessFor } from "@/lib/portal/logins";
import { canGiveProjectAccess } from "@/lib/portal/status";
import { appOrigin } from "@/lib/presentations/notify";
import { safeError } from "@/lib/log/safe-error";

// The Portal page's email actions: the live preview of the invite, Send Me a Test and Resend Invite. For anyone
// who runs projects. Signing a client out and removing passkeys are for studio admins, in settings/team/client-actions.

const fail = (formError: string) => ({ ok: false as const, formError });
const notAllowed = "You do not have permission to manage portal access.";

// Who is asking and the project they are asking about, both checked against the studio.
async function projectScope(projectId: unknown) {
  const ctx = await getContext();
  if (!ctx || !canGiveProjectAccess({ platformRole: ctx.user.platformRole, role: ctx.role })) return { ok: false, error: notAllowed } as const;
  if (typeof projectId !== "string" || !z.uuid().safeParse(projectId).success) return { ok: false, error: "That project no longer exists." } as const;
  const [project] = await db.select({ id: projects.id, name: projects.name }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1);
  return project ? ({ ok: true, ctx, project } as const) : ({ ok: false, error: "That project no longer exists." } as const);
}

const cleanName = (name: unknown) => (typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 120) : "");

/** The invite email for the name being typed, exactly as it would be sent. Nothing is sent. */
export async function previewPortalInvite(projectId: string, name: string) {
  const s = await projectScope(projectId);
  if (!s.ok) return fail(s.error);
  return { ok: true as const, preview: await invitePreviewFor(s.ctx.studio, [s.project.name], cleanName(name)) };
}

/** Sends the invite, as the client would get it, to the person signed in. Never to anyone else. */
export async function sendPortalInviteTest(projectId: string, name: string) {
  const s = await projectScope(projectId);
  if (!s.ok) return fail(s.error);
  const { ctx, project } = s;
  const built = portalInviteEmail({ name: cleanName(name), studioName: ctx.studio.name, projectNames: [project.name], link: `${await appOrigin()}/sign-in` });
  try {
    await sendEmail({ kind: "portal_invite", studioId: ctx.studio.id, to: ctx.user.email, fromName: ctx.studio.name, triggeredBy: ctx.user.id, reason: "You are receiving this test because you asked to see the email your client gets.", ...built });
  } catch (error) {
    console.error("Portal invite test failed", safeError(error));
    return fail("The test could not be sent just now. Try again in a moment.");
  }
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "portal.invite_test_sent", targetType: "project", targetId: project.id, meta: { to: ctx.user.email } });
  return { ok: true as const, to: ctx.user.email };
}

/** Emails someone with access to this project how to sign in again. */
export async function resendProjectInvite(projectId: string, userId: string) {
  const s = await projectScope(projectId);
  if (!s.ok) return fail(s.error);
  const { ctx, project } = s;
  const person = typeof userId === "string" && userId && userId.length <= 100 ? await projectAccessFor(ctx.studio.id, project.id, userId) : null;
  if (!person) return fail("That person no longer has access to this project.");
  const sent = await emailPortalWelcome({ studioId: ctx.studio.id, to: person.email, name: person.name, studioName: ctx.studio.name, projectNames: person.projectNames });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "client.portal_invite_sent", targetType: "project", targetId: project.id, meta: { to: person.email, clientUserId: userId } });
  return sent ? { ok: true as const } : fail("The email could not be sent just now. Try again in a moment.");
}

/** Emails someone just given access how to sign in. Called straight after Send Invite. */
export async function welcomeToProject(projectId: string, email: string) {
  const s = await projectScope(projectId);
  if (!s.ok) return fail(s.error);
  if (typeof email !== "string" || !isEmailAddress(email)) return fail("That person no longer has access to this project.");
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  const person = user ? await projectAccessFor(s.ctx.studio.id, s.project.id, user.id) : null;
  if (!person) return fail("That person no longer has access to this project.");
  const sent = await emailPortalWelcome({ studioId: s.ctx.studio.id, to: person.email, name: person.name, studioName: s.ctx.studio.name, projectNames: person.projectNames });
  return sent ? { ok: true as const } : fail("The email could not be sent just now. Use Resend Invite.");
}
