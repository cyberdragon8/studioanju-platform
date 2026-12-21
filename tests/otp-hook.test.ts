import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { emailOTP } from "better-auth/plugins";
import { describe, expect, it } from "vitest";
import { otpLimitHook } from "@/lib/auth/otp-limits";

// The same wiring as lib/auth/index.ts, on an in-memory store, to check the limits inside Better Auth itself.
function makeAuth() {
  const sent: { email: string; otp: string }[] = [];
  const counts = new Map<string, number>();
  const allow = async (key: string, max: number) => {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next <= max;
  };
  const db: Record<string, Record<string, unknown>[]> = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "test-secret-that-is-long-enough-for-better-auth-0123456789",
    database: memoryAdapter(db),
    rateLimit: { enabled: false },
    hooks: { before: otpLimitHook(allow) },
    plugins: [
      emailOTP({
        disableSignUp: true,
        otpLength: 6,
        expiresIn: 600,
        allowedAttempts: 5,
        storeOTP: "encrypted",
        resendStrategy: "reuse",
        async sendVerificationOTP({ email, otp }) {
          sent.push({ email, otp });
        },
      }),
    ],
  });
  return { auth, sent, db };
}

const post = (auth: ReturnType<typeof makeAuth>["auth"], path: string, body: unknown) =>
  auth.handler(new Request(`http://localhost:3000/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify(body) }));

describe("sign in code limits inside Better Auth", () => {
  it("answers the same past the sending limit, for an address with an account and one without", async () => {
    const { auth, sent, db } = makeAuth();
    db.user.push({ id: "user-1", email: "member@example.com", name: "Member", emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    const answers: { status: number; body: string }[] = [];
    for (const email of ["member@example.com", "nobody@example.com"]) {
      for (let i = 0; i < 6; i++) {
        const response = await post(auth, "/email-otp/send-verification-otp", { email, type: "sign-in" });
        answers.push({ status: response.status, body: await response.text() });
      }
    }
    expect(new Set(answers.map((a) => `${a.status} ${a.body}`))).toEqual(new Set(['200 {"success":true}']));
    // Five sends reached the member. Asking again within the window resent the same code, not a fresh one.
    expect(sent.filter((s) => s.email === "member@example.com")).toHaveLength(5);
    expect(new Set(sent.map((s) => s.otp)).size).toBe(1);
    expect(sent.some((s) => s.email === "nobody@example.com")).toBe(false);
  });

  it("refuses code tries past the limit with 429, even with the right code", async () => {
    const { auth, sent, db } = makeAuth();
    db.user.push({ id: "user-1", email: "member@example.com", name: "Member", emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await post(auth, "/email-otp/send-verification-otp", { email: "member@example.com", type: "sign-in" });
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await post(auth, "/sign-in/email-otp", { email: "member@example.com", otp: "000000" === sent[0].otp ? "111111" : "000000" })).status);
    expect(statuses.every((s) => s === 400 || s === 403)).toBe(true);
    const last = await post(auth, "/sign-in/email-otp", { email: "member@example.com", otp: sent[0].otp });
    expect(last.status).toBe(429);
  });

  it("keeps the count of wrong tries when a code is asked for again", async () => {
    const { auth, sent, db } = makeAuth();
    db.user.push({ id: "user-1", email: "member@example.com", name: "Member", emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await post(auth, "/email-otp/send-verification-otp", { email: "member@example.com", type: "sign-in" });
    const wrong = sent[0].otp === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) await post(auth, "/sign-in/email-otp", { email: "member@example.com", otp: wrong });
    await post(auth, "/email-otp/send-verification-otp", { email: "member@example.com", type: "sign-in" });
    expect(sent[1].otp).toBe(sent[0].otp);
    const stored = db.verification.find((v) => String(v.identifier).includes("member@example.com"));
    expect(String(stored?.value).endsWith(":3")).toBe(true);
  });
});
