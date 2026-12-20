"use client";

import { ArrowDownUp, Check, Pencil, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { bulkUpdateTasks, patchTask } from "@/app/(app)/projects/task-actions";
import { stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { groupTasks, sortKeys, sortLabels, sortTasks, type SortKey } from "@/lib/tasks/group";
import { isOverdue, priorityLabels, statusLabels, taskPriorities, taskStatuses, type PhaseView, type TaskPriority, type TaskStatus, type TaskView } from "@/lib/tasks/model";
import { cn } from "@/lib/utils";
import { bulkActions, bulkSchema, taskPatchSchema } from "@/lib/validation/tasks";
import { QuickAdd } from "./quick-add";
import { control, failureText, fieldError, LinkChips, smallButton, solidButton, SubtaskProgress } from "./task-bits";
import { useTaskEdits } from "./use-task-edits";

type Person = { id: string; name: string };
const bulkLabels: Record<(typeof bulkActions)[number], string> = { assign: "Assign To", due: "Set Due Date", phase: "Move to Phase", done: "Mark Done" };
const cell = "px-3 py-2.5 align-middle first:pl-6 last:pr-6 sm:first:pl-8 sm:last:pr-8";
const head = "px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-6 last:pr-6 sm:first:pl-8 sm:last:pr-8";

/** A task's title as a link, with a pencil to rename it in place. */
function TitleCell({ task, onRename }: { task: TaskView; onRename: (title: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.title);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  if (!editing) {
    return (
      <div className="flex min-w-0 items-start gap-1">
        <div className="min-w-0 flex-1">
          <Link href={`/projects/${task.projectId}/tasks/${task.id}`} className={cn("inline-flex min-h-11 items-center font-medium break-words underline-offset-4 hover:underline pointer-fine:min-h-0", task.status === "done" && "text-muted-foreground line-through")}>
            {task.title}
          </Link>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SubtaskProgress done={task.subtasksDone} total={task.subtasksTotal} />
            <LinkChips links={task.links} max={1} />
            {task.fromMeeting ? <span className="text-xs text-muted-foreground">From a Meeting</span> : null}
          </div>
        </div>
        <button type="button" className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-fine:size-8" onClick={() => { setValue(task.title); setError(null); setEditing(true); }}>
          <Pencil aria-hidden className="size-3.5" strokeWidth={1.8} />
          <span className="sr-only">Rename {task.title}</span>
        </button>
      </div>
    );
  }
  return (
    <form
      aria-label={`Rename ${task.title}`}
      noValidate
      className="grid gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = taskPatchSchema.safeParse({ title: value });
        if (!parsed.success) return setError(parsed.error.issues[0].message);
        if (parsed.data.title === task.title || (await onRename(parsed.data.title!))) setEditing(false);
      }}
    >
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="sr-only">
          Task Title
        </label>
        <input id={id} autoFocus value={value} maxLength={200} className={control} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => { setValue(e.target.value); setError(null); }} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
        <button type="submit" className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-foreground text-background pointer-fine:size-9">
          <Check aria-hidden className="size-4" />
          <span className="sr-only">Save Title</span>
        </button>
        <button type="button" className="inline-flex size-11 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ring-foreground/15 pointer-fine:size-9" onClick={() => setEditing(false)}>
          <X aria-hidden className="size-4" />
          <span className="sr-only">Cancel</span>
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className={fieldError}>
          {error}
        </p>
      ) : null}
    </form>
  );
}

/**
 * The list: tasks grouped by phase or by status, sorted by any column, edited in place, with a line to add a task
 * under each group and one change for every ticked task.
 */
