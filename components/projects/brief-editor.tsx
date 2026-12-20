"use client";

import { Check, ChevronDown, CircleAlert, CircleCheck, ClipboardList, FileText, Pencil, ShieldCheck, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { saveProject } from "@/app/(app)/projects/actions";
import { CardHeader, cardSurface, countOf } from "@/components/projects/workspace/card-header";
import { smallAction } from "@/components/projects/workspace/ui";
import { cn } from "@/lib/utils";
import type { ProjectInput } from "@/lib/validation/projects";

type Key = "brief" | "scope" | "constraints";

/** How many items a list shows before Show All, so the two columns end at about the same height. */
const LIST_PREVIEW = 6;

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);

/** The design brief as prose: the first sentence leads in the heading face, the rest reads as body text. */
function Prose({ text }: { text: string }) {
  const end = text.search(/[.!?](\s|$)/);
  const lead = end < 0 ? text : text.slice(0, end + 1);
  const rest = end < 0 ? "" : text.slice(end + 1).trim();
  return (
    <div className="max-w-prose">
      <p className="font-heading text-[1.25rem] leading-snug">{lead}</p>
      {rest ? <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-foreground/85">{rest}</p> : null}
    </div>
  );
}

/** A list, one compact row per item, each with an icon. */
function Checklist({ items, avoid }: { items: string[]; avoid?: boolean }) {
  const Icon = avoid ? CircleAlert : CircleCheck;
  return (
    <ul className="divide-y divide-foreground/[0.06]">
      {items.map((l, i) => (
        <li key={`${l}-${i}`} className="flex items-start gap-2.5 py-2 text-sm leading-snug first:pt-0 last:pb-0">
          <Icon aria-hidden className={cn("mt-px size-4 shrink-0", avoid ? "text-clay" : "text-sage")} strokeWidth={1.8} />
          <span className="min-w-0">{l}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One part of the brief: shown formatted, and changed in place. Click it (or Edit) to type, then click away; it
 * saves by itself and shows Saved. Escape puts it back.
 */
function Section({
  title,
  icon,
  count,
  guide,
  hint,
  value,
  empty,
  onSave,
  after,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  count?: string | null;
  guide: string;
  hint: string;
  value: string;
  empty: string;
  onSave: (next: string) => Promise<string | null>;
  after?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(timer);
  }, [state]);

  const open = () => (setDraft(value), setEditing(true));
  const save = async () => {
    if (draft.trim() === value.trim()) return setEditing(false);
    setState("saving");
    const problem = await onSave(draft);
    if (problem) {
      setState("idle");
      return setError(problem);
    }
    setError(null);
    setState("saved");
    setEditing(false);
  };

  const status = (
    <span role="status" className="text-[13px]">
      {state === "saving" ? (
        <span className="text-muted-foreground">Saving</span>
      ) : state === "saved" ? (
        <span className="inline-flex items-center gap-1 font-medium text-sage">
          <Check aria-hidden className="size-4" strokeWidth={2.4} />
          Saved
        </span>
      ) : null}
    </span>
  );

  return (
    <section aria-labelledby={`${id}-title`} data-guide={guide} className={cn(cardSurface, "rise p-5", className)}>
      <CardHeader
        id={`${id}-title`}
        icon={icon}
        title={title}
        count={editing ? null : count}
        status={status}
        action={
          !editing ? (
            <button type="button" className={smallAction} onClick={open}>
              <Pencil aria-hidden />
              Edit<span className="sr-only"> {title}</span>
            </button>
          ) : null
        }
      />
      {editing ? (
        <div className="grid gap-2">
          <label htmlFor={id} className="sr-only">
            {title}
          </label>
          <textarea
            id={id}
            autoFocus
            value={draft}
            maxLength={10000}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDraft(value);
                setError(null);
                setEditing(false);
              }
            }}
            rows={6}
            className="block min-h-32 w-full resize-none rounded-md border border-input bg-background/60 px-3 py-2 text-[15px] leading-relaxed [field-sizing:content]"
          />
          <p className="text-[13px] text-muted-foreground">{hint} Saves when you click away.</p>
        </div>
      ) : value.trim() ? (
        <>
          <button type="button" onClick={open} className="-mx-2 block w-[calc(100%+1rem)] cursor-text rounded-lg px-2 py-1 text-left transition-colors hover:bg-muted/40" aria-label={`Change the ${title}`}>
            {children}
          </button>
          {after}
        </>
      ) : (
        <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {empty}
          <button type="button" className={smallAction} onClick={() => (setDraft(""), setEditing(true))}>
            <Pencil aria-hidden />
            Add {title}
          </button>
        </p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** Scope of Work or Constraints and Must Haves: compact rows, and Show All once there are more than six. */
function ListSection({ title, icon, guide, value, empty, avoid, onSave, className }: { title: string; icon: LucideIcon; guide: string; value: string; empty: string; avoid?: boolean; onSave: (next: string) => Promise<string | null>; className?: string }) {
  const [all, setAll] = useState(false);
  const items = lines(value);
  const long = items.length > LIST_PREVIEW;
  const shown = long && !all ? items.slice(0, LIST_PREVIEW) : items;
  return (
    <Section
      title={title}
      icon={icon}
      guide={guide}
      count={items.length ? countOf(items.length, "item") : null}
      hint="One item per line."
      value={value}
      empty={empty}
      onSave={onSave}
      className={className}
      after={
        long ? (
          <button type="button" className={cn(smallAction, "mt-3")} aria-expanded={all} onClick={() => setAll((v) => !v)}>
            <ChevronDown aria-hidden className={cn("transition-transform", all && "rotate-180")} />
            {all ? "Show Fewer" : `Show All ${items.length}`}
          </button>
        ) : null
      }
    >
      <Checklist items={shown} avoid={avoid} />
    </Section>
  );
}

/**
 * The project brief, laid out to read and changed in place. On wide screens the design brief leads the wider left
 * column, with the style and rooms under it, and the scope and constraints sit in the right column. On a phone it
 * reads in order: brief, scope, constraints, style, rooms. `style` and `rooms` are cards drawn on the server.
 */
export function BriefEditor({ projectId, initial, style, rooms }: { projectId: string; initial: ProjectInput; style?: ReactNode; rooms?: ReactNode }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const saveField = (key: Key) => async (next: string) => {
    const updated = { ...values, [key]: next };
    const result = await saveProject(projectId, updated).catch(() => null);
    if (!result) return "That did not save. Check your connection and try again.";
    if (!result.ok) return "fieldErrors" in result && result.fieldErrors ? (Object.values(result.fieldErrors).flat()[0] ?? "Check the text and try again.") : "formError" in result ? String(result.formError) : "That did not save.";
    setValues(updated);
    router.refresh();
    return null;
  };
  // Each column is its own stack on wide screens, so a short card never leaves a hole beside a long one. On a phone
  // the columns dissolve (display: contents) and `order` puts the cards in reading order.
  const column = "contents lg:grid lg:content-start lg:gap-5";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-guide="brief.grid">
      <div className={column}>
        <Section title="Design Brief" icon={FileText} guide="brief.design" hint="What the client wants, in their words." value={values.brief} empty="No brief yet." onSave={saveField("brief")} className="order-1 lg:order-none">
          <Prose text={values.brief} />
        </Section>
        {style ? <div className="order-4 lg:order-none">{style}</div> : null}
        {rooms ? <div className="order-5 lg:order-none">{rooms}</div> : null}
      </div>
      <div className={column}>
        <ListSection title="Scope of Work" icon={ClipboardList} guide="brief.scope" value={values.scope} empty="No scope yet." onSave={saveField("scope")} className="order-2 lg:order-none" />
        <ListSection title="Constraints and Must Haves" icon={ShieldCheck} guide="brief.constraints" value={values.constraints} empty="Nothing added yet." onSave={saveField("constraints")} avoid className="order-3 lg:order-none" />
      </div>
    </div>
  );
}
