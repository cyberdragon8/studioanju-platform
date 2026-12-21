import { cronAuthorised } from "@/lib/security/cron-auth";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { presentationDecisions, presentations, signInEvents, studios } from "@/lib/db/schema";
import { purgeOldEmailLog } from "@/lib/email/log";
import { notifyClients } from "@/lib/presentations/notify";
import { clearOldRateLimits } from "@/lib/security/rate-limit";
import { signInRetentionCutoff } from "@/lib/team/rules";
import { safeError } from "@/lib/log/safe-error";

// Runs daily. Sends one reminder for a presentation that was published three or more days ago and has no decisions yet.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  // Housekeeping that needs a daily run and nothing more.
  await clearOldRateLimits().catch((error) => console.error("Clearing old rate limit counters failed", safeError(error)));
  // Sign-in records are kept for 12 months, as the privacy policy says, then deleted.
  await db
    .delete(signInEvents)
    .where(lt(signInEvents.at, signInRetentionCutoff()))
    .catch((error) => console.error("Clearing old sign-in records failed", safeError(error)));
  // The Email Log is kept for 12 months, as the privacy policy says, then deleted.
  await purgeOldEmailLog().catch((error) => console.error("Clearing old email log entries failed", safeError(error)));

  const due = await db
    .select({ presentation: presentations, studioName: studios.name })
    .from(presentations)
    .innerJoin(studios, eq(presentations.studioId, studios.id))
    .where(
      and(
        eq(presentations.status, "published"),
        isNull(presentations.reminderSentAt),
        lt(presentations.publishedAt, sql`now() - interval '3 days'`),
        sql`not exists (select 1 from ${presentationDecisions} d where d.presentation_id = ${presentations.id})`,
      ),
    )
    .limit(50);

  const origin = `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
  let sent = 0;
  for (const { presentation, studioName } of due) {
    await db.update(presentations).set({ reminderSentAt: new Date() }).where(eq(presentations.id, presentation.id));
    sent += await notifyClients({ studioId: presentation.studioId, studioName, projectId: presentation.projectId, presentationTitle: presentation.title, origin, reminder: true });
  }
  return Response.json({ presentations: due.length, sent });
}
