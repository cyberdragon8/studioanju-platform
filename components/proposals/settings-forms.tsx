"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useFieldArray, useForm, useWatch, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { toast } from "sonner";
import { restoreStandardWording, saveClauseLibrary, saveOpeningWording } from "@/app/(app)/settings/proposals/actions";
import { applyServerErrors, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormActions, FormPage } from "@/components/form/form-page";
import { Button } from "@/components/ui/button";
import { Pill, quietButton } from "@/components/ui/panel";
import { defaultClauseByKey } from "@/lib/proposals/defaults";
import { clauseGroups, proposalTypeLabels, proposalTypes } from "@/lib/proposals/types";
import { cn } from "@/lib/utils";
import { clauseLibrarySchema, openingWordingSchema, type ClauseLibraryInput, type OpeningWordingInput } from "@/lib/validation/proposals";

type Result = { ok: true } | { ok: false; fieldErrors: Record<string, string[] | undefined> } | { ok: false; formError: string };
const iconButton = "flex size-9 items-center justify-center rounded-md text-muted-foreground ring-1 ring-inset ring-foreground/10 transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 pointer-coarse:size-11";

// The detailed terms page: the opening and payment wording, and every term on its own. The page holds two forms,
// so each ends with the shared action bar (FormActions) in place, not stuck to the screen.

// Shared save behaviour: server errors land on their fields, success says so and refreshes.
function useSave<T extends FieldValues>(form: UseFormReturn<T>, action: (values: T) => Promise<Result>, done: string) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const submit = form.handleSubmit(
    async (values) => {
      setFormError(null);
      const result = await action(values).catch(() => null);
      if (!result) return setFormError(genericFailure);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<T>(form.setError, result.fieldErrors);
        return setFormError("formError" in result ? result.formError : "Some fields need fixing. Check the ones marked in red.");
      }
      // The fields keep what was typed. The values sent are the tidied ones, such as a phone number in its stored form.
      form.reset(form.getValues());
      toast.success(done);
      router.refresh();
    },
    () => setFormError("Some fields need fixing. Check the ones marked in red."),
  );
  return { submit, formError };
}

function SaveRow({ label, error }: { label: string; error: string | null }) {
  return <FormActions submitLabel={label} error={error} sticky={false} requireChanges />;
}

export function OpeningWordingForm({ initial }: { initial: OpeningWordingInput }) {
  const form = useForm<OpeningWordingInput>({ resolver: zodResolver(openingWordingSchema), mode: "onTouched", defaultValues: initial });
  const { submit, formError } = useSave(form, saveOpeningWording, "Wording saved");
  return (
    <FormPage form={form} onSubmit={submit} label="Opening and payment wording" embedded bodyClassName="grid gap-4">
      <TextAreaField<OpeningWordingInput> name="projectText" label="Opening Paragraph" rows={6} hint="Starts every proposal. Words in braces, such as {clientName}, are filled in" />
      <TextAreaField<OpeningWordingInput> name="feeText" label="Payment Wording Under the Fee" rows={5} />
      <SaveRow label="Save Wording" error={formError} />
    </FormPage>
  );
}

