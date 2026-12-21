import { APIError, createAuthMiddleware } from "better-auth/api";

// Limits on sign in codes, counted per email address wherever the requests come from.
//
// Better Auth stores a new code, with a fresh count of wrong tries, before the email is sent. A limit inside the
// email step therefore still lets new codes be made, and each new code would bring more tries. These limits run
// before Better Auth does anything, so past them no code is made and no code is checked.
//
// The answer past a limit is the same for every address, whether or not it has an account, so the limit gives
// nothing away about who has one.

export const OTP_SEND_PATH = "/email-otp/send-verification-otp";
export const OTP_VERIFY_PATH = "/sign-in/email-otp";

/** At most five codes sent to one address in fifteen minutes. */
export const OTP_SEND_LIMIT = { max: 5, windowSeconds: 15 * 60 } as const;
/** At most ten codes tried for one address in an hour, right or wrong. */
export const OTP_VERIFY_LIMIT = { max: 10, windowSeconds: 60 * 60 } as const;

export type AllowRequest = (key: string, max: number, windowSeconds: number) => Promise<boolean>;

/** What to do with a request: let it through, answer as if a code was sent, or refuse it as too many. */
export type OtpLimitVerdict = "allow" | "quiet" | "refuse";

/** The address a request is about, in the form Better Auth itself uses, or null when there is none to count. */
export function otpAddress(body: unknown): string | null {
  const email = (body as { email?: unknown } | null | undefined)?.email;
  if (typeof email !== "string") return null;
  const address = email.trim().toLowerCase();
  return address && address.length <= 320 ? address : null;
}

export async function otpLimit(path: string | undefined, body: unknown, allow: AllowRequest): Promise<OtpLimitVerdict> {
  if (path !== OTP_SEND_PATH && path !== OTP_VERIFY_PATH) return "allow";
  const address = otpAddress(body);
  // Better Auth turns a request with no usable address away on its own.
  if (!address) return "allow";
  if (path === OTP_SEND_PATH) {
    return (await allow(`otp-send:${address}`, OTP_SEND_LIMIT.max, OTP_SEND_LIMIT.windowSeconds)) ? "allow" : "quiet";
  }
  return (await allow(`otp-verify:${address}`, OTP_VERIFY_LIMIT.max, OTP_VERIFY_LIMIT.windowSeconds)) ? "allow" : "refuse";
}

/**
 * The Better Auth before hook. Past the sending limit it answers exactly as a sent code does; past the trying limit
 * it refuses with 429, which the sign in page already explains.
 */
export function otpLimitHook(allow: AllowRequest) {
  return createAuthMiddleware(async (ctx) => {
    const verdict = await otpLimit(ctx.path, ctx.body, allow);
    if (verdict === "quiet") return ctx.json({ success: true });
    if (verdict === "refuse") throw new APIError("TOO_MANY_REQUESTS", { message: "Too many attempts. Wait, then send a new code." });
  });
}
