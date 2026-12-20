"use client";

import { FormActions } from "@/components/form/form-page";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { pauseReminders, previewReminders, resumeReminders, saveMarginSettings, saveReminderSettings, sendReminderNow, skipReminderOnce } from "@/app/(app)/finance/reminders/actions";
import { applyServerErrors, CheckboxField, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { defaultReminderSteps, mergeFields } from "@/lib/finance/reminders";
import { marginSettingsSchema, reminderHoldSchema, reminderSettingsSchema, type MarginSettingsInput, type ReminderHoldInput, type ReminderSettingsInput } from "@/lib/validation/cashflow";

const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11 disabled:text-muted-foreground disabled:no-underline";

/** Send Now, Skip Once and Pause for one invoice, or Resume when its reminders are stopped. */
export function ReminderActions({ invoiceId, name, nextStep, hold, canSend }: { invoiceId: string; name: string; nextStep: string | null; hold: "paused_invoice" | "paused_client" | "disputed" | null; canSend: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);
  const form = useForm<ReminderHoldInput>({ resolver: zodResolver(reminderHoldSchema), defaultValues: { scope: "invoice", kind: "paused", reason: "" } });

  const run = async (what: string, action: () => Promise<{ ok: true } | { ok: false; formError?: string; fieldErrors?: unknown }>, done: string) => {
    setBusy(what);
    setError(null);
    const result = await action().catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      // A reminder held back, for example because the client unsubscribed, is still written to the timeline, so show it.
      router.refresh();
      return setError(result && "formError" in result && result.formError ? result.formError : genericFailure);
    }
    toast.success(done);
    router.refresh();
  };

  if (hold) {
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" className={link} disabled={busy !== null} aria-label={`Resume reminders for ${name}`} onClick={() => run("resume", () => resumeReminders(invoiceId, hold === "paused_client" ? "client" : "invoice"), "Reminders resumed")}>
            {busy === "resume" ? "Resuming" : hold === "disputed" ? "Dispute Resolved, Resume Reminders" : hold === "paused_client" ? "Resume Reminders for This Client" : "Resume Reminders"}
          </button>
        </div>
        <FormError message={error} />
      </div>
    );
  }

  const pause = form.handleSubmit(async (values) => {
    await run("pause", () => pauseReminders(invoiceId, values), values.kind === "disputed" && values.scope === "invoice" ? "Marked as disputed. Reminders have stopped." : "Reminders paused");
    setPausing(false);
  });

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {canSend ? (
          <ConfirmInline
            label="Send Now"
            ariaLabel={`Send a reminder for ${name} now`}
            confirmLabel="Confirm Send"
            keepLabel="Do Not Send"
            message={`Emails ${nextStep ?? "a reminder"} to the client straight away, whatever day it is.`}
            onConfirm={() => run("send", () => sendReminderNow(invoiceId), "Reminder sent")}
          />
        ) : null}
        {nextStep ? (
          <button type="button" className={link} disabled={busy !== null} aria-label={`Skip the next reminder for ${name}`} onClick={() => run("skip", () => skipReminderOnce(invoiceId), `${nextStep} skipped`)}>
            {busy === "skip" ? "Skipping" : "Skip Once"}
          </button>
        ) : null}
        <button type="button" className={link} aria-expanded={pausing} aria-label={`Pause reminders for ${name}`} onClick={() => setPausing((v) => !v)}>
          Pause
        </button>
      </div>
      {pausing ? (
        <FormProvider {...form}>
          <form onSubmit={pause} noValidate aria-label={`Pause reminders for ${name}`} className="grid max-w-2xl gap-x-4 gap-y-1 rounded-xl bg-background/70 p-4 ring-1 ring-foreground/[0.08] sm:grid-cols-2">
            <SelectField<ReminderHoldInput>
              name="scope"
              label="Pause For"
              placeholder="Choose"
              options={[
                { value: "invoice", label: "This Invoice" },
                { value: "client", label: "Every Invoice for This Client" },
              ]}
            />
            <SelectField<ReminderHoldInput>
              name="kind"
              label="Why"
              placeholder="Choose"
              options={[
                { value: "paused", label: "Paused by the Studio" },
                { value: "disputed", label: "The Invoice Is Disputed" },
              ]}
            />
            <div className="sm:col-span-2">
              <TextField<ReminderHoldInput> name="reason" label="Note" maxLength={300} autoComplete="off" hint="Optional. Only the studio sees it." />
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
              <Button type="submit" size="sm" disabled={busy !== null}>
                {busy === "pause" ? "Pausing" : "Pause Reminders"}
              </Button>
              <button type="button" className={link} onClick={() => setPausing(false)}>
                Cancel
              </button>
            </div>
          </form>
        </FormProvider>
      ) : null}
      <FormError message={error} />
    </div>
  );
}

type Preview = { enabled: boolean; waiting: number; due: { invoiceId: string; invoice: string; client: string; project: string; step: string; to: string | null; subject: string; text: string }[] };