// The clause library, grouped by subject. Each clause shows a plain English summary, whether it is recommended,
// and whether the standard wording has changed since the studio last accepted it.
export function ClauseLibraryForm({ initial, newKeys }: { initial: ClauseLibraryInput; newKeys: string[] }) {
  const form = useForm<ClauseLibraryInput>({ resolver: zodResolver(clauseLibrarySchema), mode: "onTouched", defaultValues: initial });
  const { submit, formError } = useSave(form, saveClauseLibrary, "Terms saved");
  const clauses = useFieldArray({ control: form.control, name: "clauses" });
  const values = useWatch({ control: form.control, name: "clauses" });
  const [open, setOpen] = useState<string | null>(null);
  const fresh = new Set(newKeys);
  const updates = (values ?? []).map((v, i) => ({ v, i, d: v?.key ? defaultClauseByKey.get(v.key) : undefined })).filter(({ v, d }) => d && v && v.baseVersion < d.version);

  const applyDefault = (i: number, all = false) => {
    const d = defaultClauseByKey.get(values?.[i]?.key ?? "");
    if (!d) return;
    const set = (name: Path<ClauseLibraryInput>, value: unknown) => form.setValue(name, value as never, { shouldDirty: true });
    set(`clauses.${i}.heading`, d.heading);
    set(`clauses.${i}.summary`, d.summary);
    set(`clauses.${i}.body`, d.body);
    set(`clauses.${i}.baseVersion`, d.version);
    if (all) {
      set(`clauses.${i}.group`, d.group);
      set(`clauses.${i}.enabledByDefault`, d.enabledByDefault);
      set(`clauses.${i}.types`, [...d.types]);
    }
  };
  const keepMine = (i: number) => {
    const d = defaultClauseByKey.get(values?.[i]?.key ?? "");
    if (d) form.setValue(`clauses.${i}.baseVersion`, d.version, { shouldDirty: true });
  };
  const sameGroup = (i: number, step: 1 | -1) => {
    const group = values?.[i]?.group;
    for (let j = i + step; j >= 0 && j < clauses.fields.length; j += step) if (values?.[j]?.group === group) return j;
    return -1;
  };

  return (
    <FormPage form={form} onSubmit={submit} label="Terms" embedded bodyClassName="grid gap-6">
        {updates.length ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ochre/10 px-4 py-3 text-sm ring-1 ring-ochre/25">
            <p>
              {updates.length === 1 ? "1 term has" : `${updates.length} terms have`} new standard wording. Open each to compare, or use the new wording for all of them, then save.
            </p>
            <button type="button" className={quietButton} onClick={() => updates.forEach(({ i }) => applyDefault(i))}>
              Use All New Wording
            </button>
          </div>
        ) : null}
        {clauseGroups.map((group) => {
          const rows = clauses.fields.map((field, i) => ({ field, i })).filter(({ i }) => (values?.[i]?.group ?? "General") === group);
          return (
            <section key={group} aria-label={group}>
              <h3 className="mb-2 font-heading text-[1.3rem] leading-tight">{group}</h3>
              {rows.length ? (
                <ul aria-label={`${group} clauses`} className="divide-y divide-border/70 overflow-hidden rounded-xl bg-background/60 ring-1 ring-foreground/[0.06]">
                  {rows.map(({ field, i }) => {
                    const v = values?.[i];
                    const heading = v?.heading || "Untitled Term";
                    const d = v?.key ? defaultClauseByKey.get(v.key) : undefined;
                    const updated = Boolean(d && v && v.baseVersion < d.version);
                    const expanded = open === field.id;
                    return (
                      <li key={field.id} className="px-3 py-2.5 sm:px-4">
                        <div className="flex items-start gap-2">
                          <input type="checkbox" className="mt-3.5 size-4 shrink-0 accent-[var(--foreground)]" {...form.register(`clauses.${i}.enabledByDefault`)} aria-label={`Include ${heading} by default`} />
                          <div className="min-w-0 flex-1 py-2">
                            <p className="flex flex-wrap items-center gap-2">
                              <span className={cn("text-sm font-medium", !v?.enabledByDefault && "text-muted-foreground")}>{heading}</span>
                              {v?.recommended ? <Pill tone="sage">Recommended</Pill> : null}
                              {v?.key && fresh.has(v.key) ? <Pill tone="plum">New</Pill> : null}
                              {updated ? <Pill tone="ochre">New Wording Available</Pill> : null}
                              {!v?.enabledByDefault ? <span className="text-xs text-muted-foreground">Off by default</span> : null}
                              {v?.key === "definitions" ? <span className="text-xs text-muted-foreground">Always first in the agreement</span> : null}
                            </p>
                            {v?.summary ? <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{v.summary}</p> : null}
                          </div>
                          <button type="button" className={iconButton} disabled={sameGroup(i, -1) < 0} onClick={() => clauses.move(i, sameGroup(i, -1))} aria-label={`Move ${heading} up`}>
                            <ArrowUp aria-hidden className="size-4" />
                          </button>
                          <button type="button" className={iconButton} disabled={sameGroup(i, 1) < 0} onClick={() => clauses.move(i, sameGroup(i, 1))} aria-label={`Move ${heading} down`}>
                            <ArrowDown aria-hidden className="size-4" />
                          </button>
                          <button type="button" className={iconButton} onClick={() => setOpen(expanded ? null : field.id)} aria-expanded={expanded} aria-label={`${expanded ? "Close" : "Edit"} ${heading}`}>
                            <ChevronDown aria-hidden className={cn("size-4 transition-transform", expanded && "rotate-180")} />
                          </button>
                        </div>
                        {updated && d ? (
                          <div className="mb-2 ml-6 grid gap-2 rounded-lg bg-ochre/[0.07] p-3 text-sm ring-1 ring-ochre/20">
                            <p>{d.change ?? "The standard wording has changed."}</p>
                            <details>
                              <summary className="cursor-pointer underline underline-offset-4">Read the new wording</summary>
                              <p className="mt-2 whitespace-pre-wrap leading-relaxed text-muted-foreground">{d.body}</p>
                            </details>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" className={quietButton} onClick={() => applyDefault(i)}>
                                Use the New Wording
                              </button>
                              <button type="button" className={quietButton} onClick={() => keepMine(i)}>
                                Keep Mine
                              </button>
                            </div>
                          </div>
                        ) : null}
                        {expanded ? (
                          <div className="grid gap-2 pb-3 pl-6 pt-1">
                            <TextField<ClauseLibraryInput> name={`clauses.${i}.heading`} label="Heading" maxLength={120} autoComplete="off" />
                            <TextField<ClauseLibraryInput> name={`clauses.${i}.summary`} label="Summary" maxLength={240} autoComplete="off" hint="One plain line saying what this term does. Only your studio sees it" />
                            <TextAreaField<ClauseLibraryInput> name={`clauses.${i}.body`} label="Wording" rows={8} hint="Start a line with a dash for a bullet. Placeholders such as {hourlyRate} are filled in" />
                            <SelectField<ClauseLibraryInput> name={`clauses.${i}.group`} label="Group" placeholder="Choose" options={clauseGroups.map((g) => ({ value: g, label: g }))} />
                            <fieldset className="grid gap-1">
                              <legend className="mb-1 text-sm font-medium">Which Proposals This Applies To</legend>
                              {proposalTypes.map((t) => (
                                <label key={t} className="flex min-h-11 items-center gap-3 text-sm">
                                  <input
                                    type="checkbox"
                                    className="size-4 accent-[var(--foreground)]"
                                    checked={(v?.types ?? []).includes(t)}
                                    onChange={(e) =>
                                      form.setValue(`clauses.${i}.types`, e.target.checked ? [...(v?.types ?? []), t] : (v?.types ?? []).filter((x) => x !== t), { shouldDirty: true })
                                    }
                                  />
                                  {proposalTypeLabels[t]}
                                </label>
                              ))}
                            </fieldset>
                            <div className="flex flex-wrap gap-4">
                              {d ? (
                                <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => applyDefault(i, true)}>
                                  Reset to Default
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="min-h-11 text-sm underline underline-offset-4"
                                onClick={() => {
                                  clauses.remove(i);
                                  setOpen(null);
                                }}
                              >
                                Remove This Term
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing in this group.</p>
              )}
              <button
                type="button"
                className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm underline underline-offset-4"
                disabled={clauses.fields.length >= 80}
                onClick={() => {
                  clauses.append({ key: "", heading: "", summary: "", body: "", group, enabledByDefault: true, types: [...proposalTypes], recommended: false, baseVersion: 1 });
                }}
              >
                <Plus aria-hidden className="size-4" />
                Add a Term to {group}
              </button>
            </section>
          );
        })}
        <SaveRow label="Save Terms" error={formError} />
    </FormPage>
  );
}

export function RestoreWording({ children }: { children?: ReactNode }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirming)
    return (
      <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => setConfirming(true)}>
        {children ?? "Restore the Standard Wording"}
      </button>
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm">The opening paragraph, payment wording, scopes and terms go back to the standard wording. Your studio details and fees stay.</p>
      <Button
        type="button"
        variant="destructive"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const result = await restoreStandardWording().catch(() => null);
          setBusy(false);
          if (!result?.ok) return void toast.error(genericFailure);
          setConfirming(false);
          toast.success("Standard wording restored");
          router.refresh();
        }}
      >
        {busy ? "Restoring" : "Confirm Restore"}
      </Button>
      <button type="button" className="min-h-11 px-2 text-sm underline underline-offset-4" onClick={() => setConfirming(false)}>
        Keep Mine
      </button>
    </div>
  );
}
