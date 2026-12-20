"use client";

import { Check, CircleCheck, CircleAlert, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { saveProject } from "@/app/(app)/projects/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ProjectInput } from "@/lib/validation/projects";

type Key = "brief" | "scope" | "constraints";

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);

/** The design brief as prose: the first sentence leads, in the heading face. */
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

/** A list, one item per line, each with an icon. */
function Checklist({ text, avoid }: { text: string; avoid?: boolean }) {
  const Icon = avoid ? CircleAlert : CircleCheck;
  return (
    <ul className="grid gap-2">
      {lines(text).map((l, i) => (
        <li key={`${l}-${i}`} className="flex items-start gap-2.5 text-[15px] leading-snug">
          <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", avoid ? "text-clay" : "text-sage")} strokeWidth={1.8} />
          <span>{l}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One part of the brief: shown formatted, and changed in place. Click it (or Edit) to type, then click away or
 * press Save; it saves by itself and shows Saved. Escape puts it back.
 */
function Section({ title, hint, value, empty, onSave, children }: { title: string; hint: string; value: string; empty: string; onSave: (next: string) => Promise<string | null>; children: ReactNode }) {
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

  return (
    <section aria-labelledby={`${id}-title`} className="rise rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-[1.2rem] leading-tight">
          {title}
        </h2>
        <span className="flex items-center gap-2">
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
          {!editing ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => (setDraft(value), setEditing(true))}>
              <Pencil aria-hidden className="size-3.5" strokeWidth={1.8} />
              Edit<span className="sr-only"> {title}</span>
            </Button>
          ) : null}
        </span>
      </div>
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
        <button type="button" onClick={() => (setDraft(value), setEditing(true))} className="block w-full cursor-text rounded-lg text-left transition-colors hover:bg-muted/40" aria-label={`Change the ${title}`}>
          {children}
        </button>
      ) : (
        <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {empty}
          <Button type="button" size="sm" variant="outline" onClick={() => (setDraft(""), setEditing(true))}>
            Add {title}
          </Button>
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

/** The project brief, laid out to read and changed in place: the design brief on the left, scope and constraints on the right. */
export function BriefEditor({ projectId, initial }: { projectId: string; initial: ProjectInput }) {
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
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Section title="Design Brief" hint="What the client wants, in their words." value={values.brief} empty="No brief yet." onSave={saveField("brief")}>
        <Prose text={values.brief} />
      </Section>
      <div className="grid gap-5">
        <Section title="Scope of Work" hint="One item per line." value={values.scope} empty="No scope yet." onSave={saveField("scope")}>
          <Checklist text={values.scope} />
        </Section>
        <Section title="Constraints and Must Haves" hint="One item per line." value={values.constraints} empty="Nothing added yet." onSave={saveField("constraints")}>
          <Checklist text={values.constraints} avoid />
        </Section>
      </div>
    </div>
  );
}
