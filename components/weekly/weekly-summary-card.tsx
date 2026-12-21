import { ListTodo } from "lucide-react";
import Link from "next/link";
import { smallAction } from "@/components/projects/workspace/ui";
import { Panel, Pill } from "@/components/ui/panel";
import { formatDate } from "@/lib/format";
import { listTasks } from "@/lib/tasks/queries";
import { listWeeklySummaries } from "@/lib/weekly/queries";
import { brisbaneDate, weekStartOf } from "@/lib/weekly/week";
import { WeeklySummaryView } from "./weekly-summary-view";

/**
 * The weekly summary on a project's Overview: the latest week in full, earlier weeks folded away underneath.
 * Figures come from the project's records. Only the wording may be written by AI. Studio only: clients never see it.
 */
export async function WeeklySummaryCard({ studioId, projectId, compact }: { studioId: string; projectId: string; compact?: boolean }) {
  const summaries = await listWeeklySummaries(studioId, projectId, 9);
  return <WeeklySummaryView projectId={projectId} summaries={summaries} thisWeek={weekStartOf(new Date())} compact={compact} />;
}

/** The project's open tasks on its Overview, soonest first. */
export async function OpenTasksPanel({ studioId, projectId, compact }: { studioId: string; projectId: string; compact?: boolean }) {
  const open = (await listTasks(studioId, projectId)).filter((t) => !t.done);
  const today = brisbaneDate(new Date());
  const base = `/projects/${projectId}`;
  return (
    <Panel
      id="tasks"
      title="Tasks"
      description={open.length ? `${open.length} ${open.length === 1 ? "task" : "tasks"} open.` : undefined}
      action={
        <Link href={`${base}/tasks`} className={smallAction}>
          <ListTodo aria-hidden />
          Open Tasks
        </Link>
      }
    >
      {open.length ? (
        <ul aria-label="Open tasks" className="-my-1 divide-y divide-border/70">
          {open.slice(0, 5).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0">
                <Link href={`${base}/tasks/${t.id}`} className="block font-medium break-words underline-offset-4 hover:underline">
                  {t.title}
                </Link>
                <span className="block text-[13px] text-muted-foreground">{[t.owner ?? "No owner", t.dueDate ? `due ${formatDate(t.dueDate)}` : "no due date"].join(", ")}</span>
              </span>
              {t.dueDate && t.dueDate < today ? <Pill tone="warn">Overdue</Pill> : null}
            </li>
          ))}
        </ul>
      ) : compact ? (
        <p className="text-muted-foreground">No open tasks.</p>
      ) : (
        <p className="text-muted-foreground">
          No open tasks. Add one on the Tasks page, or accept the tasks drafted in{" "}
          <Link href={`${base}/meetings`} className="text-foreground underline underline-offset-4">
            Meeting Notes
          </Link>
          .
        </p>
      )}
    </Panel>
  );
}
