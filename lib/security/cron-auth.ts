import { createHash, timingSafeEqual } from "node:crypto";

// Equal strings, compared in a time that does not depend on how much of them matches.
export function sameSecret(given: string | null | undefined, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  // timingSafeEqual needs equal lengths. A wrong length is compared against itself as hashes, so it takes
  // about as long as a right one, and then refused.
  if (a.length !== b.length) {
    timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(a).digest());
    return false;
  }
  return timingSafeEqual(a, b);
}

// Scheduled jobs are called by Vercel Cron with the shared secret as a bearer token. No secret set means no job runs.
export function cronAuthorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return sameSecret(request.headers.get("authorization"), `Bearer ${secret}`);
}