export function TaskListView({ projectId, tasks, phases, team, today }: { projectId: string; tasks: TaskView[]; phases: PhaseView[]; team: Person[]; today: string }) {
  const router = useRouter();
  const { view, save, error, setError } = useTaskEdits(tasks);
  const [groupBy, setGroupBy] = useState<"phase" | "status">("phase");
  const [sortKey, setSortKey] = useState<SortKey>("due");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [showDone, setShowDone] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulk, setBulk] = useState<{ action: (typeof bulkActions)[number]; assigneeId: string; dueDate: string; phaseId: string }>({ action: "assign", assigneeId: "", dueDate: "", phaseId: "" });
  const [bulkBusy, setBulkBusy] = useState(false);
  const names = useMemo(() => new Map(team.map((p) => [p.id, p.name])), [team]);

  const doneCount = view.filter((t) => t.status === "done").length;
  // Grouped by status, finished tasks have their own group. Grouped by phase they are tucked away unless asked for.
  const visible = groupBy === "status" || showDone ? view : view.filter((t) => t.status !== "done");
  const groups = groupTasks(sortTasks(visible, sortKey, direction), phases, groupBy);
  const chosen = picked.filter((id) => visible.some((t) => t.id === id));
  const toggle = (id: string, on: boolean) => setPicked((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

  const patch = (task: TaskView, change: Partial<TaskView>, input: Record<string, string>) => save({ [task.id]: change }, () => patchTask(task.id, input));

  const applyBulk = async () => {
    const parsed = bulkSchema.safeParse({ taskIds: chosen, ...bulk });
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    if (bulk.action === "due" && !bulk.dueDate) return setError("Choose the due date to set.");
    setBulkBusy(true);
    setError(null);
    const result = await bulkUpdateTasks(projectId, parsed.data).catch(() => null);
    setBulkBusy(false);
    if (!result || !result.ok) return setError(failureText(result));
    toast.success(`${result.changed} ${result.changed === 1 ? "task" : "tasks"} updated`);
    setPicked([]);
    router.refresh();
  };

  return (
    <section aria-label="Task list">
      <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-3">
        <div role="group" aria-label="Group tasks by" className="inline-flex rounded-lg bg-muted p-1 text-sm">
          {(["phase", "status"] as const).map((by) => (
            <button key={by} type="button" aria-pressed={groupBy === by} className={cn("inline-flex h-11 items-center rounded-md px-4 font-medium transition-colors pointer-fine:h-9", groupBy === by ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")} onClick={() => setGroupBy(by)}>
              {by === "phase" ? "By Phase" : "By Status"}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Sort By
          <select value={sortKey} className={cn(control, "w-44")} onChange={(e) => setSortKey(e.target.value as SortKey)}>
            {sortKeys.map((k) => (
              <option key={k} value={k}>
                {sortLabels[k]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={smallButton} onClick={() => setDirection((d) => (d === "asc" ? "desc" : "asc"))}>
          <ArrowDownUp aria-hidden className="size-4" strokeWidth={1.7} />
          {direction === "asc" ? "Ascending" : "Descending"}
        </button>
        {groupBy === "phase" && doneCount ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={showDone} className="size-5 accent-[var(--foreground)]" onChange={(e) => setShowDone(e.target.checked)} />
            Show {doneCount} Done
          </label>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mb-4 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}

      <div className="grid gap-6">
        {groups.map((group) => {
          const ids = group.tasks.map((t) => t.id);
          const allPicked = ids.length > 0 && ids.every((id) => chosen.includes(id));
          return (
            <section key={group.key} aria-label={group.label} className={cn("overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1", group.current ? "ring-2 ring-brand/50" : "ring-foreground/[0.06]")}>
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 pt-5 pb-3 sm:px-8">
                <h2 className="text-[1.5rem] leading-tight">{group.label}</h2>
                {group.current ? <span className="text-sm font-medium text-brand">Current Stage</span> : null}
                <span className="text-sm text-muted-foreground">
                  {group.tasks.length} {group.tasks.length === 1 ? "task" : "tasks"}
                </span>
              </header>
              {group.tasks.length ? (
                <table className={cn("w-full border-collapse text-sm", stackTable)}>
                  <caption className="sr-only">{group.label} tasks</caption>
                  <thead className={cn("border-y border-border/70", stackHead)}>
                    <tr>
                      <th scope="col" className={cn(head, "w-12")}>
                        <input type="checkbox" checked={allPicked} aria-label={`Select every task in ${group.label}`} className="size-5 accent-[var(--foreground)]" onChange={(e) => setPicked((prev) => (e.target.checked ? [...new Set([...prev, ...ids])] : prev.filter((id) => !ids.includes(id))))} />
                      </th>
                      <th scope="col" className={head}>
                        Task
                      </th>
                      <th scope="col" className={cn(head, "w-44")}>
                        Assignee
                      </th>
                      <th scope="col" className={cn(head, "w-44")}>
                        Due Date
                      </th>
                      <th scope="col" className={cn(head, "w-32")}>
                        Priority
                      </th>
                      <th scope="col" className={cn(head, "w-40")}>
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className={cn("divide-y divide-border/70", stackBody)}>
                    {group.tasks.map((task) => (
                      <tr key={task.id} className={cn(stackRow, "max-sm:grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)]")}>
                        <td className={cn(cell, stackCell)}>
                          <label className="flex size-11 items-center justify-center pointer-fine:size-8">
                            <input type="checkbox" checked={chosen.includes(task.id)} aria-label={`Select ${task.title}`} className="size-5 accent-[var(--foreground)]" onChange={(e) => toggle(task.id, e.target.checked)} />
                          </label>
                        </td>
                        <td className={cn(cell, stackCell, "max-sm:col-span-2")}>
                          <TitleCell task={task} onRename={(title) => patch(task, { title }, { title })} />
                        </td>
                        <td data-label="Assignee" className={cn(cell, stackCaption, "max-sm:col-span-3")}>
                          <select
                            aria-label={`Assignee for ${task.title}`}
                            value={task.assigneeId ?? (task.owner ? "other" : "")}
                            className={control}
                            onChange={(e) => {
                              if (e.target.value !== "other") patch(task, { assigneeId: e.target.value || null, owner: names.get(e.target.value) ?? null }, { assigneeId: e.target.value });
                            }}
                          >
                            <option value="">Unassigned</option>
                            {team.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                            {!task.assigneeId && task.owner ? <option value="other">{task.owner}</option> : null}
                          </select>
                        </td>
                        <td data-label="Due Date" className={cn(cell, stackCaption, "max-sm:col-span-3")}>
                          <input type="date" aria-label={`Due date for ${task.title}`} value={task.dueDate ?? ""} className={cn(control, isOverdue(task, today) && "border-destructive text-destructive")} onChange={(e) => patch(task, { dueDate: e.target.value || null }, { dueDate: e.target.value })} />
                          {isOverdue(task, today) ? <span className="mt-1 block text-xs font-medium text-destructive">Overdue</span> : null}
                        </td>
                        <td data-label="Priority" className={cn(cell, stackCaption, "max-sm:col-span-2")}>
                          <select aria-label={`Priority for ${task.title}`} value={task.priority} className={control} onChange={(e) => patch(task, { priority: e.target.value as TaskPriority }, { priority: e.target.value })}>
                            {taskPriorities.map((p) => (
                              <option key={p} value={p}>
                                {priorityLabels[p]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td data-label="Status" className={cn(cell, stackCaption)}>
                          <select aria-label={`Status for ${task.title}`} value={task.status} className={control} onChange={(e) => patch(task, { status: e.target.value as TaskStatus }, { status: e.target.value })}>
                            {taskStatuses.map((s) => (
                              <option key={s} value={s}>
                                {statusLabels[s]}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="border-t border-border/70 px-6 py-4 text-sm text-muted-foreground sm:px-8">Nothing here yet.</p>
              )}
              {group.status === "done" ? null : (
                <div className="border-t border-border/70 px-6 py-4 sm:px-8">
                  <QuickAdd projectId={projectId} phaseId={group.phaseId} status={group.status ?? undefined} label={`Add a task to ${group.label}`} placeholder={`Add a task to ${group.label}`} />
                </div>
              )}
            </section>
          );
        })}
      </div>

      {chosen.length ? (
        <form
          aria-label="Change the selected tasks"
          className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-end gap-3 rounded-2xl bg-card p-4 shadow-[var(--shadow-lift)] ring-1 ring-foreground/15"
          onSubmit={(e) => {
            e.preventDefault();
            applyBulk();
          }}
        >
          <p aria-live="polite" className="w-full text-sm font-medium sm:w-auto sm:self-center">
            {chosen.length} {chosen.length === 1 ? "task" : "tasks"} selected
          </p>
          <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[13rem]">
            Change
            <select value={bulk.action} className={control} onChange={(e) => setBulk((b) => ({ ...b, action: e.target.value as (typeof bulkActions)[number] }))}>
              {bulkActions.map((a) => (
                <option key={a} value={a}>
                  {bulkLabels[a]}
                </option>
              ))}
            </select>
          </label>
          {bulk.action === "assign" ? (
            <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[14rem]">
              Person
              <select value={bulk.assigneeId} className={control} onChange={(e) => setBulk((b) => ({ ...b, assigneeId: e.target.value }))}>
                <option value="">Unassigned</option>
                {team.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {bulk.action === "due" ? (
            <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[13rem]">
              New Due Date
              <input type="date" value={bulk.dueDate} className={control} onChange={(e) => setBulk((b) => ({ ...b, dueDate: e.target.value }))} />
            </label>
          ) : null}
          {bulk.action === "phase" ? (
            <label className="grid min-w-[10rem] flex-1 gap-1 text-sm font-medium sm:max-w-[14rem]">
              Phase
              <select value={bulk.phaseId} className={control} onChange={(e) => setBulk((b) => ({ ...b, phaseId: e.target.value }))}>
                <option value="">No Phase</option>
                {phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button type="submit" disabled={bulkBusy} className={solidButton}>
            {bulkBusy ? "Applying" : "Apply to Selected"}
          </button>
          <button type="button" className={smallButton} onClick={() => setPicked([])}>
            Clear Selection
          </button>
        </form>
      ) : null}
    </section>
  );
}
