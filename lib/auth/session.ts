import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { memberships, sessions, studios, users } from "@/lib/db/schema";
import { auth } from "./index";
import { can, type Action, type StudioRole } from "./permissions";

export type StudioContext = {
  user: { id: string; name: string; email: string; platformRole: string | null };
  studio: { id: string; name: string; slug: string };
  role: StudioRole;
};

// The Better Auth session for this request. Usually read from the signed session cookie cache, so most requests
// skip the database here. One lookup per request.
const getAuthSession = cache(async () => auth.api.getSession({ headers: await headers() }));

// The signed-in user with their studio and role, or null. One lookup per request.
// The session cookie cache can be a few minutes old, so this one query also checks that the session row still
// exists and has not expired, and reads the person's name and platform role fresh. Signing a device out, removing
// someone from the team or changing their role therefore applies on the very next page, as it did before.
export const getContext = cache(async (): Promise<StudioContext | null> => {
  const session = await getAuthSession();
  if (!session) return null;

  const rows = await db
    .select({
      role: memberships.role,
      studio: { id: studios.id, name: studios.name, slug: studios.slug },
      user: { id: users.id, name: users.name, email: users.email, platformRole: users.platformRole },
    })
    .from(memberships)
    .innerJoin(studios, eq(memberships.studioId, studios.id))
    .innerJoin(users, eq(memberships.userId, users.id))
    .innerJoin(sessions, and(eq(sessions.id, session.session.id), eq(sessions.userId, memberships.userId), gt(sessions.expiresAt, new Date())))
    .where(eq(memberships.userId, session.user.id))
    .orderBy(memberships.createdAt)
    .limit(1);
  const membership = rows[0];
  if (!membership) return null;

  return {
    user: { id: membership.user.id, name: membership.user.name, email: membership.user.email, platformRole: membership.user.platformRole ?? null },
    studio: membership.studio,
    role: membership.role,
  };
});

export async function requireContext(): Promise<StudioContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/sign-in");
  return ctx;
}

export async function requirePermission(action: Action): Promise<StudioContext> {
  const ctx = await requireContext();
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, action)) redirect("/dashboard");
  return ctx;
}

// The id of the session this request is signed in with, so lists of devices can mark "This Device".
export const getCurrentSessionId = cache(async (): Promise<string | null> => {
  return (await getAuthSession())?.session.id ?? null;
});
