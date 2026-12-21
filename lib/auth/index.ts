import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { emailOTP } from "better-auth/plugins";
import { db } from "@/lib/db";
import { eq } from "drizzle-orm";
import { accounts, passkeys, rateLimits, sessions, users, verifications } from "@/lib/db/schema";
import { sendPasskeyAdded } from "@/lib/email/passkey-added";
import { sendSignInCode } from "@/lib/email/sign-in-code";
import { allowRequest } from "@/lib/security/rate-limit";
import { hasActiveAccess } from "./access";
import { otpLimitHook } from "./otp-limits";
import { auditPasskey, methodForPath, recordFailedCode, recordSignIn } from "./sign-in-tracking";
import { safeError } from "@/lib/log/safe-error";

function baseUrl() {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au";

export const auth = betterAuth({
  baseURL: baseUrl(),
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [
    `https://app.${rootDomain}`,
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    ...(process.env.VERCEL_BRANCH_URL ? [`https://${process.env.VERCEL_BRANCH_URL}`] : []),
    ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`] : []),
  ],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: users, session: sessions, account: accounts, verification: verifications, rateLimit: rateLimits, passkey: passkeys },
  }),
  user: {
    additionalFields: {
      platformRole: { type: "string", required: false, input: false },
    },
  },
  // The session is also kept in a short-lived signed cookie, so most page loads skip the session lookup in the
  // database. getContext still checks the session row in the same query as the studio, so a device signed out
  // elsewhere is turned away on its next page. The app refreshes the cookie in the background (SessionKeepAlive).
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24, cookieCache: { enabled: true, maxAge: 5 * 60 } },
  // Every new session is a sign in. It is recorded with the way in, the device and the approximate place, for the
  // Team pages and each person's own Security page. Recording never blocks a sign in.
  // Sending the code happens after the response, so a real address and an unknown one answer in the same time
  // and the timing gives nothing away.
  advanced: { backgroundTasks: { handler: (task) => after(task) } },
  databaseHooks: {
    session: {
      create: {
        // No session for someone who no longer has access to any studio or project, whichever way they sign in.
        async before(session) {
          if (!(await hasActiveAccess({ userId: session.userId }))) return false;
        },
        async after(session, context) {
          const headers = context?.headers ?? context?.request?.headers ?? null;
          await recordSignIn({
            userId: session.userId,
            sessionId: session.id,
            method: methodForPath(context?.path),
            success: true,
            headers,
            ipAddress: session.ipAddress,
            userAgent: session.userAgent,
          });
        },
      },
    },
  },
  hooks: {
    // Per address limits on sending and trying sign in codes (see otp-limits.ts). Past the sending limit the answer
    // looks the same as a code being sent, for every address. Past the trying limit every address is told to wait.
    before: otpLimitHook(allowRequest),
    after: createAuthMiddleware(async (ctx) => {
      try {
        // A wrong or expired code for a real account.
        if (ctx.path === "/sign-in/email-otp" && isAPIError(ctx.context.returned)) {
          await recordFailedCode((ctx.body as { email?: string } | undefined)?.email, ctx.headers ?? ctx.request?.headers);
        }
        // Someone removed one of their own passkeys from Settings > Security.
        if (ctx.path === "/passkey/delete-passkey" && !isAPIError(ctx.context.returned) && ctx.context.session?.user.id) {
          await auditPasskey(ctx.context.session.user.id, "security.passkey_removed");
        }
      } catch (error) {
        console.error("Auth after hook failed", safeError(error));
      }
    }),
  },
  // Counted in the database, because each request may reach a different server instance. Per address.
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    storage: "database",
    window: 60,
    max: 30,
    customRules: {
      "/email-otp/send-verification-otp": { window: 300, max: 6 },
      "/sign-in/email-otp": { window: 300, max: 12 },
      "/passkey/verify-authentication": { window: 300, max: 20 },
      "/passkey/generate-register-options": { window: 300, max: 10 },
    },
  },
  plugins: [
    emailOTP({
      // Accounts are created by invitation only.
      disableSignUp: true,
      otpLength: 6,
      expiresIn: 600,
      allowedAttempts: 5,
      // Kept encrypted with the auth secret rather than hashed, so asking again sends the same code with its count
      // of wrong tries kept, instead of a fresh code with fresh tries. A code still lasts ten minutes.
      storeOTP: "encrypted",
      resendStrategy: "reuse",
      async sendVerificationOTP({ email, otp, type }) {
        if (type !== "sign-in") return;
        // Codes go only to people with current access. Everyone else gets the same answer and no email.
        if (!(await hasActiveAccess({ email }))) return;
        // How many codes one address can be sent is limited before this runs, in the before hook above.
        await sendSignInCode(email, otp);
      },
    }),
    // Passkeys are an extra way in for people who already have an account. One can only be added by someone
    // who is signed in, so accounts stay by invitation only, and the email code always remains as a way in.
    passkey({
      // A passkey is tied to the site address it was made on. Set PASSKEY_RP_ID if the address people use
      // is not the one in BETTER_AUTH_URL.
      rpID: process.env.PASSKEY_RP_ID || new URL(baseUrl()).hostname,
      rpName: "Studio Anju",
      registration: {
        // The person is told by email whenever a passkey is added, so one added by someone else is noticed.
        async afterVerification({ user }) {
          try {
            const [owner] = await db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, user.id)).limit(1);
            if (owner) await sendPasskeyAdded(owner.email, owner.name);
            await auditPasskey(user.id, "security.passkey_added");
          } catch (error) {
            console.error("Passkey notice failed", safeError(error));
          }
        },
      },
    }),
    nextCookies(),
  ],
});
