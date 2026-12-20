"use client";

import { BadgeCheck, ChevronDown, CircleDashed, ClipboardList, GripVertical, KeyRound, MoreHorizontal, Palette, Pencil, Plus, Presentation, Sofa, Trash2, Truck, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { deleteTemplate, duplicateTemplate, makeDefaultTemplate, saveTemplate } from "@/app/(app)/settings/project-templates/actions";
import { HelpIconLink } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { parseTags, priorityLabels, taskPriorities, type TaskPriority } from "@/lib/tasks/model";
import { allTasks, daysForPixels, dragPhase, lengthFrom, lengthIn, moveItem, preferredUnit, startFrom, startIn, templateMilestones, templateSpan, weeksText, weekTicks, type DragMode, type Unit } from "@/lib/tasks/template-layout";
import { accentSoft, stageAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { isPhase, phaseFor, phaseLabel, pickablePhases, stageForTemplatePhase } from "@/lib/projects/steps";
import type { Stage } from "@/lib/validation/projects";
import { templateSchema, type TemplateContent, type TemplatePhase, type TemplateTask } from "@/lib/validation/tasks";
import { control, failureText, fieldError, smallButton } from "./task-bits";

type Person = { id: string; name: string };
type Errors = Record<string, string>;
export type TemplateTab = "timeline" | "tasks" | "settings";
const tabs: { key: TemplateTab; label: string }[] = [
  { key: "timeline", label: "Timeline" },
  { key: "tasks", label: "Tasks" },
  { key: "settings", label: "Settings" },
];

const blankTask: TemplateTask = { title: "", notes: "", anchor: "phase", offsetDays: 7, durationDays: 0, priority: "normal", assignee: { kind: "designer" }, subtasks: [], tags: [] };
const blankPhase: TemplatePhase = { name: "", stage: null, startOffsetDays: null, lengthDays: null, tasks: [] };

const stageIcons: Record<Stage, LucideIcon> = { brief: ClipboardList, concept: Palette, selection: Sofa, presentation: Presentation, approved: BadgeCheck, ordering: Truck, complete: KeyRound };
const stageIcon = (stage: Stage | null) => (stage ? stageIcons[stage] : CircleDashed);
const barTone = (stage: Stage | null) => (stage ? accentSoft[stageAccent[stage]] : "bg-foreground/[0.07] text-foreground/80");
const phaseOf = (key: string) => key.match(/^content\.phases\.(\d+)\./)?.[1] ?? null;

/** Reads every problem with a template, keyed by where it is, such as "content.phases.0.tasks.1.title". */
function check(values: { name: string; description: string; content: TemplateContent }) {
  const parsed = templateSchema.safeParse(values);
  if (parsed.success) return { data: parsed.data, errors: {} as Errors };
  const errors: Errors = {};
  for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
  return { data: null, errors };
}

// Checklists and tags are kept as typed, and tidied into lists when the template is checked or saved.
const tidy = (name: string, description: string, phases: TemplatePhase[]) => ({ name, description, content: { phases: phases.map((p) => ({ ...p, tasks: p.tasks.map((t) => ({ ...t, subtasks: t.subtasks.map((s) => s.trim()).filter(Boolean), tags: parseTags(t.tags.join(",")) })) })) } });

/** A number field with its unit after it, so the label never has to say "in days". */
function NumberField({ id, label, value, onChange, suffix, error, placeholder, hideLabel, decimals }: { id: string; label: string; value: number | null; onChange: (value: number | null) => void; suffix?: ReactNode; error?: string; placeholder?: string; hideLabel?: boolean; decimals?: boolean }) {
  // What is typed is kept as text while typing, so "2." can become "2.5".
  const [text, setText] = useState(value == null ? "" : String(value));
  const [given, setGiven] = useState(value);
  if (given !== value) {
    setGiven(value);
    if (Number(text) !== value) setText(value == null ? "" : String(value));
  }
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-[13px] font-medium"}>
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-2">
        <input
          id={id}
          inputMode={decimals ? "decimal" : "numeric"}
          value={text}
          placeholder={placeholder}
          autoComplete="off"
          className={cn(control, "w-20 text-right")}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            const next = e.target.value.trim();
            if (next !== "" && !(decimals ? /^\d{0,4}(\.\d?)?$/ : /^\d{0,4}$/).test(next)) return;
            setText(next);
            onChange(next === "" || next === "." ? null : Number(next));
          }}
        />
        {suffix}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className={fieldError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Weeks or days, chosen beside the number. */
function UnitSelect({ label, unit, onChange }: { label: string; unit: Unit; onChange: (unit: Unit) => void }) {
  return (
    <select aria-label={label} value={unit} onChange={(e) => onChange(e.target.value as Unit)} className={cn(control, "w-auto pr-8")}>
      <option value="weeks">weeks</option>
      <option value="days">days</option>
    </select>
  );
}

// ----- The timeline across the top -----

const DAY_PX = 6;
const LABEL_PX = 176;

function TimelineChart({ phases, selected, onSelect, onChange }: { phases: TemplatePhase[]; selected: number; onSelect: (index: number) => void; onChange: (index: number, change: Partial<TemplatePhase>) => void }) {
  const span = templateSpan({ phases });
  const totalWeeks = Math.max(4, Math.ceil(span / 7) + 1);
  const width = totalWeeks * 7 * DAY_PX;
  const milestones = useMemo(() => {
    try {
      return templateMilestones({ phases });
    } catch {
      return [];
    }
  }, [phases]);
  const drag = useRef<{ index: number; mode: DragMode; x: number; from: Pick<TemplatePhase, "startOffsetDays" | "lengthDays"> } | null>(null);

  const begin = (e: ReactPointerEvent<HTMLElement>, index: number, mode: DragMode) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(index);
    drag.current = { index, mode, x: e.clientX, from: { startOffsetDays: phases[index].startOffsetDays, lengthDays: phases[index].lengthDays } };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveTo = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    onChange(d.index, dragPhase(d.from, d.mode, daysForPixels(e.clientX - d.x, DAY_PX)));
  };
  const end = () => {
    drag.current = null;
  };
  // The arrow keys move a focused bar a week. With Shift they change its length.
  const onKey = (e: KeyboardEvent<HTMLElement>, index: number) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onChange(index, dragPhase(phases[index], e.shiftKey ? "end" : "move", e.key === "ArrowRight" ? 7 : -7));
  };

  return (
    <section aria-label="Template timeline" data-guide="templates.timeline" className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-border/60 px-5 py-3 sm:px-6">
        <h2 className="font-heading text-[1.35rem] leading-none">Timeline</h2>
        <p className="text-sm text-muted-foreground">
          {span ? (
            <>
              <span className="font-medium text-foreground">{weeksText(span)}</span> from the project start. Drag a bar to move it, or its edges to change its length.
            </>
          ) : (
            "Give a phase a start and a length to see it here."
          )}
        </p>
      </header>
      <div className="overflow-x-auto overscroll-x-contain" data-scroll-x>
        <div className="relative px-5 pb-4 pt-2 sm:px-6" style={{ width: width + LABEL_PX + 48 }}>
          <div className="relative h-6 text-[11px] text-muted-foreground" style={{ width, marginLeft: LABEL_PX }}>
            {weekTicks(totalWeeks).map((w) => (
              <span key={w} className="absolute top-1" style={{ left: (w - 1) * 7 * DAY_PX }}>
                {w === 1 ? "Week 1" : w}
              </span>
            ))}
          </div>
          <ol aria-label="Phases on the timeline" className="relative grid gap-1.5">
            {phases.map((phase, i) => {
              const name = phase.name || `Phase ${i + 1}`;
              const start = phase.startOffsetDays ?? 0;
              const length = phase.lengthDays ?? 0;
              return (
                <li key={i} className="flex items-center">
                  <button type="button" onClick={() => onSelect(i)} className={cn("shrink-0 truncate pr-3 text-left text-[13px]", i === selected ? "font-semibold" : "text-foreground/80")} style={{ width: LABEL_PX }}>
                    {name}
                  </button>
                  <div className="relative h-8" style={{ width }}>
                    <div aria-hidden className="absolute inset-0 rounded-md bg-[repeating-linear-gradient(to_right,transparent,transparent_41px,var(--border)_41px,var(--border)_42px)] opacity-60" />
                    {phase.startOffsetDays != null ? (
                      <div
                        role="group"
                        tabIndex={0}
                        aria-label={`${name}, week ${Math.floor(start / 7) + 1}, ${weeksText(Math.max(length, 0))}. Arrow keys move it a week, Shift and the arrow keys change its length.`}
                        onKeyDown={(e) => onKey(e, i)}
                        onPointerDown={(e) => begin(e, i, "move")}
                        onPointerMove={moveTo}
                        onPointerUp={end}
                        onPointerCancel={end}
                        className={cn("absolute inset-y-0.5 flex cursor-grab touch-none select-none items-center overflow-hidden rounded-md px-2 text-[12px] font-medium outline-none ring-1 ring-inset ring-foreground/10 focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing", barTone(phase.stage), i === selected && "ring-2 ring-foreground/40")}
                        style={{ left: start * DAY_PX, width: Math.max(length, 1) * DAY_PX }}
                      >
                        <span aria-hidden className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" onPointerDown={(e) => begin(e, i, "start")} onPointerMove={moveTo} onPointerUp={end} />
                        <span className="truncate">{length >= 14 ? weeksText(length) : ""}</span>
                        <span aria-hidden className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" onPointerDown={(e) => begin(e, i, "end")} onPointerMove={moveTo} onPointerUp={end} />
                      </div>
                    ) : (
                      <span className="absolute inset-y-0 left-2 flex items-center text-[12px] text-muted-foreground">No dates</span>
                    )}
                  </div>
                </li>
              );
            })}
            {milestones.map((m) => (
              <span key={m.key} aria-hidden title={`${m.label}, week ${Math.floor(m.day / 7) + 1}`} className="pointer-events-none absolute -top-2 bottom-0 w-px bg-foreground/25" style={{ left: LABEL_PX + m.day * DAY_PX }}>
                <span className="absolute -left-[5px] -top-1 block size-2.5 rotate-45 bg-foreground/70" />
              </span>
            ))}
          </ol>
          {milestones.length ? (
            <p className="mt-3 flex flex-wrap gap-x-5 text-[12px] text-muted-foreground" style={{ marginLeft: LABEL_PX }}>
              {milestones.map((m) => (
                <span key={m.key} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="block size-2 rotate-45 bg-foreground/70" />
                  {m.label}, week {Math.floor(m.day / 7) + 1}
                </span>
              ))}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

// ----- Tasks -----

const rowColumns = "md:grid-cols-[minmax(0,1fr)_9.5rem_13rem_11rem_5.5rem]";
const rowColumnsWithPhase = "md:grid-cols-[minmax(0,1fr)_8rem_9.5rem_13rem_11rem_5.5rem]";

function TaskRow({ task, label, at, errors, team, onChange, onRemove, phaseName }: { task: TemplateTask; label: string; at: string; errors: Errors; team: Person[]; onChange: (change: Partial<TemplateTask>) => void; onRemove: () => void; phaseName?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const assignee = task.assignee.kind === "person" ? task.assignee.userId : task.assignee.kind;
  return (
    <li className="grid gap-3 rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.06] md:rounded-none md:bg-transparent md:p-0 md:ring-0">
      <div className={cn("grid items-start gap-3 md:items-center md:gap-2", phaseName !== undefined ? rowColumnsWithPhase : rowColumns)}>
        <div className="grid gap-1">
          <label htmlFor={`${id}-title`} className="text-[13px] font-medium md:sr-only">
            Task
          </label>
          <input id={`${id}-title`} value={task.title} maxLength={200} autoComplete="off" placeholder="What needs doing" className={control} aria-invalid={errors[`${at}.title`] ? true : undefined} aria-describedby={errors[`${at}.title`] ? `${id}-title-error` : undefined} onChange={(e) => onChange({ title: e.target.value })} />
          {errors[`${at}.title`] ? (
            <p id={`${id}-title-error`} role="alert" className={fieldError}>
              {errors[`${at}.title`]}
            </p>
          ) : null}
        </div>
        {phaseName !== undefined ? <p className="text-[13px] text-muted-foreground md:truncate">{phaseName}</p> : null}
        <NumberField id={`${id}-due`} label={`Due for ${label}`} hideLabel value={task.offsetDays} onChange={(v) => onChange({ offsetDays: v })} placeholder="None" error={errors[`${at}.offsetDays`]} suffix={<span className="text-[13px] text-muted-foreground">days</span>} />
        <div role="group" aria-label={`Due counted from, for ${label}`} className="inline-flex w-fit rounded-md bg-muted p-0.5 text-[12px]">
          {(["phase", "project"] as const).map((anchor) => (
            <button key={anchor} type="button" aria-pressed={task.anchor === anchor} onClick={() => onChange({ anchor })} className={cn("inline-flex h-10 items-center rounded px-2.5 font-medium pointer-fine:h-8", task.anchor === anchor ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}>
              {anchor === "phase" ? "Phase Start" : "Project Start"}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor={`${id}-who`} className="sr-only">
            Assigned to, for {label}
          </label>
          <select id={`${id}-who`} value={assignee} className={control} onChange={(e) => onChange({ assignee: e.target.value === "designer" ? { kind: "designer" } : e.target.value === "none" ? { kind: "none" } : { kind: "person", userId: e.target.value } })}>
            <option value="designer">Project Designer</option>
            <option value="none">Nobody</option>
            {team.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-end gap-1">
          <button type="button" aria-expanded={open} aria-label={`More for ${label}`} onClick={() => setOpen((o) => !o)} className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-fine:size-9">
            <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
          <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive pointer-fine:size-9">
            <Trash2 aria-hidden className="size-4" strokeWidth={1.7} />
          </button>
        </div>
      </div>
      {open ? (
        <div className="grid gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-3">
          <NumberField id={`${id}-takes`} label="Takes" value={task.durationDays} onChange={(v) => onChange({ durationDays: v ?? 0 })} error={errors[`${at}.durationDays`]} suffix={<span className="text-[13px] text-muted-foreground">days, 0 for one day</span>} />
          <div className="grid gap-1">
            <label htmlFor={`${id}-priority`} className="text-[13px] font-medium">
              Priority
            </label>
            <select id={`${id}-priority`} value={task.priority} className={control} onChange={(e) => onChange({ priority: e.target.value as TaskPriority })}>
              {taskPriorities.map((p) => (
                <option key={p} value={p}>
                  {priorityLabels[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${id}-tags`} className="text-[13px] font-medium">
              Tags
            </label>
            <input id={`${id}-tags`} value={task.tags.join(", ")} maxLength={300} placeholder="Words separated by commas" className={control} onChange={(e) => onChange({ tags: e.target.value.split(",").map((t) => t.trimStart()) })} />
          </div>
          <div className="grid gap-1 sm:col-span-3">
            <label htmlFor={`${id}-steps`} className="text-[13px] font-medium">
              Checklist, One Step per Line
            </label>
            <textarea id={`${id}-steps`} rows={3} value={task.subtasks.join("\n")} className="min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-sm" onChange={(e) => onChange({ subtasks: e.target.value.split("\n").slice(0, 30) })} />
          </div>
        </div>
      ) : null}
    </li>
  );
}

function TaskHeader({ withPhase }: { withPhase?: boolean }) {
  return (
    <div aria-hidden className={cn("hidden gap-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground md:grid", withPhase ? rowColumnsWithPhase : rowColumns)}>
      <span>Task</span>
      {withPhase ? <span>Phase</span> : null}
      <span>Due</span>
      <span>Counted From</span>
      <span>Assigned To</span>
      <span />
    </div>
  );
}

/** A quick add row: type a task and press Enter. */
function AddTask({ label, onAdd }: { label: string; onAdd: (title: string) => void }) {
  const id = useId();
  const [title, setTitle] = useState("");
  const add = () => {
    onAdd(title.trim());
    setTitle("");
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
      <label htmlFor={id} className="sr-only">
        New task for {label}
      </label>
      <input
        id={id}
        value={title}
        maxLength={200}
        placeholder="Add a task and press Enter"
        className={cn(control, "max-w-md flex-1")}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="button" className={smallButton} onClick={add}>
        <Plus aria-hidden className="size-4" />
        Add Task<span className="sr-only"> to {label}</span>
      </button>
    </div>
  );
}

// ----- The workspace -----

/**
 * Edits a project template: a timeline of its phases across the top, the phases down the side and the chosen phase's
 * settings and tasks beside them. Tabs show every task in one table, or the template's settings. Saving uses the same
 * save action as before, and nothing is saved until Save Template is pressed.
 */
export function TemplateWorkspace({ templateId, initial, team, isDefault, initialTab }: { templateId: string | null; initial: { name: string; description: string; content: TemplateContent }; team: Person[]; isDefault: boolean; initialTab: TemplateTab }) {
  const router = useRouter();
  const ids = useId();
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [phases, setPhases] = useState<TemplatePhase[]>(initial.content.phases);
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState<TemplateTab>(initialTab);
  const [editingName, setEditingName] = useState(!templateId);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(() => JSON.stringify(tidy(initial.name, initial.description, initial.content.phases)));
  const [justSaved, setJustSaved] = useState(false);
  const [phaseFilter, setPhaseFilter] = useState<number | "all">("all");
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const [dragging, setDragging] = useState<number | null>(null);

  const values = useMemo(() => tidy(name, description, phases), [name, description, phases]);
  const dirty = JSON.stringify(values) !== saved;
  const errors = useMemo(() => (tried ? check(values).errors : {}), [tried, values]);
  const usedStages = new Set(phases.flatMap((p) => (p.stage ? [p.stage] : [])));
  const current = Math.min(selected, Math.max(0, phases.length - 1));
  const phase = phases[current];

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Each tab has its own address, such as ?tab=tasks, without a trip to the server.
  const go = (next: TemplateTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "timeline") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };
  const edited = () => setJustSaved(false);
  const setPhase = (index: number, change: Partial<TemplatePhase>) => {
    edited();
    setPhases((all) => all.map((p, i) => (i === index ? { ...p, ...change } : p)));
  };
  const setTask = (pi: number, ti: number, change: Partial<TemplateTask>) => {
    edited();
    setPhases((all) => all.map((p, i) => (i === pi ? { ...p, tasks: p.tasks.map((t, j) => (j === ti ? { ...t, ...change } : t)) } : p)));
  };
  const removeTask = (pi: number, ti: number) => {
    edited();
    setPhases((all) => all.map((p, i) => (i === pi ? { ...p, tasks: p.tasks.filter((_, j) => j !== ti) } : p)));
  };
  const addTask = (pi: number, title: string) => {
    edited();
    setPhases((all) => all.map((p, i) => (i === pi ? { ...p, tasks: [...p.tasks, { ...blankTask, title }] } : p)));
  };
  const addPhase = () => {
    edited();
    setPhases((all) => [...all, { ...blankPhase, startOffsetDays: templateSpan({ phases: all }), lengthDays: 14 }]);
    setSelected(phases.length);
  };
  const removePhase = (index: number) => {
    edited();
    setPhases((all) => all.filter((_, i) => i !== index));
    setSelected((s) => Math.max(0, s >= index ? s - 1 : s));
  };
  const reorder = (from: number, to: number) => {
    edited();
    setPhases((all) => moveItem(all, from, to));
    setSelected(to);
  };
  const phaseHasErrors = (i: number) => Object.keys(errors).some((k) => phaseOf(k) === String(i));
  const unitOf = (key: string, days: number | null) => units[key] ?? preferredUnit(days);
  const setDefault = async () => {
    if (!templateId) return;
    const result = await makeDefaultTemplate(templateId).catch(() => null);
    if (!result || !result.ok) return void toast.error(failureText(result));
    toast.success("Set as the studio's default");
    router.refresh();
  };

  const save = async () => {
    setTried(true);
    setFormError(null);
    const checked = check(values);
    if (!checked.data) {
      const first = Object.keys(checked.errors).map(phaseOf).find((p) => p !== null);
      if (first != null) setSelected(Number(first));
      if (checked.errors.name) setEditingName(true);
      if (first != null && tab === "settings") go("timeline");
      return setFormError("Some details need fixing. Each one is marked.");
    }
    setBusy(true);
    const result = await saveTemplate(templateId, checked.data).catch(() => null);
    setBusy(false);
    if (!result || !result.ok) return setFormError(failureText(result));
    toast.success("Template saved");
    setSaved(JSON.stringify(values));
    setJustSaved(true);
    setTried(false);
    if (!templateId) router.replace(`/settings/project-templates/${result.id}`);
    else router.refresh();
  };

  const status = busy ? "Saving" : formError ? formError : dirty ? "Unsaved Changes" : justSaved ? "Saved" : "No Changes";
  const title = name.trim() || "New Template";
  const startUnit = phase ? unitOf(`start-${current}`, phase.startOffsetDays) : "weeks";
  const lengthUnit = phase ? unitOf(`length-${current}`, phase.lengthDays) : "weeks";

  return (
    <form
      aria-label="Project template"
      noValidate
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <header className="rise flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 basis-80">
          {editingName ? (
            <div className="grid max-w-xl gap-1">
              <label htmlFor={`${ids}-name`} className="text-[13px] font-medium">
                Template Name
              </label>
              <input
                id={`${ids}-name`}
                value={name}
                maxLength={80}
                placeholder="For example, Kitchen Renovation"
                className={cn(control, "h-11 font-heading text-[1.25rem] pointer-fine:h-11")}
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? `${ids}-name-error` : undefined}
                onChange={(e) => {
                  edited();
                  setName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && templateId && name.trim().length >= 2) {
                    e.preventDefault();
                    setEditingName(false);
                  }
                }}
              />
              {errors.name ? (
                <p id={`${ids}-name-error`} role="alert" className={fieldError}>
                  {errors.name}
                </p>
              ) : null}
            </div>
          ) : (
            <h1 className="flex min-w-0 items-center gap-2 text-[1.5rem] leading-tight sm:text-[1.75rem]">
              <span className="truncate">{title}</span>
              <button type="button" aria-label="Edit the Template Name" onClick={() => setEditingName(true)} className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-fine:size-9">
                <Pencil aria-hidden className="size-4" />
              </button>
            </h1>
          )}
          <p className="mt-1 line-clamp-1 max-w-2xl text-sm text-muted-foreground">{description.trim() || "No description yet. Add one under Settings."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {isDefault ? <span className="font-medium text-foreground/80">Default</span> : null}
          <HelpIconLink route="/settings/project-templates/[templateId]" />
          {templateId ? (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="More actions for this template" className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground ring-1 ring-foreground/10 hover:text-foreground pointer-fine:size-10">
                <MoreHorizontal aria-hidden className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onClick={async () => {
                    const result = await duplicateTemplate(templateId).catch(() => null);
                    if (!result || !result.ok) return void toast.error(failureText(result));
                    toast.success("Copied the last saved version");
                    router.push(`/settings/project-templates/${result.id}`);
                  }}
                >
                  Duplicate
                </DropdownMenuItem>
                {isDefault ? null : <DropdownMenuItem onClick={setDefault}>Set as Default</DropdownMenuItem>}
                <DropdownMenuItem className="text-destructive" onClick={() => go("settings")}>
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </header>

      <nav aria-label="Template" data-guide="templates.tabs" className="rise -mt-2 inline-flex w-fit max-w-full overflow-x-auto rounded-lg bg-muted p-1 text-sm">
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-current={tab === t.key ? "page" : undefined} onClick={() => go(t.key)} className={cn("inline-flex h-11 shrink-0 items-center rounded-md px-4 font-medium transition-colors pointer-fine:h-9", tab === t.key ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}>
            {t.label}
          </button>
        ))}
      </nav>

      {errors["content.phases"] ? (
        <p role="alert" className={fieldError}>
          {errors["content.phases"]}
        </p>
      ) : null}

      {tab === "timeline" ? (
        <div className="grid gap-6">
          <TimelineChart phases={phases} selected={current} onSelect={setSelected} onChange={setPhase} />
          <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <aside className="hidden rounded-2xl bg-card p-2 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] lg:sticky lg:top-6 lg:block">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Phases</p>
              <ol aria-label="Phases" data-guide="templates.phases" className="grid gap-0.5">
                {phases.map((p, i) => {
                  const Icon = stageIcon(p.stage);
                  const label = p.name || `Phase ${i + 1}`;
                  const on = i === current;
                  return (
                    <li
                      key={i}
                      onDragOver={(e) => {
                        if (dragging !== null) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragging !== null) reorder(dragging, i);
                        setDragging(null);
                      }}
                      className={cn("flex items-center gap-1 rounded-md", on ? "bg-foreground text-background" : "hover:bg-muted", dragging === i && "opacity-50")}
                    >
                      <button
                        type="button"
                        draggable
                        onDragStart={() => setDragging(i)}
                        onDragEnd={() => setDragging(null)}
                        aria-label={`Move ${label}. Use the up and down arrow keys.`}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" && i > 0) {
                            e.preventDefault();
                            reorder(i, i - 1);
                          } else if (e.key === "ArrowDown" && i < phases.length - 1) {
                            e.preventDefault();
                            reorder(i, i + 1);
                          }
                        }}
                        className={cn("inline-flex size-9 shrink-0 cursor-grab items-center justify-center rounded-md", on ? "text-background/70" : "text-muted-foreground")}
                      >
                        <GripVertical aria-hidden className="size-4" />
                      </button>
                      <button type="button" aria-current={on ? "true" : undefined} onClick={() => setSelected(i)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 pr-3 text-left text-[14px]">
                        <Icon aria-hidden className={cn("size-4 shrink-0", on ? "text-background/80" : "text-muted-foreground")} strokeWidth={1.7} />
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        {phaseHasErrors(i) ? <span className={cn("text-[12px] font-medium", on ? "text-background" : "text-destructive")}>Fix</span> : null}
                        <span className={cn("shrink-0 text-xs", on ? "text-background/70" : "text-muted-foreground")}>{p.lengthDays != null ? weeksText(p.lengthDays) : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <button type="button" className={cn(smallButton, "mt-2 w-full")} onClick={addPhase}>
                <Plus aria-hidden className="size-4" />
                Add Phase
              </button>
            </aside>

            <div className="grid min-w-0 gap-4">
              <div className="lg:hidden">
                <label htmlFor={`${ids}-phase`} className="text-[13px] font-medium">
                  Phase
                </label>
                <div className="mt-1 flex gap-2">
                  <select id={`${ids}-phase`} value={current} onChange={(e) => setSelected(Number(e.target.value))} className={control}>
                    {phases.map((p, i) => (
                      <option key={i} value={i}>
                        {p.name || `Phase ${i + 1}`}
                        {p.lengthDays != null ? `, ${weeksText(p.lengthDays)}` : ""}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={smallButton} onClick={addPhase}>
                    <Plus aria-hidden className="size-4" />
                    Add Phase
                  </button>
                </div>
              </div>
              {phase ? (
                <section aria-label={`Phase: ${phase.name || `Phase ${current + 1}`}`} className="grid gap-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
                  <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_auto]">
                    <div className="grid gap-1">
                      <label htmlFor={`${ids}-pname`} className="text-[13px] font-medium">
                        Phase Name
                      </label>
                      <input id={`${ids}-pname`} value={phase.name} maxLength={60} autoComplete="off" className={control} aria-invalid={errors[`content.phases.${current}.name`] ? true : undefined} onChange={(e) => setPhase(current, { name: e.target.value })} />
                      {errors[`content.phases.${current}.name`] ? (
                        <p role="alert" className={fieldError}>
                          {errors[`content.phases.${current}.name`]}
                        </p>
                      ) : null}
                    </div>
                    <div className="grid gap-1">
                      <label htmlFor={`${ids}-stage`} className="text-[13px] font-medium">
                        Stage
                      </label>
                      <select
                        id={`${ids}-stage`}
                        value={phase.stage ? phaseFor(phase.stage) : ""}
                        className={control}
                        onChange={(e) => {
                          // The six steps are shown. Design and Presentation each cover two stored stages, so the
                          // phase saves whichever of them no other phase has taken.
                          const step = isPhase(e.target.value) ? e.target.value : null;
                          const others = new Set([...usedStages].filter((s) => s !== phase.stage));
                          const stage = step ? stageForTemplatePhase(step, others, phase.stage) : null;
                          if (step && !stage) return;
                          // Choosing a stage names the phase after it when the phase has no name yet.
                          setPhase(current, { stage, ...(step && !phase.name ? { name: phaseLabel(step) } : {}) });
                        }}
                      >
                        <option value="">None, Our Own Phase</option>
                        {pickablePhases.map((s) => (
                          <option key={s.key} value={s.key} disabled={!stageForTemplatePhase(s.key, new Set([...usedStages].filter((u) => u !== phase.stage)), phase.stage)}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <NumberField
                      key={`start-${current}-${startUnit}`}
                      id={`${ids}-start`}
                      label={startUnit === "weeks" ? "Starts on Week" : "Starts on Day"}
                      value={startIn(phase.startOffsetDays, startUnit)}
                      decimals={startUnit === "weeks"}
                      placeholder="No date"
                      onChange={(v) => setPhase(current, { startOffsetDays: startFrom(v, startUnit) })}
                      error={errors[`content.phases.${current}.startOffsetDays`]}
                      suffix={<UnitSelect label="Start counted in" unit={startUnit} onChange={(u) => setUnits((all) => ({ ...all, [`start-${current}`]: u }))} />}
                    />
                    <NumberField
                      key={`length-${current}-${lengthUnit}`}
                      id={`${ids}-length`}
                      label="Length"
                      value={lengthIn(phase.lengthDays, lengthUnit)}
                      decimals={lengthUnit === "weeks"}
                      placeholder="None"
                      onChange={(v) => setPhase(current, { lengthDays: lengthFrom(v, lengthUnit) })}
                      error={errors[`content.phases.${current}.lengthDays`]}
                      suffix={<UnitSelect label="Length counted in" unit={lengthUnit} onChange={(u) => setUnits((all) => ({ ...all, [`length-${current}`]: u }))} />}
                    />
                  </div>

                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h2 className="font-heading text-[1.25rem] leading-tight">Tasks</h2>
                      <button type="button" className="inline-flex min-h-11 items-center gap-2 text-sm text-destructive underline-offset-4 hover:underline pointer-fine:min-h-0" onClick={() => removePhase(current)}>
                        <Trash2 aria-hidden className="size-4" strokeWidth={1.7} />
                        Remove Phase<span className="sr-only"> {phase.name}</span>
                      </button>
                    </div>
                    <TaskHeader />
                    <ol aria-label={`Tasks in ${phase.name || `Phase ${current + 1}`}`} className="grid gap-3 md:gap-2">
                      {phase.tasks.map((task, ti) => (
                        <TaskRow key={`${current}-${ti}`} task={task} label={task.title || `Task ${ti + 1}`} at={`content.phases.${current}.tasks.${ti}`} errors={errors} team={team} onChange={(c) => setTask(current, ti, c)} onRemove={() => removeTask(current, ti)} />
                      ))}
                    </ol>
                    {phase.tasks.length ? null : <p className="text-sm text-muted-foreground">No tasks in this phase yet.</p>}
                    {errors[`content.phases.${current}.tasks`] ? (
                      <p role="alert" className={fieldError}>
                        {errors[`content.phases.${current}.tasks`]}
                      </p>
                    ) : null}
                    <AddTask label={phase.name || `Phase ${current + 1}`} onAdd={(t) => addTask(current, t)} />
                  </div>
                </section>
              ) : (
                <p className="text-muted-foreground">No phases yet. Add one to start.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {tab === "tasks" ? (
        <section aria-label="Every task" className="grid gap-3 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-heading text-[1.35rem] leading-none">Every Task</h2>
            <div className="grid gap-1">
              <label htmlFor={`${ids}-filter`} className="text-[13px] font-medium">
                Show Phase
              </label>
              <select id={`${ids}-filter`} value={String(phaseFilter)} onChange={(e) => setPhaseFilter(e.target.value === "all" ? "all" : Number(e.target.value))} className={cn(control, "w-auto")}>
                <option value="all">All Phases</option>
                {phases.map((p, i) => (
                  <option key={i} value={i}>
                    {p.name || `Phase ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <TaskHeader withPhase />
          <ol aria-label="Every task" className="grid gap-3 md:gap-2">
            {allTasks({ phases })
              .filter((t) => phaseFilter === "all" || t.phase === phaseFilter)
              .map(({ phase: pi, index: ti, task }) => (
                <TaskRow key={`${pi}-${ti}`} task={task} label={task.title || `Task ${ti + 1}`} phaseName={phases[pi].name || `Phase ${pi + 1}`} at={`content.phases.${pi}.tasks.${ti}`} errors={errors} team={team} onChange={(c) => setTask(pi, ti, c)} onRemove={() => removeTask(pi, ti)} />
              ))}
          </ol>
          {phaseFilter !== "all" && phases[phaseFilter] ? <AddTask label={phases[phaseFilter].name || "this phase"} onAdd={(t) => addTask(phaseFilter, t)} /> : <p className="text-sm text-muted-foreground">Choose a phase above to add a task to it here.</p>}
        </section>
      ) : null}

      {tab === "settings" ? (
        <section aria-label="Template settings" className="grid max-w-2xl gap-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
          <div className="grid gap-1">
            <label htmlFor={`${ids}-sname`} className="text-[13px] font-medium">
              Name
            </label>
            <input id={`${ids}-sname`} value={name} maxLength={80} className={control} aria-invalid={errors.name ? true : undefined} onChange={(e) => (edited(), setName(e.target.value))} />
            {errors.name ? (
              <p role="alert" className={fieldError}>
                {errors.name}
              </p>
            ) : null}
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${ids}-desc`} className="text-[13px] font-medium">
              Description
            </label>
            <input id={`${ids}-desc`} value={description} maxLength={300} className={control} placeholder="A line to help the team choose the right template" onChange={(e) => (edited(), setDescription(e.target.value))} />
            {errors.description ? (
              <p role="alert" className={fieldError}>
                {errors.description}
              </p>
            ) : null}
          </div>
          {templateId ? (
            <>
              <div className="grid gap-2 border-t border-border/60 pt-4">
                <h2 className="text-[15px] font-semibold">Studio Default</h2>
                <p className="text-sm text-muted-foreground">{isDefault ? "This is the studio's default. Projects with dates, and projects from a signed agreement, are planned from it." : "Projects with dates, and projects from a signed agreement, are planned from the default template."}</p>
                {isDefault ? null : (
                  <button type="button" className={cn(smallButton, "justify-self-start")} onClick={setDefault}>
                    Set as Default
                  </button>
                )}
              </div>
              <div className="grid gap-2 border-t border-border/60 pt-4">
                <h2 className="text-[15px] font-semibold">Delete This Template</h2>
                <ConfirmInline
                  label="Delete Template"
                  ariaLabel={`Delete the template ${title}`}
                  confirmLabel="Delete the Template"
                  keepLabel="Keep the Template"
                  message="Projects already started from it keep their tasks."
                  onConfirm={async () => {
                    const result = await deleteTemplate(templateId).catch(() => null);
                    if (!result || !result.ok) return void toast.error(failureText(result));
                    toast.success("Template deleted");
                    router.push("/settings/project-templates");
                    router.refresh();
                  }}
                />
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <div data-guide="templates.save" className="sticky bottom-0 z-20 -mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-background/95 px-5 py-3 backdrop-blur sm:-mx-10 sm:px-10 xl:-mx-14 xl:px-14 print:hidden">
        <p role="status" aria-live="polite" className={cn("text-sm", formError ? "font-medium text-destructive" : dirty ? "font-medium text-foreground" : "text-muted-foreground")}>
          {status}
        </p>
        <div className="flex items-center gap-3">
          {dirty && templateId ? (
            <button
              type="button"
              className="inline-flex min-h-11 items-center text-sm underline underline-offset-4 pointer-fine:min-h-10"
              onClick={() => {
                const back = JSON.parse(saved) as { name: string; description: string; content: TemplateContent };
                setName(back.name);
                setDescription(back.description);
                setPhases(back.content.phases);
                setTried(false);
                setFormError(null);
              }}
            >
              Undo Changes
            </button>
          ) : null}
          <Button type="submit" size="lg" disabled={busy || (!dirty && Boolean(templateId))}>
            {busy ? "Saving" : "Save Template"}
          </Button>
        </div>
      </div>
    </form>
  );
}
