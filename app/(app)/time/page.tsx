import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shell/page-header";
import { EntryList, TimeEntryForm, TimerBar, type EntryRow } from "@/components/time/time-forms";
import { EmptyState, Panel, Stat, StatGrid, quietButton } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { categoryLabel, formatDuration, weekOf } from "@/lib/time/burn";
import { personEntries, runningTimer, timeProjects } from "@/lib/time/queries";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "My Time" };

const dayName = new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone: "UTC" });
const isDate = (value: string | undefined): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

// One person's week: what they logged each day across every project, with a quick way to add more.
export default async function MyTimePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  // Time is for the studio. Clients do not hold this permission and are sent away.
  const ctx = await requirePermission("projects.manage");
  const { week: asked } = await searchParams;
  const today = todayInBrisbane();
  const week = weekOf(isDate(asked) ? asked : today);
  const thisWeek = weekOf(today);
  const current = week.start === thisWeek.start;
  const [entries, running, projects] = await Promise.all([personEntries(ctx.studio.id, ctx.user.id, week.start, week.end), runningTimer(ctx.studio.id, ctx.user.id), timeProjects(ctx.studio.id)]);
  const projectOptions = projects.map((p) => ({ value: p.id, label: p.name }));
  // An entry on a finished project can still be edited, so its project is offered too.
  for (const e of entries) if (!projectOptions.some((p) => p.value === e.projectId)) projectOptions.push({ value: e.projectId, label: e.projectName });

  const total = entries.reduce((n, e) => n + e.minutes, 0);
  const outside = entries.filter((e) => e.billable).reduce((n, e) => n + e.minutes, 0);
  const projectCount = new Set(entries.map((e) => e.projectId)).size;
  const row = (e: (typeof entries)[number]): EntryRow => ({
    id: e.id,
    projectId: e.projectId,
    projectName: e.projectName,
    date: e.entryDate,
    dateText: formatDate(e.entryDate),
    userId: e.userId,
    userName: e.userName,
    minutes: e.minutes,
    category: e.category,
    categoryLabel: categoryLabel(e.category),
    note: e.note,
    billable: e.billable,
    invoiced: Boolean(e.invoiceId),
    canEdit: true,
  });
  const days = week.days.map((date) => ({ date, rows: entries.filter((e) => e.entryDate === date).map(row) })).filter((d) => d.rows.length);
  // New time goes on today in the current week, and on the Monday of any other week being looked at.
  const defaultDate = current ? today : week.start;

  return (
    <>
      <PageHeader title="My Time" intro="Your time for the week across every project. Start a timer, or add time you have already spent." route="/time" />

      <section className="rise" aria-label="Timer" data-guide="time.entry">
        <Panel as="div" title="Timer" description="It keeps running if you leave this page, and shows on the project's Time tab too.">
          {projectOptions.length || running ? (
            <TimerBar running={running ? { projectId: running.projectId, projectName: running.projectName, categoryLabel: categoryLabel(running.category), note: running.note, billable: running.billable, startedAt: running.startedAt.toISOString() } : null} now={new Date().toISOString()} projects={projectOptions} />
          ) : (
            <p className="text-muted-foreground">
              There are no projects to log time against yet.{" "}
              <Link href="/projects" className="underline underline-offset-4">
                Open Projects
              </Link>
            </p>
          )}
        </Panel>
      </section>

      <section className="rise mt-6" aria-label="Week summary">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h2 className="text-[1.75rem] leading-tight">
            {current ? "This Week" : "Week"}, {formatDate(week.start)} to {formatDate(week.end)}
          </h2>
          <nav aria-label="Weeks" className="flex flex-wrap items-center gap-3">
            <Link href={`/time?week=${addDays(week.start, -7)}`} className={quietButton}>
              Previous Week
            </Link>
            {current ? null : (
              <>
                {week.start < thisWeek.start ? (
                  <Link href={`/time?week=${addDays(week.start, 7)}`} className={quietButton}>
                    Next Week
                  </Link>
                ) : null}
                <Link href="/time" className={quietButton}>
                  This Week
                </Link>
              </>
            )}
          </nav>
        </div>
        <StatGrid className="lg:grid-cols-3">
          <Stat label="Time Logged" value={formatDuration(total)} sub={entries.length === 1 ? "1 entry" : `${entries.length} entries`} />
          <Stat label="Outside Scope" value={formatDuration(outside)} sub={outside ? "Billable at the hourly rate" : "None this week"} />
          <Stat label="Projects Worked On" value={String(projectCount)} sub={days.length === 1 ? "On 1 day" : `On ${days.length} days`} />
        </StatGrid>
      </section>

      <section className="rise mt-6" aria-label="Quick add">
        <Panel as="div" title="Add Time" description="For work you did without the timer running.">
          {projectOptions.length ? (
            <TimeEntryForm projects={projectOptions} initial={{ projectId: projectOptions.length === 1 ? projectOptions[0].value : "", entryDate: defaultDate, userId: ctx.user.id, duration: "", category: "design", note: "", billable: false }} />
          ) : (
            <p className="text-muted-foreground">Create a project first, then log time against it.</p>
          )}
        </Panel>
      </section>

      <section className="rise mt-6 grid gap-6" aria-label="Entries this week">
        {days.length ? (
          days.map((day) => (
            <Panel key={day.date} as="div" title={dayName.format(new Date(`${day.date}T00:00:00Z`))} description={formatDate(day.date)} action={<span className="font-heading text-xl leading-none">{formatDuration(day.rows.reduce((n, r) => n + r.minutes, 0))}</span>} flush>
              <EntryList rows={day.rows} projects={projectOptions} showProject showPerson={false} label={`Time on ${formatDate(day.date)}`} />
            </Panel>
          ))
        ) : (
          <EmptyState title={current ? "Nothing Logged This Week" : "Nothing Logged That Week"}>Start the timer or add time above, and it will show here by day.</EmptyState>
        )}
      </section>
    </>
  );
}
