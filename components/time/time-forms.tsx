"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { addRevisionRound, deleteRevisionRound, deleteTimeEntry, discardTimer, invoiceExtraHours, saveFeeSettings, saveStudioTimeSettings, saveTimeEntry, startTimer, stopTimer } from "@/app/(app)/projects/time-actions";
import { applyServerErrors, CheckboxField, FieldLayoutProvider, FormError, genericFailure, SelectField, TextField } from "@/components/form/field";
import { FormActions, FormPage } from "@/components/form/form-page";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { PanelList, PanelRow, Pill, quietButton } from "@/components/ui/panel";
import { formatMoney } from "@/lib/pricing/money";
import { formatDuration, timeCategories } from "@/lib/time/burn";
import { feeSettingsSchema, revisionRoundSchema, startTimerSchema, studioTimeSettingsSchema, timeEntrySchema, type FeeSettingsInput, type RevisionRoundInput, type StartTimerInput, type StudioTimeSettingsInput, type TimeEntryInput } from "@/lib/validation/time";

const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11 disabled:text-muted-foreground disabled:no-underline";
type Option = { value: string; label: string };
type Result = { ok: true } | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> };

// ----- Timer -----

export type TimerState = { projectName: string; projectId: string; categoryLabel: string; note: string | null; billable: boolean; startedAt: string } | null;

// Time since the timer started, counted in the browser from the start time kept on the server.
function Elapsed({ startedAt, now }: { startedAt: string; now: string }) {
  // The server's clock is used for the first paint, so the page reads the same before and after it loads.
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.round((Date.parse(now) - Date.parse(startedAt)) / 1000)));
  useEffect(() => {
    const tick = () => setSeconds(Math.max(0, Math.round((Date.now() - Date.parse(startedAt)) / 1000)));
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <span role="timer" aria-label="Time on the running timer" className="text-2xl font-medium leading-none tabular-nums">
      {h}:{two(m)}:{two(s)}
    </span>
  );
}

/**
 * Start a timer, or see and stop the one that is running. The timer is a row on the server, so it carries on when
 * the page changes, and shows the same on every page that has this bar.
 */
