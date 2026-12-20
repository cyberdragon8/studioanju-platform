"use server";

import { getContext } from "@/lib/auth/session";
import { audit } from "@/lib/db/audit";
import { endAllSessions, findStudioClient, removeAllPasskeys, removeStudioAccess } from "@/lib/portal/logins";
import { canManageClientLogins } from "@/lib/portal/status";
import { peopleMeta } from "@/lib/team/people";

// A studio admin's changes to a client's sign in, from a project's Portal page or Settings, Team, Clients. Each one
// checks the person asking is a studio admin and the person changed is a client of the same studio, and each is
// written to the studio's activity.

const fail = (formError: string) => ({ ok: false as const, formError });

async function clientScope(userId: unknown) {
  const ctx = await getContext();
  if (!ctx || !canManageClientLogins({ platformRole: ctx.user.platformRole, role: ctx.role })) return { ok: false, error: "Only a studio admin can change how a client signs in." } as const;
  if (typeof userId !== "string" || !userId || userId.length > 100) return { ok: false, error: "That client is no longer in your studio." } as const;
  const client = await findStudioClient(ctx.studio.id, userId);
  if (!client) return { ok: false, error: "That client is no longer in your studio." } as const;
  return { ok: true, ctx, client, meta: { client: true, ...peopleMeta({ name: ctx.user.name, email: ctx.user.email }, { name: client.name, email: client.email }) } } as const;
}

/** Ends every signed in device for a client. They can sign in again with an email code if they still have access. */
export async function signOutClientEverywhere(userId: string) {
  const s = await clientScope(userId);
  if (!s.ok) return fail(s.error);
  const count = await endAllSessions(s.client.userId);
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "security.sessions_revoked", targetType: "user", targetId: s.client.userId, meta: { count, ...s.meta } });
  return { ok: true as const, count };
}

/** Removes every passkey from a client's account, for a lost phone say. Their email code still works. */
export async function removeClientPasskeys(userId: string) {
  const s = await clientScope(userId);
  if (!s.ok) return fail(s.error);
  const count = await removeAllPasskeys(s.client.userId);
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "security.passkeys_removed", targetType: "user", targetId: s.client.userId, meta: { count, ...s.meta } });
  return { ok: true as const, count };
}

/** Takes away a client's access to every project and signs them out everywhere. Comments and signatures are kept. */
export async function removeAllClientAccess(userId: string) {
  const s = await clientScope(userId);
  if (!s.ok) return fail(s.error);
  const removed = await removeStudioAccess(s.ctx.studio.id, s.client.userId);
  const count = await endAllSessions(s.client.userId);
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "team.client_access_removed", targetType: "user", targetId: s.client.userId, meta: { projects: removed.map((p) => p.name), sessions: count, ...s.meta } });
  for (const p of removed) await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "project.client_removed", targetType: "project", targetId: p.id, meta: { clientUserId: s.client.userId, ...s.meta } });
  return { ok: true as const, projects: removed.length };
}
