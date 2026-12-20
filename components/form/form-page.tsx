"use client";

import { ArrowDown, ArrowUp, Check, Plus, X } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState, type FormEventHandler, type KeyboardEvent, type ReactNode } from "react";
import { FormProvider, get, useController, useFormContext, useFormState, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { FieldLayoutProvider, FieldSectionContext, fieldGrid, FormError, HintTip } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TipKey } from "@/lib/help/tips";
import { cn } from "@/lib/utils";

// The one layout every full page form shares: titled sections of fields in two columns, an optional summary at
// the side, and one bar of actions that stays within reach. See docs/reference/forms.md.

const leaveQuestion = "You have unsaved changes. Leave without saving them?";

type PageContext = { cancel?: () => void; embedded?: boolean; layout?: "stacked" | "rows" | "settings" };
const FormPageContext = createContext<PageContext>({});

/**
 * A form laid out as a page. Ctrl or Cmd with S or Enter saves from anywhere in the form. Escape cancels when
 * nothing has been changed. Closing or reloading the tab with unsaved changes asks first.
 */
export function FormPage<T extends FieldValues>({
  form,
  onSubmit,
  onCancel,
  label,
  aside,
  embedded,
  layout: layoutAsked = "stacked",
  hints,
  children,
  className,
  bodyClassName,
}: {
  form: UseFormReturn<T>;
  onSubmit: FormEventHandler<HTMLFormElement>;
  /** Where Cancel goes. Asked about first when there are unsaved changes. */
  onCancel?: () => void;
  /** The form's accessible name, when it needs one. */
  label?: string;
  /** A summary shown beside the form on wide screens only. It repeats nothing the form needs. */
  aside?: ReactNode;
  /** The form sits inside a panel that is already a card, so its sections are divided by lines and not drawn as cards. */
  embedded?: boolean;
  /**
   * `settings` is for settings and a record's details: each section's title and one line description sit in a
   * 14rem column on the left from 1024px up, and its fields flow beside it at their own widths, wrapping as they
   * need, with a hairline between sections and Cancel at the left of the action bar.
   * `rows` puts every field on a row of its own, label and hint in a 14rem column and the field on the right.
   * `stacked` (the default) puts labels above fields, two across in a section, for short forms.
   */
  layout?: "stacked" | "rows" | "settings";
  /** `tip` shows each field's hint as a question mark beside its label, so the rows of a short form line up. */
  hints?: "below" | "tip";
  children: ReactNode;
  className?: string;
  /** The grid the fields sit in, for a form that lays its fields out itself and has no sections. */
  bodyClassName?: string;
}) {
  const element = useRef<HTMLFormElement>(null);
  const layout = layoutAsked;
  const { isDirty, isSubmitting } = form.formState;
  const unsaved = isDirty && !isSubmitting;

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const cancel = onCancel
    ? () => {
        if (unsaved && !window.confirm(leaveQuestion)) return;
        onCancel();
      }
    : undefined;

  const keyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if ((event.metaKey || event.ctrlKey) && (event.key === "s" || event.key === "S" || event.key === "Enter")) {
      event.preventDefault();
      if (!isSubmitting) element.current?.requestSubmit();
      return;
    }
    // Escape first closes whatever is open, such as a list of suggestions or a help tip. Only with nothing open
    // and nothing changed does it leave the form.
    if (event.key !== "Escape" || event.defaultPrevented || isDirty || !onCancel) return;
    if (!element.current?.contains(event.target as Node) || element.current.querySelector('[aria-expanded="true"]')) return;
    onCancel();
  };

  return (
    <FormProvider {...form}>
      <FormPageContext.Provider value={{ cancel, embedded, layout }}>
        <FieldLayoutProvider rows={layout === "rows"} flow={layout === "settings"} hints={hints}>
        <form
          ref={element}
          onSubmit={onSubmit}
          onKeyDown={keyDown}
          noValidate
          aria-label={label}
          // Fields scroll clear of the action bar when they take the focus, so it never covers what is being typed.
          className={cn("grid items-start gap-5 [&_input]:scroll-mb-28 [&_select]:scroll-mb-28 [&_textarea]:scroll-mb-28", aside ? "xl:grid-cols-[minmax(0,48rem)_17rem] xl:gap-x-6" : embedded ? "" : layout !== "stacked" ? "max-w-[60rem]" : "max-w-3xl", className)}
        >
          <div className={cn("grid min-w-0", bodyClassName ?? (layout !== "stacked" && embedded ? "gap-0" : "gap-4"))}>{children}</div>
          {aside ? <div className="min-w-0 max-xl:hidden xl:sticky xl:top-6">{aside}</div> : null}
        </form>
        </FieldLayoutProvider>
      </FormPageContext.Provider>
    </FormProvider>
  );
}

