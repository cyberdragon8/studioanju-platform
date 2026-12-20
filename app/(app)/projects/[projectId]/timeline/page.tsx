import type { Metadata } from "next";
import { SectionHeader } from "@/components/shell/page-header";
import { PhasesPanel } from "@/components/tasks/phases-panel";
import { TaskTimeline } from "@/components/tasks/timeline-view";
import { Panel } from "@/components/ui/panel";
import { loadProject } from "@/lib/projects/load";
import { loadProjectTasks, projectMilestones } from "@/lib/tasks/queries";
import { brisbaneDate } from "@/lib/weekly/week";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Timeline" };

/**
 * The project's one timeline: its phases and tasks as bars against the calendar, then the phases with their planned
 * dates. Dates are typed on the Tasks page and in each task; here they are dragged.
 */
export default async function TimelinePage({ params }: PageProps<"/projects/[projectId]/timeline">) {
  const { ctx, project } = await loadProject(params);
  const today = brisbaneDate(new Date());
  const [{ phases, tasks }, milestones] = await Promise.all([loadProjectTasks(ctx.studio.id, project), projectMilestones(ctx.studio.id, project)]);
  const taskCounts: Record<string, number> = {};
  for (const t of tasks) if (t.phaseId) taskCounts[t.phaseId] = (taskCounts[t.phaseId] ?? 0) + 1;

  return (
    <>
      <SectionHeader title="Timeline" intro="The project's phases and tasks against the calendar, with today marked." route="/projects/[projectId]/timeline" />

      <div className="rise">
        <TaskTimeline projectId={project.id} tasks={tasks} phases={phases} milestones={milestones} today={today} />
      </div>

      <Panel className="mt-10" title="Phases" description="Each stage of the project is a phase, and you can add your own, such as Defects or Styling Day. Planned dates are optional and draw the phase on the chart." flush>
        <PhasesPanel projectId={project.id} phases={phases} taskCounts={taskCounts} />
      </Panel>
    </>
  );
}
