"use client";

import { Check, CircleCheck, Clock, type LucideIcon } from "lucide-react";
import { Explain } from "@/components/section/explain";
import { StatusLabel, type StatusTone } from "./status-label";
import { useState, type ReactNode } from "react";
import { useController, useFormContext, useFormState, type FieldValues, type Path } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The pieces every settings page is built from (see docs/design/section-pattern.md, Settings): a card with its
// status on the header row, a status strip, choice tiles for two to four options, a switch with a one line
// description, a numbered step, and a compact save bar at the foot of a card that says No Changes, Unsaved
// Changes or Saved.

/** One part of a status strip: a name, its state as coloured text with an icon, and one action. */
export function StatusItem({ label, state, tone, action }: { label: string; state: string; tone: "good" | "attention"; action?: ReactNode }) {
  const Icon = tone === "good" ? CircleCheck : Clock;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("inline-flex items-center gap-1.5 font-medium", tone === "good" ? "text-[var(--success)]" : "text-clay")}>
        <Icon aria-hidden className="size-4" strokeWidth={1.8} />
        {state}
      </span>
      {action ? <span className="text-sm [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4">{action}</span> : null}
    </div>
  );
}

/** A row of status items in one slim card. */
export function StatusStrip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="rise flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl bg-card px-5 py-3.5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      {children}
    </section>
  );
}

/** A numbered step in a setup card, with a short heading and its fields. */
export function Step({ n, title, id, children }: { n: number; title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="grid scroll-mt-24 gap-3 border-t border-border/70 py-5 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-2.5 font-sans text-[15px] font-semibold">
        <span aria-hidden className="flex size-6 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground/75 tabular-nums lining-nums">
          {n}
        </span>
        {title}
      </h3>
      <div className="grid gap-3 sm:pl-8">{children}</div>
    </section>
  );
}

/** hint is an optional short second line, such as "A light nudge". Give every option one or none, so tiles match. */
export type Choice<V extends string> = { value: V; label: string; line: string; icon: LucideIcon; note?: string; hint?: string };

/**
 * Two to four options as tiles, each with an icon and one line. A radio group underneath, so keys work as usual.
 * Tiles in a row are always the same height, and the icon, the name and the tick sit on the same first line.
 */
