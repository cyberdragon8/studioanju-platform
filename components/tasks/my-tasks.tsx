"use client";

import Link from "next/link";
import { setTaskDone } from "@/app/(app)/projects/task-actions";
import { EmptyState } from "@/components/ui/panel";
import { groupMyTasks } from "@/lib/tasks/group";
import type { TaskView } from "@/lib/tasks/model";
import { ListChecks } from "lucide-react";
import { QuickAdd } from "./quick-add";
import { DueText, LinkChips, SubtaskProgress, TaskFacts } from "./task-bits";
import { useTaskEdits } from "./use-task-edits";

/** One task as a row with a tick box: used on My Tasks and Studio Tasks. */
export function TaskRowItem({ task, today, showOwner, onDone }: { task: TaskView; today: string; showOwner?: boolean; onDone: (task: TaskView) => void }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 px-6 py-3 sm:px-8">
      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center pointer-fine:size-8">
        <input type="checkbox" checked={task.status === "done"} aria-label={`Mark done: ${task.title}`} className="size-5 accent-[var(--foreground)]" onChange={() => onDone(task)} />
      </label>
      <div className="min-w-0 flex-1 basis-60">
        <Link href={`/projects/${task.projectId}/tasks/${task.id}`} className="inline-flex min-h-11 items-center font-medium break-words underline-offset-4 hover:underline pointer-fine:min-h-8">
          {task.title}
        </Link>
        <p className="text-sm text-muted-foreground">
          <Link href={`/projects/${task.projectId}/tasks`} className="underline-offset-4 hover:underline">
            {task.projectName}
          </Link>
          {task.phaseName ? `, ${task.phaseName}` : ""}
          {showOwner ? `, ${task.owner ?? "nobody assigned"}` : ""}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <SubtaskProgress done={task.subtasksDone} total={task.subtasksTotal} />
          <LinkChips links={task.links} max={1} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <DueText task={task} today={today} long />
        <TaskFacts status={task.status} priority={task.priority} />
      </div>
    </li>
  );
}

/**
 * My Tasks: everything assigned to the signed-in person across every project, in Overdue, Today, This Week, Later
 * and No Date, with a line to add a task to any project.
 */
export function MyTasks({ tasks, projects, userId, today, now }: { tasks: TaskView[]; projects: { id: string; name: string }[]; userId: string; today: string; now: string }) {
  const { view, save, error } = useTaskEdits(tasks);
  const groups = groupMyTasks(view, new Date(now));
  const done = (task: TaskView) => save({ [task.id]: { status: "done" } }, () => setTaskDone(task.id, true));
  return (
    <section aria-label="My tasks" data-guide="tasks.list" className="grid gap-6">
      <div className="rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <h2 className="mb-3 text-[1.5rem] leading-tight">Add a Task for Yourself</h2>
        {projects.length ? <QuickAdd label="Add a task for yourself" projects={projects} assigneeId={userId} placeholder="What needs doing" /> : <p className="text-muted-foreground">Add a project first. Tasks belong to a project.</p>}
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {groups.length ? (
        groups.map((group) => (
          <section key={group.bucket} aria-label={group.label} className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <h2 className="flex flex-wrap items-baseline gap-3 px-6 pt-5 pb-3 text-[1.5rem] leading-tight sm:px-8">
              {group.label}
              <span className="font-sans text-sm font-normal text-muted-foreground">
                {group.tasks.length} {group.tasks.length === 1 ? "task" : "tasks"}
              </span>
            </h2>
            <ul aria-label={`${group.label} tasks`} className="divide-y divide-border/70 border-t border-border/70">
              {group.tasks.map((task) => (
                <TaskRowItem key={task.id} task={task} today={today} onDone={done} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <EmptyState icon={ListChecks} title="Nothing Assigned to You">
          Tasks given to you on any project show here, sorted by when they are due.
        </EmptyState>
      )}
    </section>
  );
}

/** Studio Tasks: the filtered list of everyone's tasks, each with a tick box. */
export function StudioTaskList({ tasks, today }: { tasks: TaskView[]; today: string }) {
  const { view, save, error } = useTaskEdits(tasks);
  const toggle = (task: TaskView) => save({ [task.id]: { status: task.status === "done" ? "todo" : "done" } }, () => setTaskDone(task.id, task.status !== "done"));
  if (!view.length) return <EmptyState icon={ListChecks} title="No Tasks Match">Change the filters above, or clear them to see every open task.</EmptyState>;
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      {error ? (
        <p role="alert" className="px-6 pt-4 text-sm font-medium text-destructive sm:px-8">
          {error}
        </p>
      ) : null}
      <ul aria-label="Studio tasks" className="divide-y divide-border/70">
        {view.map((task) => (
          <TaskRowItem key={task.id} task={task} today={today} showOwner onDone={toggle} />
        ))}
      </ul>
    </div>
  );
}