export function TimerBar({ running, now, projects, fixedProjectId }: { running: TimerState; now: string; projects: Option[]; fixedProjectId?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"stop" | "discard" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<StartTimerInput>({ resolver: zodResolver(startTimerSchema), mode: "onTouched", defaultValues: { projectId: fixedProjectId ?? (projects.length === 1 ? projects[0].value : ""), category: "design", note: "", billable: false } });

  const start = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await startTimer(values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors ? applyServerErrors<StartTimerInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    toast.success("Timer started");
    form.reset({ ...values, note: "" });
    router.refresh();
  });

  if (running) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Pill tone="brand">Timer Running</Pill>
            {running.billable ? <Pill tone="ochre">Outside Scope</Pill> : null}
          </p>
          <p className="mt-1 font-medium">
            {fixedProjectId && fixedProjectId === running.projectId ? running.categoryLabel : `${running.projectName}, ${running.categoryLabel}`}
          </p>
          {fixedProjectId && fixedProjectId !== running.projectId ? <p className="text-sm text-muted-foreground">This timer is on another project.</p> : null}
          {running.note ? <p className="text-sm text-muted-foreground">{running.note}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Elapsed startedAt={running.startedAt} now={now} />
          <Button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy("stop");
              const result = await stopTimer().catch(() => null);
              setBusy(null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              toast.success(`${formatDuration(result.minutes)} logged`);
              router.refresh();
            }}
          >
            {busy === "stop" ? "Stopping" : "Stop Timer"}
          </Button>
          <ConfirmInline
            label="Discard"
            ariaLabel="Discard the running timer"
            confirmLabel="Confirm Discard"
            message="The timer stops and no time is kept."
            onConfirm={async () => {
              const result = await discardTimer().catch(() => null);
              if (!result?.ok) return void toast.error(genericFailure);
              toast.success("Timer discarded");
              router.refresh();
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <FormProvider {...form}>
      <FieldLayoutProvider hints="tip">
      <form onSubmit={start} noValidate aria-label="Start a timer" className={fixedProjectId ? "grid gap-x-3 gap-y-0.5 sm:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,22rem)_auto]" : "grid gap-x-3 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_12rem_minmax(0,1.2fr)_auto]"}>
        {fixedProjectId ? null : <SelectField<StartTimerInput> name="projectId" label="Project" placeholder="Choose a project" options={projects} />}
        <SelectField<StartTimerInput> name="category" label="Kind of Work" placeholder="Choose" options={timeCategories} />
        <TextField<StartTimerInput> name="note" label="Note" maxLength={500} autoComplete="off" />
        {/* In line with the fields on a wide screen: the label row above each field is 24px tall. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 sm:col-span-2 lg:col-span-1 lg:h-10 lg:mt-6">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Starting" : "Start Timer"}
          </Button>
          <CheckboxField<StartTimerInput> name="billable" label="Billable Outside Scope" />
          <FormError message={formError} />
        </div>
      </form>
          </FieldLayoutProvider>
    </FormProvider>
  );
}

// ----- Adding and changing entries -----

export function TimeEntryForm({
  entryId,
  initial,
  projects,
  people,
  fixedProjectId,
  onDone,
}: {
  entryId?: string;
  initial: TimeEntryInput;
  projects: Option[];
  // Given only to studio admins, who can log time for someone else.
  people?: Option[];
  fixedProjectId?: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TimeEntryInput>({ resolver: zodResolver(timeEntrySchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await saveTimeEntry(entryId ?? null, values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors ? applyServerErrors<TimeEntryInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    toast.success(entryId ? "Time saved" : "Time logged");
    if (!entryId) form.reset({ ...values, duration: "", note: "" });
    router.refresh();
    onDone?.();
  });
  return (
    <FormProvider {...form}>
      <FieldLayoutProvider hints="tip">
      <form onSubmit={submit} noValidate aria-label={entryId ? "Edit time" : "Log time"} className="grid gap-x-3 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-[10.5rem_9rem_minmax(0,1fr)_minmax(0,1fr)]">
        {fixedProjectId ? null : (
          <div className="sm:col-span-2 lg:col-span-4 lg:max-w-md">
            <SelectField<TimeEntryInput> name="projectId" label="Project" placeholder="Choose a project" options={projects} />
          </div>
        )}
        <TextField<TimeEntryInput> name="entryDate" label="Date" type="date" />
        <TextField<TimeEntryInput> name="duration" label="Time Spent" inputMode="decimal" autoComplete="off" placeholder="1.5" hint="Hours, or 1:30, or 90m" />
        <SelectField<TimeEntryInput> name="category" label="Kind of Work" placeholder="Choose" options={timeCategories} />
        {people ? <SelectField<TimeEntryInput> name="userId" label="Person" placeholder="Choose a person" options={people} /> : null}
        <div className={people ? "sm:col-span-2 lg:col-span-3" : "sm:col-span-2 lg:col-span-1"}>
          <TextField<TimeEntryInput> name="note" label="Note" maxLength={500} autoComplete="off" />
        </div>
        <div className={people ? "flex flex-wrap items-center gap-x-5 gap-y-3 sm:col-span-2 lg:col-span-1 lg:mt-6 lg:h-10" : "flex flex-wrap items-center gap-x-5 gap-y-3 sm:col-span-2 lg:col-span-4"}>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : entryId ? "Save Time" : "Log Time"}
          </Button>
          <CheckboxField<TimeEntryInput> name="billable" label="Billable Outside Scope" />
          {onDone ? (
            <button type="button" className={link} onClick={onDone}>
              Cancel
            </button>
          ) : null}
          <FormError message={formError} />
        </div>
      </form>
          </FieldLayoutProvider>
    </FormProvider>
  );
}

export type EntryRow = {
  id: string;
  projectId: string;
  projectName?: string;
  date: string;
  dateText: string;
  userId: string;
  userName: string;
  minutes: number;
  category: string;
  categoryLabel: string;
  note: string | null;
  billable: boolean;
  invoiced: boolean;
  canEdit: boolean;
};

function Entry({ row, projects, people, showProject, showPerson }: { row: EntryRow; projects: Option[]; people?: Option[]; showProject: boolean; showPerson: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <PanelRow className="block bg-background/40">
        <TimeEntryForm
          entryId={row.id}
          projects={projects}
          people={people}
          fixedProjectId={showProject ? undefined : row.projectId}
          initial={{ projectId: row.projectId, entryDate: row.date, userId: row.userId, duration: formatHours(row.minutes), category: row.category as TimeEntryInput["category"], note: row.note ?? "", billable: row.billable }}
          onDone={() => setEditing(false)}
        />
      </PanelRow>
    );
  }
  const what = `${row.categoryLabel} on ${row.dateText}`;
  return (
    <PanelRow className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto_auto]">
      <span className="text-[13px] text-muted-foreground tabular-nums max-sm:order-2 max-sm:col-span-2">{row.dateText}</span>
      <div className="min-w-0 max-sm:order-1">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="font-medium">{showProject && row.projectName ? row.projectName : row.categoryLabel}</span>
          {showProject && row.projectName ? <Pill>{row.categoryLabel}</Pill> : null}
          {row.billable ? <Pill tone="ochre">Outside Scope</Pill> : null}
          {row.invoiced ? <Pill tone="good">Invoiced</Pill> : null}
        </p>
        {(showPerson ? row.userName : null) || row.note ? <p className="text-[13px] text-muted-foreground">{[showPerson ? row.userName : null, row.note].filter(Boolean).join(", ")}</p> : null}
      </div>
      <span className="text-right font-medium tabular-nums max-sm:order-1">{formatDuration(row.minutes)}</span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 max-sm:order-3 max-sm:col-span-2 sm:min-w-24 sm:justify-end">
        {row.canEdit && !row.invoiced ? (
          <>
            <button type="button" className={link} aria-label={`Edit ${what}`} onClick={() => setEditing(true)}>
              Edit
            </button>
            <ConfirmInline
              label="Delete"
              ariaLabel={`Delete ${what}`}
              confirmLabel="Confirm Delete"
              message={`${formatDuration(row.minutes)} of ${row.categoryLabel} comes off this project.`}
              onConfirm={async () => {
                const result = await deleteTimeEntry(row.id).catch(() => null);
                if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
                toast.success("Time deleted");
                router.refresh();
              }}
            />
          </>
        ) : null}
      </div>
    </PanelRow>
  );
}

// Hours as people type them into the form: 90 minutes is "1.5", and 50 minutes is "0:50" so nothing is lost to rounding.
function formatHours(minutes: number): string {
  return Number.isInteger((minutes / 60) * 100) ? String(minutes / 60) : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function EntryList({ rows, projects, people, showProject = false, showPerson = true, label }: { rows: EntryRow[]; projects: Option[]; people?: Option[]; showProject?: boolean; showPerson?: boolean; label: string }) {
  return (
    <PanelList label={label}>
      {rows.map((row) => (
        <Entry key={row.id} row={row} projects={projects} people={people} showProject={showProject} showPerson={showPerson} />
      ))}
    </PanelList>
  );
}

// ----- What the fee covers -----

export function FeeSettingsForm({ projectId, initial }: { projectId: string; initial: FeeSettingsInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FeeSettingsInput>({ resolver: zodResolver(feeSettingsSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await saveFeeSettings(projectId, values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors ? applyServerErrors<FeeSettingsInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    form.reset(form.getValues());
    toast.success("Fee settings saved");
    router.refresh();
  });
  return (
    <FormPage hints="tip" form={form} onSubmit={submit} label="Fee settings" embedded bodyClassName="grid gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
        <TextField<FeeSettingsInput> name="designFee" label="Design Fee Before GST (AUD)" inputMode="decimal" before="$" hint="The fixed fee in the agreement" />
        <TextField<FeeSettingsInput> name="hoursAllowed" label="Time Allowed for the Fee (Hours)" inputMode="decimal" after="hours" hint="Leave empty for no limit" />
        <TextField<FeeSettingsInput> name="hourlyRate" label="Hourly Rate for Extra Work (AUD)" inputMode="decimal" before="$" hint="Before GST" />
        <TextField<FeeSettingsInput> name="revisionRounds" label="Revision Rounds Included" inputMode="numeric" autoComplete="off" />
        <div className="col-span-full">
          <FormActions submitLabel="Save Fee Settings" error={formError} align="start" sticky={false} />
        </div>
    </FormPage>
  );
}

export function StudioTimeSettingsForm({ initial }: { initial: StudioTimeSettingsInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<StudioTimeSettingsInput>({ resolver: zodResolver(studioTimeSettingsSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await saveStudioTimeSettings(values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors ? applyServerErrors<StudioTimeSettingsInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    form.reset(form.getValues());
    toast.success("Hourly rate settings saved");
    router.refresh();
  });
  return (
    <FormPage hints="tip" form={form} onSubmit={submit} label="Hourly rate settings" embedded bodyClassName="grid gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
        <TextField<StudioTimeSettingsInput> name="hourlyRate" label="Hourly Rate for Extra Work (AUD)" inputMode="decimal" before="$" hint="Before GST" />
        <TextField<StudioTimeSettingsInput> name="revisionRounds" label="Revision Rounds Included" inputMode="numeric" autoComplete="off" />
        <div className="col-span-full">
          <FormActions submitLabel="Save Hourly Rate Settings" error={formError} align="start" sticky={false} />
        </div>
    </FormPage>
  );
}

// ----- Revision rounds -----

export function RevisionRoundForm({ projectId, today }: { projectId: string; today: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RevisionRoundInput>({ resolver: zodResolver(revisionRoundSchema), mode: "onTouched", defaultValues: { roundDate: today, note: "" } });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await addRevisionRound(projectId, values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors ? applyServerErrors<RevisionRoundInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    toast.success("Revision round recorded");
    form.reset({ roundDate: today, note: "" });
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <FieldLayoutProvider hints="tip">
      <form onSubmit={submit} noValidate aria-label="Record a revision round" className="grid max-w-4xl gap-x-3 gap-y-0.5 sm:grid-cols-[10.5rem_minmax(0,1fr)] lg:grid-cols-[10.5rem_minmax(0,1fr)_auto]">
        <TextField<RevisionRoundInput> name="roundDate" label="Date" type="date" />
        <TextField<RevisionRoundInput> name="note" label="What Was Revised" maxLength={200} autoComplete="off" placeholder="For example, living room layout reworked" />
        <div className="sm:col-span-2 lg:col-span-1 lg:mt-6">
          <Button type="submit" variant="outline" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : "Record a Revision Round"}
          </Button>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <FormError message={formError} />
        </div>
      </form>
          </FieldLayoutProvider>
    </FormProvider>
  );
}

export function RemoveRound({ projectId, roundId, title }: { projectId: string; roundId: string; title: string }) {
  const router = useRouter();
  return (
    <ConfirmInline
      label="Remove"
      ariaLabel={`Remove revision round ${title}`}
      confirmLabel="Confirm Remove"
      message="This round is no longer counted."
      onConfirm={async () => {
        const result = await deleteRevisionRound(projectId, roundId).catch(() => null);
        if (!result?.ok) return void toast.error(genericFailure);
        toast.success("Revision round removed");
        router.refresh();
      }}
    />
  );
}

// ----- Invoicing -----

export function InvoiceExtraHours({ projectId, disabled }: { projectId: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="button"
          disabled={busy || disabled}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const result = await invoiceExtraHours(projectId).catch(() => null);
            setBusy(false);
            if (!result) return setError(genericFailure);
            if (!result.ok) return setError(result.formError);
            setMade(`A draft invoice for ${formatMoney(result.totalCents)} was created for ${formatDuration(result.minutes)} of extra work.`);
            toast.success("Draft invoice created");
            router.refresh();
          }}
        >
          {busy ? "Creating" : "Invoice Extra Hours"}
        </Button>
        {made ? (
          <Link href={`/projects/${projectId}/money`} className={quietButton}>
            Open Money
          </Link>
        ) : null}
      </div>
      {made ? (
        <p role="status" className="text-sm text-muted-foreground">
          {made} Check it on Money, then send it to Xero.
        </p>
      ) : null}
      <FormError message={error} />
    </div>
  );
}
