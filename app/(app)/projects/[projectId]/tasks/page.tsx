import { ChartGantt, Columns3, List } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { OrderByPanel } from "@/components/planning/order-by-panel";
import { SectionHeader } from "@/components/shell/page-header";
import { TaskBoard } from "@/components/tasks/board-view";
import { TaskListView } from "@/components/tasks/list-view";
import { PhasesPanel } from "@/components/tasks/phases-panel";
import { PlanTools } from "@/components/tasks/plan-tools";
import { TaskTimeline } from "@/components/tasks/timeline-view";
import { Panel } from "@/components/ui/panel";
import { listDesigners } from "@/lib/projects/designers";
import { loadProject } from "@/lib/projects/load";
import { canManageTemplates } from "@/lib/tasks/permissions";
import { loadProjectTasks, projectChoices, projectMilestones } from "@/lib/tasks/queries";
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
  { key: "timeline", label: "Timeline", icon: ChartGantt },
] as const;
type View = (typeof views)[number]["key"];

export default async function TasksPage({ params, searchParams }: PageProps<"/projects/[projectId]/tasks">) {
  const [{ ctx, project }, query] = await Promise.all([loadProject(params), searchParams]);
  const view: View = views.some((v) => v.key === query.view) ? (query.view as View) : "list";
  const base = `/projects/${project.id}/tasks`;
  const today = brisbaneDate(new Date());
  const [{ phases, tasks }, team, milestones, templates, projects] = await Promise.all([
    loadProjectTasks(ctx.studio.id, project),
    listDesigners(ctx.studio.id),
    view === "timeline" ? projectMilestones(ctx.studio.id, project) : [],
    listTemplates(ctx.studio.id),
    projectChoices(ctx.studio.id),
  ]);
  const open = tasks.filter((t) => t.status !== "done").length;
  const taskCounts: Record<string, number> = {};
  for (const t of tasks) if (t.phaseId) taskCounts[t.phaseId] = (taskCounts[t.phaseId] ?? 0) + 1;

  return (
    <>
      <SectionHeader
        title="Tasks"
        intro={`What needs doing on this project, who is doing it and by when. ${open} ${open === 1 ? "task is" : "tasks are"} open. The project is at the ${stageLabel(project.stage)} stage, and its phase is marked in each view.`}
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
        {view === "timeline" ? <TaskTimeline projectId={project.id} tasks={tasks} phases={phases} milestones={milestones} today={today} /> : null}
      </div>

      <OrderByPanel studioId={ctx.studio.id} projectId={project.id} today={today} className="mt-10" />

      <Panel className="mt-6" title="Phases" description="Each stage of the project is a phase, and you can add your own, such as Defects or Styling Day. Planned dates are optional and draw the phase on the Timeline." flush>
        <PhasesPanel projectId={project.id} phases={phases} taskCounts={taskCounts} />
      </Panel>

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
