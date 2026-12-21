"use server";

import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getCurrentSessionId, requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { memberships, passkeys, sessions, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { teamInviteEmail } from "@/lib/email/templates";
import { appOrigin } from "@/lib/presentations/notify";
import { peopleMeta } from "@/lib/team/people";
import { memberNameSchema, teamInviteSchema, teamRoleSchema } from "@/lib/validation/team";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });
const gone = "That person is no longer in your studio.";

// Names and emails kept with an audit entry, so it still reads properly if either person is later deleted.
async function namesFor(ctx: StudioContext, subjectId: string) {
  const [subject] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, subjectId)).limit(1);
  return peopleMeta({ name: ctx.user.name, email: ctx.user.email }, subject ?? null);
}

// The welcome email with a link to sign in. Returns false when it could not be sent.
async function sendInvite(ctx: StudioContext, to: { email: string; name: string }) {
  const link = `${await appOrigin()}/sign-in`;
  try {
    await sendEmail({
      kind: "team_invite",
      studioId: ctx.studio.id,
      triggeredBy: ctx.user.id,
      to: to.email,
      ...teamInviteEmail({ name: to.name, inviterName: ctx.user.name, studioName: ctx.studio.name, link }),
    });
    return true;
  } catch (error) {
    console.error("Team invite email failed", safeError(error));
    return false;
  }
}

// Adds someone to the studio's team. They sign in with an emailed code like everyone else.
export async function inviteTeamMember(input: unknown) {
  const ctx = await requirePermission("studio.manage_team");
  const parsed = teamInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const email = parsed.data.email.toLowerCase();

  let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (user) {
    const theirs = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    if (theirs.some((m) => m.studioId !== ctx.studio.id)) return { ok: false as const, fieldErrors: { email: ["That email already has an account with another studio and cannot be added here yet."] } };
    const here = theirs.find((m) => m.studioId === ctx.studio.id);
    if (here && here.role !== "client") return { ok: false as const, fieldErrors: { email: ["That person is already on your team."] } };
    // A client who joins the team gets the team role. Their project invitations are kept.
    if (here) await db.update(memberships).set({ role: parsed.data.role }).where(eq(memberships.id, here.id));
    else await db.insert(memberships).values({ studioId: ctx.studio.id, userId: user.id, role: parsed.data.role });
  } else {
    [user] = await db.insert(users).values({ id: randomUUID(), email, name: parsed.data.name, emailVerified: true }).returning();
    await db.insert(memberships).values({ studioId: ctx.studio.id, userId: user.id, role: parsed.data.role });
  }
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "team.member_added", targetType: "user", targetId: user.id, meta: { role: parsed.data.role, ...peopleMeta({ name: ctx.user.name, email: ctx.user.email }, { name: user.name, email }) } });
  const emailed = await sendInvite(ctx, { email, name: parsed.data.name });
  return { ok: true as const, emailed };
}

async function adminCount(studioId: string) {
  return (await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.studioId, studioId), eq(memberships.role, "studio_admin")))).length;
}

async function target(studioId: string, membershipId: string) {
  if (!z.uuid().safeParse(membershipId).success) return null;
  const [row] = await db.select().from(memberships).where(and(eq(memberships.studioId, studioId), eq(memberships.id, membershipId), ne(memberships.role, "client"))).limit(1);
  return row ?? null;
}

// Anyone in this studio, team or client, by their user id.
async function person(studioId: string, userId: unknown) {
  if (typeof userId !== "string" || !userId || userId.length > 100) return null;
  const [row] = await db.select().from(memberships).where(and(eq(memberships.studioId, studioId), eq(memberships.userId, userId))).limit(1);
  return row ?? null;
}

// Sends the welcome email again to someone who has not signed in yet.
export async function resendInvite(membershipId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const member = await target(ctx.studio.id, membershipId);
  if (!member) return fail("That person is no longer on the team.");
  const [user] = await db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, member.userId)).limit(1);
  if (!user) return fail("That person is no longer on the team.");
  if (!(await sendInvite(ctx, user))) return fail("The email could not be sent. Let them know they can sign in with their email address.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "team.invite_resent", targetType: "user", targetId: member.userId, meta: peopleMeta({ name: ctx.user.name, email: ctx.user.email }, user) });
  return { ok: true as const };
}

