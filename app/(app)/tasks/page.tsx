import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shell/page-header";
import { MyTasks, StudioTaskList } from "@/components/tasks/my-tasks";
import { NeedsAttention } from "@/components/tasks/needs-attention";
import { control, smallButton } from "@/components/tasks/task-bits";
import { requirePermission } from "@/lib/auth/session";
import { listDesigners } from "@/lib/projects/designers";
import { workload } from "@/lib/tasks/group";
import { isStatus, statusLabels, taskStatuses } from "@/lib/tasks/model";
import { canSeeStudioTasks } from "@/lib/tasks/permissions";
import { loadMyTasks, loadStudioTasks, openTaskLoad, projectChoices } from "@/lib/tasks/queries";
import { cn } from "@/lib/utils";
import { phaseFromParam, pickablePhases } from "@/lib/projects/steps";
import { brisbaneDate } from "@/lib/weekly/week";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Tasks" };

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");
const isId = (value: string) => /^[0-9a-f-]{36}$/.test(value);

// My Tasks for everyone in the studio, and Studio Tasks for studio admins. Clients never reach this page.
async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const [ctx, query] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const seesStudio = canSeeStudioTasks(actor);
  const studio = seesStudio && query.view === "studio";
  const now = new Date();
  const today = brisbaneDate(now);
  // My Tasks is read alongside the project list rather than after it.
  const [projects, myTasks] = await Promise.all([projectChoices(ctx.studio.id), studio ? null : loadMyTasks(ctx.studio.id, ctx.user.id)]);

  const tab = (href: string, label: string, current: boolean) => (
    <Link href={href} aria-current={current ? "page" : undefined} className={cn("inline-flex h-11 items-center rounded-md px-5 font-medium transition-colors pointer-fine:h-9", current ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}>
      {label}
    </Link>
  );

  return (
    <>
      <PageHeader title="Tasks" intro="What needs doing across every project, and what needs attention today." route="/tasks" />

      <NeedsAttention ctx={ctx} now={now} onTasksPage className="rise mb-8" />

      {seesStudio ? (
        <nav aria-label="Whose tasks" className="rise mb-6 inline-flex rounded-lg bg-muted p-1 text-sm">
          {tab("/tasks", "My Tasks", !studio)}
          {tab("/tasks?view=studio", "Studio Tasks", studio)}
        </nav>
      ) : null}

      {studio ? <StudioTasks studioId={ctx.studio.id} query={query} projects={projects} today={today} now={now} /> : <MyTasks tasks={myTasks ?? []} projects={projects} userId={ctx.user.id} today={today} now={now.toISOString()} />}
    </>
  );
}

async function StudioTasks({ studioId, query, projects, today, now }: { studioId: string; query: Record<string, string | string[] | undefined>; projects: { id: string; name: string }[]; today: string; now: Date }) {
  // The open task load needs no filter, so it is read alongside the team.
  const loadPromise = openTaskLoad(studioId);
  loadPromise.catch(() => {}); // Awaited below. This only keeps an early failure above from being reported as unhandled.
  const team = await listDesigners(studioId);
  const person = one(query.person);
  const project = one(query.project);
  const phase = one(query.phase);
  const status = one(query.status);
  // Only choices that exist are passed on. Anything else typed into the address is ignored.
  const filter = {
    userId: person === "none" || team.some((t) => t.id === person) ? person : null,
    projectId: isId(project) && projects.some((p) => p.id === project) ? project : null,
    // One of the six steps (Design covers the Concept and Selection phases). Installation has no phase of its own.
    phase: phase === "custom" ? phase : phaseFromParam(phase) === "installation" ? null : phaseFromParam(phase),
    status: isStatus(status) ? status : null,
  };
  const [tasks, load] = await Promise.all([loadStudioTasks(studioId, filter), loadPromise]);
  const strip = workload(load.map((t) => ({ assigneeId: t.assigneeId, dueDate: t.dueDate, status: "todo" as const })), team, now);
  const filtered = Boolean(filter.userId || filter.projectId || filter.phase || filter.status);

  return (
    <section aria-label="Studio tasks" data-guide="tasks.list" className="grid gap-6">
      <section aria-label="Workload" className="rise">
        <h2 className="mb-3 text-[1.5rem] leading-tight">Workload</h2>
        <div className="overflow-x-auto rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Open tasks for each person</caption>
            <thead className="border-b border-border/70 text-left text-[0.8125rem] font-medium text-muted-foreground">
              <tr>
                <th scope="col" className="px-6 py-2.5 sm:px-8">
                  Person
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Open
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Overdue
                </th>
                <th scope="col" className="px-6 py-2.5 text-right sm:px-8">
                  Due This Week
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {strip.map((w) => (
                <tr key={w.userId}>
                  <th scope="row" className="px-6 py-1.5 text-left font-medium sm:px-8">
                    <Link href={`/tasks?view=studio&person=${w.userId}`} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline pointer-fine:min-h-9">
                      {w.name}
                    </Link>
                  </th>
                  <td className="px-3 py-1.5 text-right">{w.open}</td>
                  <td className={cn("px-3 py-1.5 text-right", w.overdue > 0 && "font-semibold text-destructive")}>{w.overdue}</td>
                  <td className="px-6 py-1.5 text-right sm:px-8">{w.dueThisWeek}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <form method="get" action="/tasks" role="search" aria-label="Filter studio tasks" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="studio" />
        <label className="grid min-w-[11rem] flex-1 gap-1 text-sm font-medium sm:max-w-[14rem]">
          Person
          <select name="person" defaultValue={filter.userId ?? ""} className={control}>
            <option value="">Everyone</option>
            {team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="none">Unassigned</option>
          </select>
        </label>
        <label className="grid min-w-[11rem] flex-1 gap-1 text-sm font-medium sm:max-w-[16rem]">
          Project
          <select name="project" defaultValue={filter.projectId ?? ""} className={control}>
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[13rem]">
          Phase
          <select name="phase" defaultValue={filter.phase ?? ""} className={control}>
            <option value="">All Phases</option>
            {pickablePhases.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
            <option value="custom">Your Own Phases</option>
          </select>
        </label>
        <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[13rem]">
          Status
          <select name="status" defaultValue={filter.status ?? ""} className={control}>
            <option value="">All Open</option>
            {taskStatuses.map((s) => (
              <option key={s} value={s}>
                {statusLabels[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={smallButton}>
          Apply Filters
        </button>
        {filtered ? (
          <Link href="/tasks?view=studio" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4 pointer-fine:min-h-10">
            Clear Filters
          </Link>
        ) : null}
      </form>

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
        {filtered ? " match these filters" : " open across the studio"}.
      </p>
      <StudioTaskList tasks={tasks} today={today} />
    </section>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof TasksPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="figures-list" action={false} />}>
      <TasksPage {...props} />
    </Suspense>
  );
}