export function ChoiceTiles<T extends FieldValues, V extends string>({ name, legend, options, onPick }: { name: Path<T>; legend: string; options: Choice<V>[]; onPick?: (value: V) => void }) {
  const { control } = useFormContext<T>();
  const { field } = useController<T>({ name, control });
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className={cn("grid gap-2", options.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
        {options.map((o) => {
          const active = field.value === o.value;
          return (
            <label
              key={o.value}
              className={cn(
                "relative grid h-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-xl bg-card px-3.5 py-3 text-sm ring-1 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                active ? "ring-2 ring-foreground/70" : "ring-foreground/12 hover:ring-foreground/30",
              )}
            >
              <input
                type="radio"
                name={field.name}
                value={o.value}
                checked={active}
                onChange={() => {
                  field.onChange(o.value);
                  onPick?.(o.value);
                }}
                onBlur={field.onBlur}
                className="sr-only"
              />
              <o.icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.7} />
              <span className="min-w-0">
                <span className="block leading-5 font-medium">{o.label}</span>
                <span className="block leading-5 text-muted-foreground">{o.line}</span>
                {o.hint ? <span className="mt-0.5 block text-xs leading-4 text-muted-foreground/80">{o.hint}</span> : null}
                {o.note ? <span className="mt-1 block text-xs text-clay">{o.note}</span> : null}
              </span>
              {/* The tick keeps its place when not chosen, so the words never shift. */}
              <Check aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-foreground", active ? "opacity-100" : "opacity-0")} strokeWidth={2} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** An on or off switch. Its state is said in words beside it. */
export function SettingSwitch({ on, onChange, label, disabled }: { on: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="inline-flex min-h-11 shrink-0 items-center gap-3 rounded-md py-1 pl-1 pr-3 text-sm font-medium transition-colors disabled:opacity-60"
    >
      <span aria-hidden className={cn("relative h-6 w-10 rounded-full transition-colors", on ? "bg-foreground" : "bg-foreground/20")}>
        <span className={cn("absolute top-1 size-4 rounded-full bg-card shadow-sm transition-[left]", on ? "left-5" : "left-1")} />
      </span>
      {on ? "On" : "Off"}
    </button>
  );
}

/**
 * The save bar at the foot of a settings form. It stays in view while the form scrolls, and says whether there is
 * anything to save: No Changes, Unsaved Changes, or Saved just after a save.
 */
// `valid` is kept so callers need no change. Save is never held back for it: saving an invalid form shows what to fix.
// sticky={false} keeps the bar in its place at the foot of a short form, so it can never sit over a field.
export function SaveBar({ label, error, sticky = true }: { label: string; error?: string | null; valid?: boolean; sticky?: boolean }) {
  const { isDirty, isSubmitting } = useFormState();
  // Saved shows once a save finishes and leaves nothing changed, until the next change. Worked out while rendering,
  // from the last render's state, rather than in an effect.
  const [was, setWas] = useState({ submitting: isSubmitting, dirty: isDirty });
  const [saved, setSaved] = useState(false);
  if (was.submitting !== isSubmitting || was.dirty !== isDirty) {
    setWas({ submitting: isSubmitting, dirty: isDirty });
    if (was.submitting && !isSubmitting && !isDirty) setSaved(true);
    else if (isDirty && saved) setSaved(false);
  }
  const status = isSubmitting ? "Saving" : isDirty ? "Unsaved Changes" : saved ? "Saved" : "No Changes";
  return (
    <div
      data-slot="save-bar"
      className={cn(
        "-mx-5 -mb-5 mt-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-b-2xl border-t border-border/70 px-5 py-2.5 sm:-mx-6 sm:px-6",
        sticky ? "sticky bottom-0 z-10 bg-card/95 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur supports-[backdrop-filter]:bg-card/85" : "bg-card",
      )}
    >
      <div className="mr-auto flex min-w-0 flex-wrap items-center gap-3 text-sm">
        {error ? (
          <p role="alert" className="font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <p role="status" className={cn("inline-flex items-center gap-1.5", saved && !isDirty ? "text-[var(--success)]" : "text-muted-foreground")}>
          {saved && !isDirty ? <CircleCheck aria-hidden className="size-4" strokeWidth={1.8} /> : null}
          {status}
        </p>
      </div>
      {/* Nothing to save: the words on the left say so, and there is no greyed out button that looks broken. A change
          that is not valid yet can still be saved, which shows what needs fixing. */}
      {isDirty || isSubmitting ? (
        <Button type="submit" disabled={isSubmitting} aria-busy={isSubmitting || undefined}>
          {isSubmitting ? "Saving" : label}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A settings card: a small heading with its status on the right of the same row, one line under it, an optional
 * "How This Works" disclosure for anything longer, then its content. A form's SaveBar sits at the foot.
 */
export function SettingsCard({
  title,
  line,
  status,
  explain,
  action,
  id,
  children,
  className,
  guide,
}: {
  title: string;
  line?: ReactNode;
  status?: { tone: StatusTone; text: string };
  explain?: ReactNode;
  action?: ReactNode;
  id?: string;
  children?: ReactNode;
  className?: string;
  /** A Learn anchor, see content/learn/modules.ts. */
  guide?: string;
}) {
  return (
    <section id={id} aria-label={title} data-guide={guide} className={cn("rise flex scroll-mt-24 flex-col rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6", className)}>
      <header className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-1", children ? "mb-4" : "")}>
        <div className="min-w-0 flex-1">
          <h2 className="font-sans text-base font-semibold leading-6">{title}</h2>
          {line ? <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{line}</p> : null}
          {explain ? <Explain summary="How This Works">{explain}</Explain> : null}
        </div>
        {status || action ? (
          <div className="flex min-h-6 flex-wrap items-center gap-3 text-sm">
            {action}
            {status ? <StatusLabel tone={status.tone}>{status.text}</StatusLabel> : null}
          </div>
        ) : null}
      </header>
      {children}
    </section>
  );
}

/** A form inside a SettingsCard: it fills the card so its SaveBar sits at the card's foot. */
export const cardForm = "flex flex-1 flex-col";

/** An on or off setting as a row: a name and one line on the left, the switch on the right. */
export function SwitchRow({ label, line, on, onChange, disabled }: { label: string; line?: ReactNode; on: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {line ? <p className="text-[13px] text-muted-foreground">{line}</p> : null}
      </div>
      <SettingSwitch on={on} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}