export async function changeTeamRole(membershipId: string, roleInput: unknown) {
  const ctx = await requirePermission("studio.manage_team");
  const role = teamRoleSchema.safeParse(roleInput);
  const member = await target(ctx.studio.id, membershipId);
  if (!role.success || !member) return fail("That person is no longer on the team.");
  if (member.role === role.data) return { ok: true as const };
  if (member.userId === ctx.user.id) return fail("You cannot change your own role. Ask another studio admin.");
  // A studio must always have someone who can manage it.
  if (member.role === "studio_admin" && (await adminCount(ctx.studio.id)) <= 1) return fail("A studio needs at least one studio admin.");
  await db.update(memberships).set({ role: role.data }).where(eq(memberships.id, member.id));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "team.role_changed", targetType: "user", targetId: member.userId, meta: { from: member.role, to: role.data, ...(await namesFor(ctx, member.userId)) } });
  return { ok: true as const };
}

export async function removeTeamMember(membershipId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const member = await target(ctx.studio.id, membershipId);
  if (!member) return fail("That person is no longer on the team.");
  if (member.userId === ctx.user.id) return fail("You cannot remove yourself. Ask another studio admin.");
  if (member.role === "studio_admin" && (await adminCount(ctx.studio.id)) <= 1) return fail("A studio needs at least one studio admin.");
  const names = await namesFor(ctx, member.userId);
  await db.delete(memberships).where(eq(memberships.id, member.id));
  // Sign them out everywhere straight away.
  await db.delete(sessions).where(eq(sessions.userId, member.userId));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "team.member_removed", targetType: "user", targetId: member.userId, meta: { role: member.role, ...names } });
  return { ok: true as const };
}

export async function renameMember(userId: string, nameInput: unknown) {
  const ctx = await requirePermission("studio.manage_team");
  const name = memberNameSchema.safeParse(nameInput);
  if (!name.success) return fail(name.error.issues[0]?.message ?? "Enter their name");
  const member = await person(ctx.studio.id, userId);
  if (!member) return fail(gone);
  await db.update(users).set({ name: name.data, updatedAt: new Date() }).where(eq(users.id, member.userId));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "team.name_changed", targetType: "user", targetId: member.userId, meta: await namesFor(ctx, member.userId) });
  return { ok: true as const };
}

// Ends one signed-in device. The device you are using now cannot be signed out from here.
export async function signOutMemberSession(userId: string, sessionId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const member = await person(ctx.studio.id, userId);
  if (!member || typeof sessionId !== "string") return fail(gone);
  if (sessionId === (await getCurrentSessionId())) return fail("That is the device you are using now. Use Sign Out in the menu instead.");
  const removed = await db.delete(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, member.userId))).returning({ id: sessions.id });
  if (!removed.length) return fail("That device has already been signed out.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "security.session_revoked", targetType: "user", targetId: member.userId, meta: await namesFor(ctx, member.userId) });
  return { ok: true as const };
}

// Ends every signed-in device for a person. For your own account, every device except this one.
export async function signOutMemberEverywhere(userId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const member = await person(ctx.studio.id, userId);
  if (!member) return fail(gone);
  const current = await getCurrentSessionId();
  const mine = member.userId === ctx.user.id;
  const removed = await db
    .delete(sessions)
    .where(mine && current ? and(eq(sessions.userId, member.userId), ne(sessions.id, current)) : eq(sessions.userId, member.userId))
    .returning({ id: sessions.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "security.sessions_revoked", targetType: "user", targetId: member.userId, meta: { count: removed.length, ...(await namesFor(ctx, member.userId)) } });
  return { ok: true as const, count: removed.length };
}

// Removes a lost or unwanted passkey from someone's account. Their email code always still works.
export async function removeMemberPasskey(userId: string, passkeyId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const member = await person(ctx.studio.id, userId);
  if (!member || typeof passkeyId !== "string") return fail(gone);
  const removed = await db.delete(passkeys).where(and(eq(passkeys.id, passkeyId), eq(passkeys.userId, member.userId))).returning({ id: passkeys.id, name: passkeys.name });
  if (!removed.length) return fail("That passkey has already been removed.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "security.passkey_removed", targetType: "user", targetId: member.userId, meta: { name: removed[0].name, ...(await namesFor(ctx, member.userId)) } });
  return { ok: true as const };
}
