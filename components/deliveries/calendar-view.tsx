import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { EmptyState, Pill } from "@/components/ui/panel";
import { byDay, dayLabel, entryAccent, entryTypeLabels, entryTypes, eventStatusLabels, filterEntries, monthGrid, monthLabel, monthRange, shiftMonthKey, windowText, type CalendarEntry } from "@/lib/deliveries/calendar";
import { accentText, calendarSoft, calendarSolid } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

// The month grid and the agenda list, shared by the studio calendar and each project's Calendar tab. Rendered on
// the server: moving between months and changing a filter are plain links, so it works the same on any device.

export type CalendarQuery = { month: string; view: "month" | "agenda"; project: string | null; type: string | null };

/** Where an entry leads: an event opens on its project's calendar, a task opens on its own page, goods on order open the project's Receiving list. */
export const entryHref = (entry: CalendarEntry) => (entry.taskId ? `/projects/${entry.projectId}/tasks/${entry.taskId}` : entry.eventId ? `/projects/${entry.projectId}/calendar?event=${entry.eventId}#event` : `/projects/${entry.projectId}/receiving`);

function href(basePath: string, query: CalendarQuery, change: Partial<CalendarQuery>) {
  const next = { ...query, ...change };
  const params = new URLSearchParams({ month: next.month });
  if (next.view === "agenda") params.set("view", "agenda");
  if (next.project) params.set("project", next.project);
  if (next.type) params.set("type", next.type);
  return `${basePath}?${params}`;
}

const navButton = "inline-flex size-11 items-center justify-center rounded-md ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-fine:size-9";
const select = "h-11 w-full rounded-md border border-input bg-card px-3 text-sm pointer-fine:h-9";

