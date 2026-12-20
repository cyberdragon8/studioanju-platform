import { ListTodo } from "lucide-react";
import Link from "next/link";
import { quietAction, smallAction } from "@/components/projects/workspace/ui";
import { Panel, Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { listTasks } from "@/lib/tasks/queries";
import type { StoredSummary } from "@/lib/weekly/queries";
import { listWeeklySummaries } from "@/lib/weekly/queries";
import { brisbaneDate, weekLabel, weekStartOf } from "@/lib/weekly/week";
import { formatDate } from "@/lib/format";
import { SummariseButton } from "./summarise-button";


function SummaryBody({ summary, compact }: { summary: StoredSummary; compact?: boolean }) {
  const { content, facts } = summary;
  return (
    <div className="grid gap-3">
      <p className={compact ? "font-medium" : "text-[15px] font-medium leading-snug"}>{content.headline}</p>
      <div>
        <h3 className="eyebrow mb-1 font-sans">What Moved</h3>
        <p className="leading-relaxed">{content.moved}</p>
      </div>
      <div>
        <h3 className="eyebrow mb-1 font-sans">What Is Stuck</h3>
        <p className="leading-relaxed">{content.stuck}</p>
      </div>
      <div>
        <h3 className="eyebrow mb-1 font-sans">Chase Next</h3>
        <ol aria-label="Chase next" className="grid list-decimal gap-1.5 pl-5 leading-relaxed">
          {content.chase.map((c) => {
            const action = facts.chase.find((f) => f.id === c.id);
            return (
              <li key={c.id}>
                {c.text}
                {action ? (
                  <>
                    {" "}
                    <Link href={action.href} className={quietAction}>
                      {action.linkLabel}
                    </Link>
                  </>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/**
 * The weekly summary on a project's Overview: the latest week in full, earlier weeks folded away underneath.
 * Figures come from the project's records. Only the wording may be written by AI.
 */
export async function WeeklySummaryCard({ studioId, projectId, compact }: { studioId: string; projectId: string; compact?: boolean }) {
  const summaries = await listWeeklySummaries(studioId, projectId, 9);
  const [latest, ...earlier] = summaries;
  const thisWeek = weekStartOf(new Date());
  return (
    <Panel
      id="weekly-summary"
      title="Weekly Summary"
      description={latest ? `${latest.weekStart === thisWeek ? "This week so far" : "Week of"} ${weekLabel(latest.weekStart)}, written ${formatTimestamp(latest.updatedAt)}.` : compact ? undefined : "What moved, what is stuck and what to chase next."}
      action={<SummariseButton projectId={projectId} />}
    >
      {latest ? (
        <>
          <SummaryBody summary={latest} />
          <p className="mt-3 text-[13px] text-muted-foreground">{latest.content.source === "ai" ? "Figures come from this project's records. The wording is drafted for you from those figures." : "Written from this project's records."}</p>
          {earlier.length ? (
            <details className="mt-4 border-t border-border/70 pt-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0">Earlier Weeks ({earlier.length})</summary>
              <ul aria-label="Earlier weekly summaries" className="mt-2 grid">
                {earlier.map((s) => (
                  <li key={s.id}>
                    <details className="border-t border-border/70 py-1">
                      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 pointer-fine:min-h-9">
                        <span className="font-medium">{weekLabel(s.weekStart)}</span>
                        <span className="text-sm text-muted-foreground">{s.content.headline}</span>
                      </summary>
                      <div className="pb-3 pt-2">
                        <SummaryBody summary={s} compact />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : (
        <p className="text-muted-foreground">{compact ? "No summary yet. One is written every Monday." : "No summary yet. One is written every Monday morning for each active project, or choose Summarise This Week to write one now."}</p>
      )}
    </Panel>
  );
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
