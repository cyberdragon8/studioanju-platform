"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ExternalLink, FileUp, NotebookPen, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { addSource, addSourceNote, removeSource, setSourceEnabled } from "@/app/(app)/settings/trends/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { formActions, formBox, quiet, quietAction, secondAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { SettingSwitch } from "@/components/settings/kit";
import { SourceMark } from "@/components/trends/source-mark";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import type { TrendRegion, TrendSourceKind } from "@/lib/db/schema/trends";
import { regionLabels, sourceKindLabels } from "@/lib/trends/sources";
import { emptySource, newSourceSchema, sourceNoteSchema, type NewSourceInput } from "@/lib/trends/validation";
import { cn } from "@/lib/utils";

export type SourceView = {
  id: string;
  name: string;
  region: TrendRegion;
  kind: TrendSourceKind;
  website: string;
  hasFeed: boolean;
  enabled: boolean;
  notes: string | null;
  own: boolean;
  items: number;
  forecasts: number;
  lastCollected: string | null;
  lastError: string | null;
  lastNote: string | null;
};

type NoteInput = { text: string };

/** A quiet chip for a source's kind and how it is read, the same look as a theme's facts. */
const chip = "inline-flex h-6 items-center whitespace-nowrap rounded-md bg-muted/70 px-2 text-xs font-medium text-foreground/70";

function NoteForm({ source, onDone }: { source: SourceView; onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NoteInput>({ resolver: zodResolver(sourceNoteSchema), mode: "onTouched", defaultValues: { text: "" } });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await addSourceNote(source.id, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<NoteInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("Note saved. The next brief reads it.");
    onDone();
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label={`Add a note on ${source.name}`} className={formBox}>
        <TextAreaField<NoteInput> name="text" label={`What You Noticed in ${source.name}`} rows={3} count={600} placeholder="For example, the new issue leans to dark timber, plaster walls and soft olive greens." />
        <p className={quiet}>Write it in your own words. Do not paste the article.</p>
        <FormError message={formError} />
        <div className={formActions}>
          <button type="submit" className={smallPrimary} disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : "Save Note"}
          </button>
          <button type="button" className={secondAction} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

function UploadForecast({ source }: { source: SourceView }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/pdf,image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label={`Upload a forecast for ${source.name}`}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          const body = new FormData();
          body.set("file", file);
          body.set("sourceId", source.id);
          const response = await fetch("/api/trends/forecast", { method: "POST", body }).catch(() => null);
          setBusy(false);
          const data = (await response?.json().catch(() => null)) as { ok?: boolean; error?: string; title?: string } | null;
          if (!response?.ok || !data?.ok) return void toast.error(data?.error ?? genericFailure);
          toast.success(`Read ${data.title ?? "the forecast"}. The next brief uses it. The file was not kept.`);
          router.refresh();
        }}
      />
      <button type="button" className={quietAction} disabled={busy} onClick={() => input.current?.click()}>
        <FileUp aria-hidden />
        {busy ? "Reading" : "Upload Forecast"}
      </button>
    </>
  );
}

