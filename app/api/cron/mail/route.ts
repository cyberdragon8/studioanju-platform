import { cronAuthorised } from "@/lib/security/cron-auth";
import { and, eq, gt, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { mailMessages, mailPreferences, mailThreads, memberships, messagePreferences, projects, studios, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { mailDigestEmail } from "@/lib/email/templates";
import { todayIn } from "@/lib/inbox/group";
import { deliverMessage } from "@/lib/mail/send";
import { safeError } from "@/lib/log/safe-error";

export const maxDuration = 300;

// Runs every ten minutes: sends scheduled mail that is due, brings conversations waiting on a follow up back to
// Needs Reply, and once a day sends the daily digest to people who asked for it. The digest has counts only,
// never what the emails say.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  // 1. Scheduled mail.
  const due = await db
    .select({ id: mailMessages.id, studioId: mailMessages.studioId })
    .from(mailMessages)
    .where(and(eq(mailMessages.deliveryStatus, "scheduled"), lte(mailMessages.scheduledFor, sql`now()`)))
    .limit(40);
  let sent = 0;
  for (const message of due) {
    try {
      await deliverMessage(message.studioId, message.id, null);
      sent++;
    } catch (error) {
      console.error("Scheduled email failed", safeError(error));
      await db.update(mailMessages).set({ deliveryStatus: "failed", deliveryDetail: "It could not be sent at the scheduled time. Open it to try again.", updatedAt: new Date() }).where(eq(mailMessages.id, message.id));
    }
  }

  // 2. Follow ups that are due.
  const followed = await db
    .update(mailThreads)
    .set({ status: "needs_reply", followUpAt: null, updatedAt: new Date() })
    .where(and(isNotNull(mailThreads.followUpAt), lte(mailThreads.followUpAt, sql`now()`), eq(mailThreads.status, "waiting")))
    .returning({ id: mailThreads.id });

  // 3. The daily digest, from 7am Brisbane time, once a day.
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-AU", { hour: "numeric", hourCycle: "h23", timeZone: "Australia/Brisbane" }).format(now));
  let digests = 0;
  if (hour >= 7) {
    const startOfToday = new Date(`${todayIn(now)}T00:00:00+10:00`);
    // Everyone in a studio team who asked for the digest. The choice is read from the one store for all optional
    // messages first, then from the older switch for anyone who has not changed it since. sendEmail checks again.
    const choice = sql<boolean>`coalesce(${messagePreferences.subscribed}, ${mailPreferences.dailyDigest}, false)`;
    const people = await db
      .select({ studioId: memberships.studioId, userId: users.id, lastDigestAt: mailPreferences.lastDigestAt, email: users.email, name: users.name, studioName: studios.name })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .innerJoin(studios, eq(memberships.studioId, studios.id))
      .leftJoin(mailPreferences, and(eq(mailPreferences.studioId, memberships.studioId), eq(mailPreferences.userId, memberships.userId)))
      .leftJoin(messagePreferences, and(eq(messagePreferences.studioId, memberships.studioId), eq(messagePreferences.channel, "email"), eq(messagePreferences.kind, "mail_digest"), sql`${messagePreferences.address} = lower(${users.email})`))
      .where(and(ne(memberships.role, "client"), sql`${choice} = true`, or(isNull(mailPreferences.lastDigestAt), lte(mailPreferences.lastDigestAt, startOfToday))))
      .limit(200);
    for (const person of people) {
      const pref = { studioId: person.studioId, userId: person.userId, lastDigestAt: person.lastDigestAt };
      const since = pref.lastDigestAt ?? new Date(now.getTime() - 86_400_000);
      const counts = await db
        .select({ code: projects.code, name: projects.name, n: sql<number>`count(*)::int` })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
        .leftJoin(projects, eq(mailThreads.projectId, projects.id))
        .where(
          and(
            eq(mailMessages.studioId, pref.studioId),
            eq(mailMessages.direction, "in"),
            gt(mailMessages.createdAt, since),
            or(eq(mailThreads.assignedTo, pref.userId), isNull(mailThreads.assignedTo)),
          ),
        )
        .groupBy(projects.code, projects.name);
      await db
        .insert(mailPreferences)
        .values({ studioId: pref.studioId, userId: pref.userId, lastDigestAt: now })
        .onConflictDoUpdate({ target: [mailPreferences.studioId, mailPreferences.userId], set: { lastDigestAt: now } });
      const total = counts.reduce((sum, c) => sum + c.n, 0);
      if (!total) continue;
      const link = `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}/inbox/email`;
      await sendEmail({
        kind: "mail_digest",
        studioId: pref.studioId,
        to: person.email,
        ...mailDigestEmail({ name: person.name, studioName: person.studioName, projects: counts.map((c) => ({ code: c.code, name: c.name ?? "Needs Sorting", count: c.n })), link }),
      }).catch((error: Error) => console.error("Mail digest failed", safeError(error)));
      digests++;
    }
  }

  return Response.json({ scheduled: due.length, sent, followUps: followed.length, digests });
}