/**
 * A titled group of fields on a card. Fields sit two across from tablet width up. Wrap a field in `Wide` to give
 * it the full width, which suits addresses and long text. A field whose label is the same as the section title
 * shows no label of its own, so a Notes box in a Notes section does not say Notes twice.
 */
export function FormSection({ title, description, columns = 2, children, className, "data-guide": guide }: { title: string; description?: string; columns?: 1 | 2; children: ReactNode; className?: string; "data-guide"?: string }) {
  const { embedded, layout } = useContext(FormPageContext);
  const fields = <FieldSectionContext.Provider value={{ title }}>{children}</FieldSectionContext.Provider>;
  if (layout === "settings" || layout === "rows") {
    // A hairline and 24px above and below each section. From 1024px up the title sits in a 12rem column and the
    // fields in a regular two column grid beside it.
    return (
      <fieldset data-guide={guide} className={cn("min-w-0 border-t border-border/70 py-6 first:border-t-0 first:pt-0 lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-x-8", className)}>
        <legend className="sr-only">{title}</legend>
        <div className="min-w-0 pb-4 lg:pb-0">
          <SectionHeading title={title} description={description} />
        </div>
        <div className={cn(fieldGrid, columns === 1 && "sm:grid-cols-1")}>{fields}</div>
      </fieldset>
    );
  }
  // Every section uses the same tight two column grid, with its title above the fields.
  return (
    <fieldset data-guide={guide} className={cn(embedded ? "min-w-0 border-t border-border/70 py-6 first:border-t-0 first:pt-0" : cardSection, className)}>
      <legend className="sr-only">{title}</legend>
      <SectionHeading title={title} description={description} />
      <FieldLayoutProvider flow>
        <div className={cn(fieldGrid, "pt-4", columns === 1 && "sm:grid-cols-1")}>{fields}</div>
      </FieldLayoutProvider>
    </fieldset>
  );
}

const cardSection = "min-w-0 rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-7 sm:py-6";
// Descriptions longer than this would wrap in the 12rem title column, so on wide screens they move into a help tip.
const shortDescription = 30;

/** A section's title, 15px medium, with one muted line under it. A longer description is a help tip on wide screens. */
function SectionHeading({ title, description }: { title: string; description?: string }) {
  const long = (description?.length ?? 0) > shortDescription;
  return (
    <div className="min-w-0">
      <div className="flex min-h-6 items-center gap-1.5">
        <p aria-hidden className="text-[15px] font-medium leading-tight">
          {title}
        </p>
        {description && long ? (
          <span className="flex max-lg:hidden">
            <HintTip text={description} label={`About ${title}`} />
          </span>
        ) : null}
      </div>
      {description ? <p className={cn("text-[13px] leading-snug text-muted-foreground", long ? "lg:hidden" : "lg:truncate")}>{description}</p> : null}
    </div>
  );
}

/**
 * Two short fields side by side, such as Phone and Account Number, in the settings layout. Each takes half the row
 * and keeps to its own size within it. On a phone they stack.
 */
export function FieldPair({ children }: { children: ReactNode; className?: string }) {
  // The settings grid already sets short fields two across, so a pair only keeps them next to each other in order.
  return <>{children}</>;
}

