import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { writeWeeklySummary } from "@/lib/ai/weekly-summary";
import { db } from "@/lib/db";
import { memberships, projects, studios, users, weeklySummaries, weeklySummaryPreferences } from "@/lib/db/schema";
import { LEARN_DEMO_SLUG, notPractice } from "@/lib/learn/practice";
import { sendEmail } from "@/lib/email";
import { weeklyEmail } from "@/lib/email/templates";
import { setPreference, subscribedTo } from "@/lib/email/preferences";
import { projectOwner } from "@/lib/projects/owner";
import type { WeeklyContent, WeeklyFacts } from "./facts";
import { gatherWeeklyFacts, saveWeeklySummary } from "./queries";
import { safeError } from "@/lib/log/safe-error";

// Produces and stores weekly summaries, and sends the Monday email. Used by the Monday workflow and by
// Summarise This Week on a project. Every read and write is limited to one studio.

/** Reads the facts for one project and week, has the wording written, and stores the result. Safe to run again. */
export async function summariseProjectWeek(studioId: string, projectId: string, weekStart: string, by: { trigger: "cron" | "manual"; userId: string | null }, now = new Date()) {
  const [project] = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.studioId, studioId), eq(projects.id, projectId)))
    .limit(1);
  if (!project) return null;
  const facts = await gatherWeeklyFacts(studioId, project, weekStart, now);
  const content = await writeWeeklySummary(facts);
  await saveWeeklySummary(studioId, projectId, weekStart, facts, content, by);
  return { facts, content };
}

/**
 * Every project that is not complete, across all studios, for the Monday run. Practice projects and the Learn demo
 * studio (made up content for the lesson pictures) are left out, so no summary is written or emailed for them.
 */
export async function listActiveProjects() {
  return db
    .select({ studioId: projects.studioId, projectId: projects.id })
    .from(projects)
    .innerJoin(studios, eq(studios.id, projects.studioId))
    .where(and(ne(projects.stage, "complete"), ne(studios.slug, LEARN_DEMO_SLUG), notPractice()));
}

/** Everyone who runs projects in a studio that has a summary for the week: studio admins and designers. */
export async function listSummaryRecipients(weekStart: string) {
  const studiosWithSummaries = await db.selectDistinct({ studioId: weeklySummaries.studioId }).from(weeklySummaries).where(eq(weeklySummaries.weekStart, weekStart));
  if (!studiosWithSummaries.length) return [];
  return db
    .select({ studioId: memberships.studioId, userId: memberships.userId })
    .from(memberships)
    .where(and(inArray(memberships.studioId, studiosWithSummaries.map((s) => s.studioId)), inArray(memberships.role, ["studio_admin", "designer"])));
}

const origin = () => `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;

/** The Monday email, built in lib/email/templates. */
export { weeklyEmail };

/**
 * Sends one person their summary email for a week, once. Studio admins get every active project. Designers get
 * the projects they created. Returns whether an email went out.
 */
export async function emailWeeklySummary(studioId: string, userId: string, weekStart: string): Promise<boolean> {
  const [member] = await db
    .select({ role: memberships.role, name: users.name, email: users.email })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), eq(memberships.userId, userId)))
    .limit(1);
  if (!member || (member.role !== "studio_admin" && member.role !== "designer")) return false;

  const [pref] = await db
    .select()
    .from(weeklySummaryPreferences)
    .where(and(eq(weeklySummaryPreferences.studioId, studioId), eq(weeklySummaryPreferences.userId, userId)))
    .limit(1);
  // Whether the person has turned the email off is checked where it is sent, which also notes it in the Email Log.
  if (pref?.lastEmailedWeek === weekStart) return false;

  const rows = await db
    .select({ id: projects.id, name: projects.name, createdBy: projects.createdBy, assignedTo: projects.assignedTo, facts: weeklySummaries.facts, content: weeklySummaries.content })
    .from(weeklySummaries)
    .innerJoin(projects, eq(weeklySummaries.projectId, projects.id))
    .where(and(eq(weeklySummaries.studioId, studioId), eq(projects.studioId, studioId), eq(weeklySummaries.weekStart, weekStart), ne(projects.stage, "complete")));
  // A studio admin gets every project. A designer gets the ones they run: assigned to them, or made by them
  // when nobody is assigned.
  const mine = rows.filter((r) => member.role === "studio_admin" || projectOwner(r) === userId);
  if (!mine.length) return false;

  // Marked as sent first, so a retry of this step can never send the same week twice.
  await db
    .insert(weeklySummaryPreferences)
    .values({ studioId, userId, lastEmailedWeek: weekStart })
    .onConflictDoUpdate({ target: [weeklySummaryPreferences.studioId, weeklySummaryPreferences.userId], set: { lastEmailedWeek: weekStart, updatedAt: new Date() } });

  const email = weeklyEmail({
    firstName: member.name.trim().split(/\s+/)[0] || member.name,
    weekStart,
    projects: mine.map((r) => ({ id: r.id, name: r.name, facts: r.facts as WeeklyFacts, content: r.content as WeeklyContent })),
    origin: origin(),
  });
  try {
    const result = await sendEmail({ kind: "weekly_summary", studioId, to: member.email, ...email });
    return result.ok;
  } catch (error) {
    console.error("Weekly summary email failed", safeError(error));
    return false;
  }
}

const emailOf = async (userId: string) => (await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1))[0]?.email ?? null;

/**
 * Whether the Monday email is on for a person. On unless they turned it off. The choice is kept with every
 * other optional message; one made before that is still read from the older table.
 */
export async function weeklyEmailEnabled(studioId: string, userId: string): Promise<boolean> {
  const email = await emailOf(userId);
  return email ? subscribedTo(studioId, email, "weekly_summary") : false;
}

export async function setWeeklyEmailEnabled(studioId: string, userId: string, enabled: boolean, method: "preference_centre" | "unsubscribe_link" = "preference_centre") {
  const email = await emailOf(userId);
  if (email) await setPreference({ studioId, address: email, kind: "weekly_summary", subscribed: enabled, method, changedBy: method === "preference_centre" ? userId : null });
  // The older table is kept in step, so nothing that still reads it sees a different answer.
  await db
    .insert(weeklySummaryPreferences)
    .values({ studioId, userId, emailEnabled: enabled })
    .onConflictDoUpdate({ target: [weeklySummaryPreferences.studioId, weeklySummaryPreferences.userId], set: { emailEnabled: enabled, updatedAt: new Date() } });
}
