import { Columns3, List } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SectionHeader } from "@/components/shell/page-header";
import { TaskBoard } from "@/components/tasks/board-view";
import { TaskListView } from "@/components/tasks/list-view";
import { PlanTools } from "@/components/tasks/plan-tools";
import { Panel } from "@/components/ui/panel";
import { listDesigners } from "@/lib/projects/designers";
import { loadProject } from "@/lib/projects/load";
import { canManageTemplates } from "@/lib/tasks/permissions";
import { can } from "@/lib/auth/permissions";
import { loadProjectTasks, projectChoices } from "@/lib/tasks/queries";
import { templateSummary } from "@/lib/tasks/templates";
import { listTemplates } from "@/lib/tasks/templates-server";
import { cn } from "@/lib/utils";
import { stageLabel } from "@/lib/validation/projects";
import { brisbaneDate } from "@/lib/weekly/week";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Tasks" };

const views = [
  { key: "list", label: "List", icon: List },
  { key: "board", label: "Board", icon: Columns3 },
] as const;
type View = (typeof views)[number]["key"];

export default async function TasksPage({ params, searchParams }: PageProps<"/projects/[projectId]/tasks">) {
  const [{ ctx, project }, query] = await Promise.all([loadProject(params), searchParams]);
  // The timeline has its own page now. Older links to the Timeline view still land on it.
  if (query.view === "timeline") redirect(`/projects/${project.id}/timeline`);
  const view: View = views.some((v) => v.key === query.view) ? (query.view as View) : "list";
  const base = `/projects/${project.id}/tasks`;
  const today = brisbaneDate(new Date());
  const [{ phases, tasks }, team, templates, projects] = await Promise.all([
    loadProjectTasks(ctx.studio.id, project),
    listDesigners(ctx.studio.id),
    listTemplates(ctx.studio.id),
    projectChoices(ctx.studio.id),
  ]);
  const open = tasks.filter((t) => t.status !== "done").length;

  return (
    <>
      <SectionHeader
        title="Tasks"
        intro={
          <>
            What needs doing on this project, who is doing it and by when. {open} {open === 1 ? "task is" : "tasks are"} open. The project is at the {stageLabel(project.stage)} stage, and its phase is marked in each view. Phases and the chart are on the{" "}
            <Link href={`/projects/${project.id}/timeline`} className="underline underline-offset-4 hover:text-foreground">
              Timeline
            </Link>
            .
          </>
        }
        route="/projects/[projectId]/tasks"
      />

      <nav aria-label="Task views" className="rise mb-6 inline-flex rounded-lg bg-muted p-1 text-sm">
        {views.map((v) => (
          <Link key={v.key} href={v.key === "list" ? base : `${base}?view=${v.key}`} aria-current={view === v.key ? "page" : undefined} className={cn("inline-flex h-11 items-center gap-2 rounded-md px-4 font-medium transition-colors pointer-fine:h-9", view === v.key ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}>
            <v.icon aria-hidden className="size-4" strokeWidth={1.7} />
            {v.label}
          </Link>
        ))}
      </nav>

      <div className="rise">
        {view === "list" ? <TaskListView projectId={project.id} tasks={tasks} phases={phases} team={team} today={today} /> : null}
        {view === "board" ? <TaskBoard projectId={project.id} tasks={tasks} today={today} /> : null}
      </div>

      {/* Order By dates live with ordering, under Delivery, Orders. */}
      <p className="mt-10 text-sm text-muted-foreground">
        When each item must be ordered is on{" "}
        {can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs") ? (
          <Link href={`/projects/${project.id}/orders#order-by`} className="font-medium text-foreground underline underline-offset-4">
            Orders
          </Link>
        ) : (
          <Link href={`/projects/${project.id}/schedule`} className="font-medium text-foreground underline underline-offset-4">
            Selections
          </Link>
        )}
        .
      </p>

      <Panel className="mt-6" title="Templates and Copying" description="Start the plan from one of your studio's project templates, or bring across the open tasks from another project. Dates are worked out from this project's start date.">
        <PlanTools
          projectId={project.id}
          templates={templates.filter((t) => t.content.phases.some((p) => p.tasks.length)).map((t) => ({ id: t.id, name: t.name, summary: templateSummary(t.content) }))}
          projects={projects.filter((p) => p.id !== project.id).map((p) => ({ id: p.id, name: p.name }))}
          canSaveTemplate={canManageTemplates({ platformRole: ctx.user.platformRole, role: ctx.role })}
          hasTasks={tasks.length > 0}
        />
      </Panel>
    </>
  );
}