/** Show Me What Would Be Sent Today: the daily run, with nothing sent. */
export function ReminderPreview() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const result = await previewReminders().catch(() => null);
            setBusy(false);
            if (!result?.ok) return setError(result?.formError ?? genericFailure);
            setPreview(result);
          }}
        >
          {busy ? "Working It Out" : "Show Me What Would Be Sent Today"}
        </Button>
        {preview ? (
          <button type="button" className={link} onClick={() => setPreview(null)}>
            Hide Preview
          </button>
        ) : null}
      </div>
      <FormError message={error} />
      {preview ? (
        <div role="status" aria-label="Preview of today's reminders" className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            {preview.due.length === 0 ? "Nothing would be sent today." : preview.due.length === 1 ? "1 reminder would be sent today." : `${preview.due.length} reminders would be sent today.`}
            {preview.waiting ? ` ${preview.waiting === 1 ? "1 more is" : `${preview.waiting} more are`} due but held by a quiet rule.` : ""} Nothing has been sent.
            {preview.enabled ? "" : " Reminders are switched off, so this is what would go if they were on."}
          </p>
          {preview.due.map((d) => (
            <article key={d.invoiceId} className="rounded-xl bg-background/70 p-5 ring-1 ring-foreground/[0.08]">
              <p className="text-xs text-muted-foreground">
                {d.step}, to {d.client}
                {d.to ? `, ${d.to}` : ""}, for {d.project}
              </p>
              <h4 className="mt-1 font-sans text-base font-semibold">{d.subject}</h4>
              <p className="mt-3 text-sm leading-relaxed whitespace-pre-line">{d.text}</p>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** On or off, the schedule and its wording, who is copied and the bank details. */
export function ReminderSettingsForm({ initial }: { initial: ReminderSettingsInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ReminderSettingsInput>({ resolver: zodResolver(reminderSettingsSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(
    async (values) => {
      setFormError(null);
      const result = await saveReminderSettings(values).catch(() => null);
      if (!result) return setFormError(genericFailure);
      if (!result.ok) {
        applyServerErrors<ReminderSettingsInput>(form.setError, result.fieldErrors);
        return setFormError("Check the fields marked below.");
      }
      toast.success(values.enabled ? "Reminders saved and switched on" : "Reminders saved. They are switched off.");
      form.reset(values);
      router.refresh();
    },
    () => setFormError("Check the fields marked below."),
  );
  return (
    <FormProvider {...form}>
      <form onSubmit={submit} noValidate aria-label="Reminder settings" className="grid gap-6">
        <div className="grid gap-2">
          <CheckboxField<ReminderSettingsInput> name="enabled" label="Send Payment Reminders Automatically" />
          <p className="text-sm text-muted-foreground">Off until you turn it on. When on, reminders go at 9am Brisbane time on working days.</p>
        </div>

        <div className="rounded-xl bg-background/60 px-5 py-4 ring-1 ring-foreground/[0.06]">
          <p className="text-sm font-medium">Merge Fields</p>
          <p className="mt-1 text-sm text-muted-foreground">Type these into a subject or the wording, and each reminder fills them in.</p>
          <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {mergeFields.map((f) => (
              <div key={f.key} className="flex flex-wrap gap-x-2">
                <dt className="font-medium">{`{${f.key}}`}</dt>
                <dd className="text-muted-foreground">{f.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>

        <ol className="grid gap-5">
          {defaultReminderSteps.map((step, i) => (
            <li key={step.key}>
              <fieldset className="grid min-w-0 gap-3 rounded-xl p-5 ring-1 ring-foreground/[0.08]">
                <legend className="float-left w-full">
                  <span className="block font-heading text-[1.35rem] leading-tight">{step.label}</span>
                  <span className="block text-sm text-muted-foreground">Sent {step.when.charAt(0).toLowerCase() + step.when.slice(1)}</span>
                </legend>
                <CheckboxField<ReminderSettingsInput> name={`steps.${i}.enabled`} label={`Send the ${step.label}`} />
                <TextField<ReminderSettingsInput> name={`steps.${i}.subject`} label={`Subject for the ${step.label}`} maxLength={200} autoComplete="off" />
                <TextAreaField<ReminderSettingsInput> name={`steps.${i}.body`} label={`Wording for the ${step.label}`} rows={6} maxLength={3000} hint="The invoice summary and ways to pay are added under this for you." />
              </fieldset>
            </li>
          ))}
        </ol>

        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <TextField<ReminderSettingsInput> name="copyTo" label="Copy Every Reminder To" autoComplete="off" inputMode="email" hint="Email addresses separated by commas. Replies go to the first." />
          <TextAreaField<ReminderSettingsInput> name="bankDetails" label="Bank Details for Transfers" rows={4} maxLength={600} hint="Account name, BSB and account number. Shown on every reminder." />
        </div>

        <FormActions submitLabel="Save Reminder Settings" error={formError} align="start" sticky={false} />
      </form>
    </FormProvider>
  );
}

/** The studio's margin guardrails: Warn Below and Block Below. */
export function MarginSettingsForm({ initial }: { initial: MarginSettingsInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<MarginSettingsInput>({ resolver: zodResolver(marginSettingsSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveMarginSettings(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return applyServerErrors<MarginSettingsInput>(form.setError, result.fieldErrors);
    toast.success("Margin guardrails saved");
    form.reset(values);
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={submit} noValidate aria-label="Margin guardrails" className="grid gap-x-5 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
        <TextField<MarginSettingsInput> name="warnBelow" label="Warn Below (%)" inputMode="decimal" autoComplete="off" placeholder="Target" hint="Empty uses each project's target." />
        <TextField<MarginSettingsInput> name="blockBelow" label="Block Below (%)" inputMode="decimal" autoComplete="off" placeholder="None" hint="Only admins can go below. Empty is off." />
        <div className="col-span-full">
          <FormActions submitLabel="Save Margin Guardrails" error={formError} align="start" sticky={false} />
        </div>
      </form>
    </FormProvider>
  );
}