function SourceRow({ source }: { source: SourceView }) {
  const router = useRouter();
  const [on, setOn] = useState(source.enabled);
  const [noting, setNoting] = useState(false);
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 py-3.5 first:pt-0 last:pb-0">
      <SourceMark sourceId={source.id} name={source.name} size={32} className="mt-0.5" />
      <div className="flex min-w-0 items-start justify-between gap-x-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <a href={source.website} target="_blank" rel="noreferrer noopener" className="text-[15px] leading-6 font-medium underline decoration-foreground/20 underline-offset-4 hover:decoration-foreground">
              {source.name}
              <ExternalLink aria-hidden className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground" />
              <span className="sr-only">(opens the website)</span>
            </a>
            <span className={chip}>{sourceKindLabels[source.kind]}</span>
            <span className={chip}>{source.hasFeed ? "Official Feed" : "Reference Link"}</span>
          </div>
          {source.notes ? <p className="mt-1 text-[13px] leading-snug text-foreground/80">{source.notes}</p> : null}
          <p className={`mt-0.5 ${quiet}`}>
            {source.hasFeed ? (source.lastError ? <span className="text-clay">{source.lastError}</span> : source.lastCollected ? `Last read ${source.lastCollected}, ${source.items} ${source.items === 1 ? "headline" : "headlines"} kept` : "Not read yet") : "Not read automatically. Add a note or upload a forecast you own."}
            {source.forecasts ? `, ${source.forecasts} ${source.forecasts === 1 ? "forecast" : "forecasts"} read` : ""}
          </p>
          {source.lastNote ? <p className={`mt-0.5 line-clamp-2 ${quiet}`}>Latest note: {source.lastNote}</p> : null}
        </div>
        <SettingSwitch
          on={on}
          label={`Use ${source.name}`}
          onChange={async (next) => {
            setOn(next);
            const result = await setSourceEnabled(source.id, next).catch(() => null);
            if (!result?.ok) {
              setOn(!next);
              return void toast.error(result && "formError" in result ? result.formError : genericFailure);
            }
            router.refresh();
          }}
        />
      </div>
      <div className="col-start-2 -ml-2.5 flex flex-wrap items-center gap-1">
        <button type="button" className={quietAction} onClick={() => setNoting((v) => !v)} aria-expanded={noting}>
          <NotebookPen aria-hidden />
          Add a Note
        </button>
        {!source.hasFeed ? <UploadForecast source={source} /> : null}
        {source.own ? (
          <ConfirmInline
            label="Remove"
            ariaLabel={`Remove ${source.name}`}
            confirmLabel="Confirm Remove"
            triggerClassName={cn(quietAction, "no-underline")}
            triggerIcon={<Trash2 aria-hidden />}
            onConfirm={async () => {
              const result = await removeSource(source.id).catch(() => null);
              if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
              router.refresh();
            }}
          />
        ) : null}
      </div>
      {noting ? (
        <div className="col-start-2">
          <NoteForm source={source} onDone={() => setNoting(false)} />
        </div>
      ) : null}
    </li>
  );
}

function AddSourceForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NewSourceInput>({ resolver: zodResolver(newSourceSchema), mode: "onTouched", defaultValues: emptySource });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await addSource(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<NewSourceInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("Source added");
    onDone();
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Add a source" className={formBox}>
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          <TextField<NewSourceInput> name="name" label="Name" maxLength={80} autoComplete="off" />
          <TextField<NewSourceInput> name="website" label="Website" maxLength={500} placeholder="https://" autoComplete="off" />
          <SelectField<NewSourceInput> name="region" label="Region" placeholder="Choose" options={(Object.keys(regionLabels) as TrendRegion[]).map((r) => ({ value: r, label: regionLabels[r] }))} />
          <SelectField<NewSourceInput> name="kind" label="Kind" placeholder="Choose" options={(Object.keys(sourceKindLabels) as TrendSourceKind[]).map((k) => ({ value: k, label: sourceKindLabels[k] }))} />
        </div>
        <TextField<NewSourceInput> name="feedUrl" label="Official RSS or Atom Feed" maxLength={500} placeholder="https://" autoComplete="off" hint="Optional. It is read once to check it works and that the site allows it" />
        <FormError message={formError} />
        <div className={formActions}>
          <button type="submit" className={smallPrimary} disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Checking" : "Add Source"}
          </button>
          <button type="button" className={secondAction} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

/** Every source, by region, with its switch, its notes and forecasts, and Add a Source. */
export function SourceList({ sources }: { sources: SourceView[] }) {
  const [adding, setAdding] = useState(false);
  const regions = (Object.keys(regionLabels) as TrendRegion[]).filter((r) => sources.some((s) => s.region === r));
  return (
    <div className="grid gap-6" data-guide="trends.sources">
      {regions.map((region) => (
        <section key={region} aria-label={regionLabels[region]} className="grid gap-2">
          <h3 className="border-b border-border/70 pb-1.5 font-sans text-sm font-semibold">{regionLabels[region]}</h3>
          <ul className="divide-y divide-border/60">
            {sources
              .filter((s) => s.region === region)
              .map((s) => (
                <SourceRow key={s.id} source={s} />
              ))}
          </ul>
        </section>
      ))}
      {adding ? (
        <AddSourceForm onDone={() => setAdding(false)} />
      ) : (
        <div>
          <button type="button" className={smallAction} onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a Source
          </button>
        </div>
      )}
    </div>
  );
}
