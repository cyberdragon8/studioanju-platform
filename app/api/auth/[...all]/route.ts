import { toNextJsHandler } from "better-auth/next-js";
import { checkBotId } from "botid/server";
import { auth } from "@/lib/auth";
import { safeError } from "@/lib/log/safe-error";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;

// Asking for a sign in code sends an email, so it is the route automated traffic would target. The check
// only blocks when BOTID_ENFORCE is set to 1. Until then it records what it would have blocked, so it can
// be watched on a preview before it is trusted with real sign ins.
export async function POST(request: Request) {
  if (new URL(request.url).pathname.endsWith("/email-otp/send-verification-otp") && process.env.VERCEL) {
    try {
      const verdict = await checkBotId();
      if (verdict.isBot) {
        console.warn("Sign in code request flagged as automated", { enforced: process.env.BOTID_ENFORCE === "1" });
        if (process.env.BOTID_ENFORCE === "1") return Response.json({ message: "This request could not be verified." }, { status: 403 });
      }
    } catch (error) {
      // A failure of the check itself never stops someone signing in.
      console.error("Bot check failed", safeError(error));
    }
  }
  return handlers.POST(request);
}