/** A field that takes the full width of its section. */
export function Wide({ children, className }: { children: ReactNode; className?: string }) {
  const { layout } = useContext(FormPageContext);
  // In the settings grid anything that is not a one column field already takes both columns.
  return <div className={cn("min-w-0", (layout === "stacked" || layout === undefined) && "sm:col-span-2", className)}>{children}</div>;
}

/**
 * Save and Cancel together, on the right. On a long form the bar stays at the bottom of the screen until the end
 * of the form is reached. It says when there are unsaved changes and shows the form's own error. In the rows
 * layout Cancel, or a link back, sits on the left instead.
 *
 * With `requireChanges` there is no Save until something has changed. In its place the bar says No Changes, or
 * Saved with a tick just after a save, so a saved form never shows a greyed out button that looks broken.
 */
export function FormActions({
  submitLabel,
  busyLabel = "Saving",
  error,
  sticky = true,
  requireChanges,
  cancelLabel = "Cancel",
  back,
  align = "end",
  children,
}: {
  /** start puts the save button on the left, for settings cards that stack down a page. */
  align?: "start" | "end";
  /** Named for the thing being saved, such as Save Project. */
  submitLabel: string;
  busyLabel?: string;
  error?: string | null;
  /** Off for short forms and for pages that hold several forms. */
  sticky?: boolean;
  /** No Save until something has changed. For settings and records that are already saved. */
  requireChanges?: boolean;
  cancelLabel?: string;
  /** A link out of the form, such as back to a list, for a form that has no Cancel. Asks first when there are unsaved changes. */
  back?: { href: string; label: string };
  /** Other quiet actions, shown before Cancel. Never anything that deletes. */
  children?: ReactNode;
}) {
  const { cancel, embedded, layout } = useContext(FormPageContext);
  const { isDirty, isSubmitting } = useFormState();
  const saved = useJustSaved(isDirty, isSubmitting);
  const idle = requireChanges && !isDirty && !isSubmitting;
  const left = layout === "rows" || layout === "settings";

  const leave = cancel ? (
    <Button type="button" variant="ghost" className="pointer-coarse:h-11" disabled={isSubmitting} onClick={cancel}>
      {cancelLabel}
    </Button>
  ) : back ? (
    <Link
      href={back.href}
      className="inline-flex h-10 items-center rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-11 dark:hover:bg-muted/50"
      onClick={(event) => {
        if (isDirty && !window.confirm(leaveQuestion)) event.preventDefault();
      }}
    >
      {back.label}
    </Link>
  ) : null;

  const submit = idle ? (
    <NothingToSave saved={saved} />
  ) : (
    <Button type="submit" className="pointer-coarse:h-11" disabled={isSubmitting} aria-busy={isSubmitting || undefined}>
      {isSubmitting ? busyLabel : submitLabel}
    </Button>
  );

  if (align === "start") {
    return (
      <div data-slot="save-bar" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-4">
        {submit}
        {children}
        {leave}
        <FormError message={error} />
        {isDirty && !isSubmitting ? (
          <p role="status" className="text-sm text-muted-foreground">
            Unsaved Changes
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-slot="save-bar"
      className={cn(
        "flex flex-wrap items-center justify-end gap-x-3 gap-y-2",
        !sticky && "border-t border-border/70 pt-4",
        sticky && "sticky bottom-0 z-20 border-t border-border/70 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur",
        // On a page the bar runs to the screen edges on a phone. Inside a panel it runs to the panel's edges.
        sticky && (embedded ? "-mx-6 bg-card/95 px-6 supports-[backdrop-filter]:bg-card/85 sm:-mx-8 sm:px-8" : "-mx-5 bg-background/95 px-5 supports-[backdrop-filter]:bg-background/85 sm:mx-0 sm:px-1"),
      )}
    >
      {left && leave ? <div className={cn("flex items-center", cancel ? "-ml-5" : "-ml-3")}>{leave}</div> : null}
      <div className="mr-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <FormError message={error} />
        {isDirty && !isSubmitting ? (
          <p role="status" className="text-sm text-muted-foreground">
            Unsaved Changes
          </p>
        ) : null}
      </div>
      {children}
      {left ? null : leave}
      {submit}
    </div>
  );
}

// True from the end of a save that went through until something is changed again.
function useJustSaved(isDirty: boolean, isSubmitting: boolean) {
  const [saved, setSaved] = useState(false);
  const [wasSubmitting, setWasSubmitting] = useState(isSubmitting);
  if (isSubmitting !== wasSubmitting) {
    setWasSubmitting(isSubmitting);
    setSaved(!isSubmitting && !isDirty);
  }
  if (saved && isDirty) setSaved(false);
  return saved;
}

// Shown where Save would be when there is nothing to save: quiet words, never a greyed out button.
function NothingToSave({ saved, className }: { saved: boolean; className?: string }) {
  return (
    <p role="status" className={cn("inline-flex h-10 items-center gap-1.5 text-sm text-muted-foreground pointer-coarse:h-11", className)}>
      {saved ? (
        <>
          <Check aria-hidden className="size-4" strokeWidth={2} />
          Saved
        </>
      ) : (
        "No Changes"
      )}
    </p>
  );
}

/**
 * The Save button for a form that is already saved and has its own layout, outside FormActions. Until something
 * changes it says No Changes, or Saved with a tick just after a save, in place of a greyed out button.
 * `blocked` keeps the button off while there are changes that cannot be saved yet, such as a value still wrong.
 */
export function SaveButton({ label, busyLabel = "Saving", blocked, size, variant, className }: { label: string; busyLabel?: string; blocked?: boolean; size?: "default" | "sm" | "lg"; variant?: "default" | "outline"; className?: string }) {
  const { isDirty, isSubmitting } = useFormState();
  const saved = useJustSaved(isDirty, isSubmitting);
  if (!isDirty && !isSubmitting) return <NothingToSave saved={saved} className={cn(size === "lg" && "h-12", size === "sm" && "h-8", className)} />;
  return (
    <Button type="submit" size={size} variant={variant} className={className} disabled={isSubmitting || blocked} aria-busy={isSubmitting || undefined}>
      {isSubmitting ? busyLabel : label}
    </Button>
  );
}

/** Figures worked out from the form as it is filled in, such as a budget with and without GST. */
export function FormSummary({ title, items, note }: { title: string; items: { label: string; value: string; sub?: string }[]; note?: string }) {
  return (
    <aside aria-label={title} className="rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <h2 className="font-heading text-[1.35rem] leading-tight">{title}</h2>
      <dl className="mt-3 grid gap-y-3">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[13px] text-muted-foreground">{item.label}</dt>
            <dd className="mt-0.5 text-[15px] font-medium">{item.value}</dd>
            {item.sub ? <p className="text-[13px] text-muted-foreground">{item.sub}</p> : null}
          </div>
        ))}
      </dl>
      {note ? <p className="mt-4 border-t border-border/70 pt-3 text-[13px] leading-relaxed text-muted-foreground">{note}</p> : null}
    </aside>
  );
}

