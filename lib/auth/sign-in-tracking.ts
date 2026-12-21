import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { memberships, signInEvents, users } from "@/lib/db/schema";
import { peopleMeta } from "@/lib/team/people";
import { geoFromHeaders, ipFromHeaders, parseUserAgent } from "./device";
import { safeError } from "@/lib/log/safe-error";

type HeaderSource = { get(name: string): string | null } | null | undefined;
export type SignInMethod = "email_code" | "passkey" | "other";

/** Which way in a Better Auth route stands for. */
export function methodForPath(path: string | null | undefined): SignInMethod {
  if (!path) return "other";
  if (path.includes("passkey")) return "passkey";
  if (path.includes("email-otp")) return "email_code";
  return "other";
}

async function studioFor(userId: string) {
  const [row] = await db.select({ studioId: memberships.studioId }).from(memberships).where(eq(memberships.userId, userId)).orderBy(asc(memberships.createdAt)).limit(1);
  return row?.studioId ?? null;
}

/**
 * Records one sign in, or one failed attempt. Never throws: a problem here must not stop anyone signing in.
 */
export async function recordSignIn(input: {
  userId: string;
  sessionId?: string | null;
  method: SignInMethod;
  success: boolean;
  headers: HeaderSource;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  try {
    const userAgent = input.userAgent ?? input.headers?.get("user-agent") ?? null;
    const agent = parseUserAgent(userAgent);
    const geo = geoFromHeaders(input.headers);
    await db.insert(signInEvents).values({
      userId: input.userId,
      studioId: await studioFor(input.userId),
      sessionId: input.sessionId ?? null,
      method: input.method,
      success: input.success,
      ipAddress: input.ipAddress || ipFromHeaders(input.headers),
      city: geo.city,
      region: geo.region,
      country: geo.country,
      userAgent: userAgent?.slice(0, 512) ?? null,
      browser: agent.browser,
      os: agent.os,
      deviceType: agent.deviceType,
    });
  } catch (error) {
    console.error("Sign in record failed", safeError(error));
  }
}

/** A wrong or expired code for a real account. Unknown addresses are not recorded. */
export async function recordFailedCode(email: string | null | undefined, headers: HeaderSource) {
  if (!email) return;
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
    if (user) await recordSignIn({ userId: user.id, method: "email_code", success: false, headers });
  } catch (error) {
    console.error("Failed sign in record failed", safeError(error));
  }
}

/** Notes a passkey change in the studio's activity. Never throws. */
export async function auditPasskey(userId: string, action: "security.passkey_added" | "security.passkey_removed", meta?: Record<string, unknown>) {
  try {
    // The person's name and email are kept with the entry, so it still reads properly if they are later deleted.
    const [person] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
    await audit({ studioId: await studioFor(userId), userId, action, targetType: "user", targetId: userId, meta: { ...meta, ...peopleMeta(person, person) } });
  } catch (error) {
    console.error("Passkey audit failed", safeError(error));
  }
}