/** Month name with back and forward, the Month and Agenda switch, and the filters. */
export function CalendarToolbar({ basePath, query, thisMonth, projects }: { basePath: string; query: CalendarQuery; thisMonth: string; projects?: { id: string; name: string }[] }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-2">
          <Link href={href(basePath, query, { month: shiftMonthKey(query.month, -1) })} className={navButton}>
            <ChevronLeft aria-hidden className="size-4" strokeWidth={2} />
            <span className="sr-only">Previous Month</span>
          </Link>
          <h2 aria-live="polite" className="min-w-[9.5rem] text-center text-xl leading-tight">
            {monthLabel(query.month)}
          </h2>
          <Link href={href(basePath, query, { month: shiftMonthKey(query.month, 1) })} className={navButton}>
            <ChevronRight aria-hidden className="size-4" strokeWidth={2} />
            <span className="sr-only">Next Month</span>
          </Link>
          {query.month === thisMonth ? null : (
            <Link href={href(basePath, query, { month: thisMonth })} className="ml-2 inline-flex min-h-11 items-center text-sm font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground pointer-fine:min-h-0">
              This Month
            </Link>
          )}
        </div>
        {/* A phone always gets the agenda list, so the switch is only offered on wider screens. */}
        <div role="group" aria-label="Calendar view" className="hidden rounded-lg bg-muted p-1 text-sm sm:inline-flex">
          {(["month", "agenda"] as const).map((view) => (
            <Link key={view} href={href(basePath, query, { view })} aria-current={query.view === view ? "true" : undefined} className={cn("inline-flex h-8 items-center rounded-md px-3.5 font-medium transition-colors pointer-coarse:h-11", query.view === view ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}>
              {view === "month" ? "Month" : "Agenda"}
            </Link>
          ))}
        </div>
      </div>

      <form method="get" action={basePath} role="search" aria-label="Filter the calendar" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="month" value={query.month} />
        {query.view === "agenda" ? <input type="hidden" name="view" value="agenda" /> : null}
        {projects ? (
          <label className="grid min-w-[11rem] flex-1 gap-1 text-[13px] font-medium sm:max-w-56">
            Project
            <select name="project" defaultValue={query.project ?? ""} className={select}>
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="grid min-w-[11rem] flex-1 gap-1 text-[13px] font-medium sm:max-w-56">
          Type
          <select name="type" defaultValue={query.type ?? ""} className={select}>
            <option value="">All Types</option>
            {entryTypes.map((t) => (
              <option key={t} value={t}>
                {entryTypeLabels[t]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="inline-flex h-11 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-fine:h-9">
          Apply Filters
        </button>
        {query.project || query.type ? (
          <Link href={href(basePath, query, { project: null, type: null })} className="inline-flex min-h-11 items-center px-1 text-sm underline underline-offset-4 pointer-fine:min-h-9">
            Clear Filters
          </Link>
        ) : null}
      </form>
    </div>
  );
}

/** What each colour means. The type is always written on an entry too, so colour is never the only cue. */
export function TypeLegend() {
  return (
    <ul aria-label="Calendar colours" className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
      {entryTypes.map((t) => (
        <li key={t}>
          <Pill tone={entryAccent[t]}>{entryTypeLabels[t]}</Pill>
        </li>
      ))}
    </ul>
  );
}

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MAX_IN_CELL = 3;

function MonthGrid({ month, entries, today, agendaHref }: { month: string; entries: CalendarEntry[]; today: string; agendaHref: string }) {
  const weeks = monthGrid(month);
  const byDate = new Map<string, CalendarEntry[]>();
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">{monthLabel(month)}</caption>
        <thead>
          <tr>
            {weekdays.map((d) => (
              <th key={d} scope="col" className="border-b border-border/70 px-2 py-2 text-left text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <abbr title={d} className="no-underline">
                  {d.slice(0, 3)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0].date} className="divide-x divide-border/60 border-b border-border/60 last:border-b-0">
              {week.map((day) => {
                const list = byDate.get(day.date) ?? [];
                return (
                  <td key={day.date} className={cn("h-24 align-top p-1.5", !day.inMonth && "bg-background/50")}>
                    <p className={cn("mb-0.5 flex size-6 items-center justify-center rounded-full text-[13px] tabular-nums", day.date === today ? "bg-foreground font-semibold text-background" : day.inMonth ? "text-foreground" : "text-muted-foreground/70")}>
                      <span className="sr-only">{dayLabel(day.date)}</span>
                      <span aria-hidden>{day.day}</span>
                      {day.date === today ? <span className="sr-only">, today</span> : null}
                    </p>
                    <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
                      {list.slice(0, MAX_IN_CELL).map((e) => (
                        <li key={e.key}>
                          <Link
                            href={entryHref(e)}
                            title={`${entryTypeLabels[e.type]}: ${e.title}, ${e.projectName}`}
                            className={cn("block truncate rounded-md px-1.5 py-1 text-xs font-medium leading-tight transition-opacity hover:opacity-80 pointer-coarse:py-3.5", e.late ? "bg-destructive/10 text-destructive" : calendarSoft[entryAccent[e.type]], e.status === "cancelled" && "line-through opacity-60")}
                          >
                            {e.late ? "Late: " : e.atRisk ? "At Risk: " : e.startTime ? `${windowText(e.startTime, null).replace("From ", "")} ` : ""}
                            {e.title}
                          </Link>
                        </li>
                      ))}
                      {list.length > MAX_IN_CELL ? (
                        <li>
                          <Link href={`${agendaHref}#day-${day.date}`} className="block px-1.5 text-xs text-muted-foreground underline underline-offset-2 pointer-coarse:py-3.5">
                            {list.length - MAX_IN_CELL} More
                          </Link>
                        </li>
                      ) : null}
                    </ul>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One entry as a row: a colour bar and label for its type, the time, what it is and which project. */
export function EntryRow({ entry, showProject }: { entry: CalendarEntry; showProject: boolean }) {
  return (
    <li className="flex gap-3 px-5 py-2.5">
      <span aria-hidden className={cn("mt-0.5 w-1 shrink-0 self-stretch rounded-full", calendarSolid[entryAccent[entry.type]])} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <Pill tone={entryAccent[entry.type]}>{entryTypeLabels[entry.type]}</Pill>
          {entry.late ? <Pill tone="warn">Late</Pill> : null}
          {entry.atRisk ? <span className={cn("text-[13px] font-medium", accentText.clay)}>At Risk</span> : null}
          {entry.status && entry.status !== "planned" ? <Pill tone={entry.status === "done" ? "good" : entry.status === "cancelled" ? "neutral" : "ink"}>{eventStatusLabels[entry.status]}</Pill> : null}
          <span className="text-[13px] text-muted-foreground tabular-nums">{windowText(entry.startTime, entry.endTime)}</span>
        </div>
        <p className={cn("font-medium", entry.status === "cancelled" && "line-through opacity-70")}>
          <Link href={entryHref(entry)} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline pointer-fine:min-h-0">
            {entry.title}
          </Link>
        </p>
        <p className="text-[13px] text-muted-foreground">{[showProject ? entry.projectName : null, entry.detail, entry.location].filter(Boolean).join(". ")}</p>
      </div>
    </li>
  );
}

export function AgendaList({ entries, today, showProject, emptyText }: { entries: CalendarEntry[]; today: string; showProject: boolean; emptyText: string }) {
  const days = byDay(entries);
  if (!days.length) return <EmptyState title="Nothing Booked">{emptyText}</EmptyState>;
  return (
    <ol aria-label="Agenda" className="grid gap-3">
      {days.map((day) => (
        <li key={day.date} id={`day-${day.date}`} className="scroll-mt-40 overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h3 className="flex flex-wrap items-baseline gap-x-3 border-b border-border/70 px-5 py-2 font-sans text-sm font-semibold tracking-normal">
            {dayLabel(day.date)}
            {day.date === today ? <span className="text-sm font-medium text-brand">Today</span> : null}
          </h3>
          <ul className="divide-y divide-border/70">
            {day.entries.map((entry) => (
              <EntryRow key={entry.key} entry={entry} showProject={showProject} />
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/**
 * The calendar for one month. On a phone it is always the agenda list. On wider screens it is the month grid or the
 * agenda, whichever is chosen.
 */
export function CalendarView({ basePath, query, entries, today, projects, showProject }: { basePath: string; query: CalendarQuery; entries: CalendarEntry[]; today: string; projects?: { id: string; name: string }[]; showProject: boolean }) {
  const range = monthRange(query.month);
  const inMonth = filterEntries(entries, { projectId: query.project, type: query.type, from: range.from, to: range.to });
  // The grid also shows the few days either side of the month that complete its first and last weeks.
  const grid = monthGrid(query.month);
  const inGrid = filterEntries(entries, { projectId: query.project, type: query.type, from: grid[0][0].date, to: grid.at(-1)![6].date });
  const emptyText = query.project || query.type ? "Nothing matches these filters this month." : "Nothing is booked or expected this month.";
  return (
    <section aria-label="Calendar">
      <CalendarToolbar basePath={basePath} query={query} thisMonth={today.slice(0, 7)} projects={projects} />
      {query.view === "month" ? (
        <>
          <div className="hidden sm:block">
            <MonthGrid month={query.month} entries={inGrid} today={today} agendaHref={href(basePath, query, { view: "agenda" })} />
          </div>
          <div className="sm:hidden">
            <AgendaList entries={inMonth} today={today} showProject={showProject} emptyText={emptyText} />
          </div>
        </>
      ) : (
        <AgendaList entries={inMonth} today={today} showProject={showProject} emptyText={emptyText} />
      )}
      <TypeLegend />
    </section>
  );
}

/** Reads the calendar's address into a month, a view and filters, falling back to this month and the grid. */
export function readCalendarQuery(params: Record<string, string | string[] | undefined>, today: string): CalendarQuery {
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);
  const month = one(params.month);
  const type = one(params.type);
  const project = one(params.project);
  return {
    month: month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : today.slice(0, 7),
    view: one(params.view) === "agenda" ? "agenda" : "month",
    project: project && /^[0-9a-f-]{36}$/.test(project) ? project : null,
    type: type && (entryTypes as readonly string[]).includes(type) ? type : null,
  };
}