const lines = (value: string | undefined) => (value ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
const iconButton = "flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 pointer-coarse:size-11";

/**
 * A list kept as one item per line, edited as rows that can be added, removed and put in order. The value saved
 * is the same text as before: the items joined by new lines. Enter adds a row under the one being typed in.
 */
export function RowList<T extends FieldValues>({
  name,
  label,
  tip,
  hint,
  addLabel = "Add Item",
  itemName = "item",
  placeholder,
  maxItemLength = 300,
}: {
  name: Path<T>;
  label: string;
  tip?: TipKey;
  hint?: string;
  addLabel?: string;
  /** What one row is called in the names of its buttons, such as "scope item". */
  itemName?: string;
  placeholder?: string;
  maxItemLength?: number;
}) {
  const id = useId();
  // A list of rows always keeps its label above it, in every layout.
  const asRows = false;
  const { control, formState } = useFormContext<T>();
  const { field } = useController({ control, name });
  const error = (get(formState.errors, name) as { message?: string } | undefined)?.message;
  const saved = lines(field.value as string).join("\n");
  const [rows, setRows] = useState(() => lines(field.value as string));
  // The form was reset or filled from elsewhere: show what it holds now.
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    if (lines(rows.join("\n")).join("\n") !== saved) setRows(lines(saved));
  }
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (index: number) => requestAnimationFrame(() => inputs.current[index]?.focus());

  const commit = (next: string[]) => {
    setRows(next);
    const joined = lines(next.join("\n")).join("\n");
    setSeen(joined);
    field.onChange(joined);
  };
  const add = (after = rows.length - 1) => {
    commit([...rows.slice(0, after + 1), "", ...rows.slice(after + 1)]);
    focus(after + 1);
  };
  const remove = (index: number) => {
    commit(rows.filter((_, i) => i !== index));
    focus(Math.max(0, index - 1));
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    commit(next);
    focus(index + by);
  };

  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} className={cn("grid min-w-0", asRows ? "@xl:grid-cols-[16rem_minmax(0,1fr)] @xl:gap-x-8" : "gap-1.5 pb-4")}>
      <div className={cn("grid content-start gap-0.5", asRows && "pb-1.5 @xl:pb-0 @xl:pt-2.5")}>
        <div className="flex min-h-6 items-center gap-1.5">
          <span id={`${id}-label`} className="text-sm font-medium leading-none">
            {label}
          </span>
          {tip ? <HelpTip tip={tip} /> : null}
        </div>
        {asRows && hint ? (
          <p id={`${id}-hint`} className="text-[13px] leading-snug text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
      <div className="grid min-w-0 max-w-[34rem] gap-1.5">
      {rows.length ? (
        <ol className="grid gap-1.5">
          {rows.map((row, index) => (
            <li key={index} className="flex items-center gap-1">
              <span aria-hidden className="w-6 shrink-0 text-right text-[13px] text-muted-foreground max-sm:hidden">
                {index + 1}.
              </span>
              <Input
                ref={(node) => {
                  inputs.current[index] = node;
                }}
                value={row}
                maxLength={maxItemLength}
                autoComplete="off"
                placeholder={placeholder}
                aria-label={`${label}, ${itemName} ${index + 1}`}
                aria-invalid={error ? true : undefined}
                className="bg-card"
                onChange={(event) => commit(rows.map((r, i) => (i === index ? event.target.value : r)))}
                onBlur={field.onBlur}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
                    event.preventDefault();
                    if (row.trim()) add(index);
                  }
                  if (event.key === "Backspace" && row === "" && rows.length > 1) {
                    event.preventDefault();
                    remove(index);
                  }
                }}
              />
              <button type="button" className={cn(iconButton, "max-sm:hidden")} disabled={index === 0} aria-label={`Move ${itemName} ${index + 1} up`} onClick={() => move(index, -1)}>
                <ArrowUp aria-hidden className="size-4" strokeWidth={1.7} />
              </button>
              <button type="button" className={cn(iconButton, "max-sm:hidden")} disabled={index === rows.length - 1} aria-label={`Move ${itemName} ${index + 1} down`} onClick={() => move(index, 1)}>
                <ArrowDown aria-hidden className="size-4" strokeWidth={1.7} />
              </button>
              <button type="button" className={iconButton} aria-label={`Remove ${itemName} ${index + 1}`} onClick={() => remove(index)}>
                <X aria-hidden className="size-4" strokeWidth={1.7} />
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="flex min-h-[1.125rem] flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Button type="button" variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => add()}>
          <Plus aria-hidden />
          {addLabel}
        </Button>
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-destructive">
            {error}
          </p>
        ) : hint && !asRows ? (
          <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
      </div>
    </div>
  );
}
