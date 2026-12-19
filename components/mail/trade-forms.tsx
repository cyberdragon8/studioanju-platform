"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { deleteTrade, linkTrade, saveTrade, unlinkTrade } from "@/app/(app)/inbox/email/contacts/actions";
import { applyServerErrors, EmailField, FormError, genericFailure, PhoneField, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormPage } from "@/components/form/form-page";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { tradeTypes } from "@/lib/mail/labels";
import { tradeSchema, type TradeInput } from "@/lib/validation/mail";
import { formatAuPhone } from "@/lib/validation/common";

const blank: TradeInput = { name: "", company: "", tradeType: "Builder", email: "", phone: "", notes: "" };

/** Adds a tradesperson, or edits one. */
export function TradeForm({ contactId, initial, projectId, onDone }: { contactId?: string; initial?: TradeInput; projectId?: string; onDone?: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TradeInput>({ resolver: zodResolver(tradeSchema), mode: "onTouched", defaultValues: initial ? { ...initial, phone: formatAuPhone(initial.phone) } : blank });
  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const result = await saveTrade(contactId ?? null, values).catch(() => null);
    if (!result) return setError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<TradeInput>(form.setError, result.fieldErrors);
      else setError(result.formError);
      return;
    }
    if (projectId && !contactId) await linkTrade(result.contactId, projectId).catch(() => null);
    toast.success(contactId ? "Contact saved" : "Contact added");
    form.reset(contactId ? form.getValues() : blank);
    onDone?.();
    router.refresh();
  });
  return (
    <FormPage form={form} onSubmit={submit} label={contactId ? "Edit trade contact" : "Add a trade contact"} embedded bodyClassName="grid gap-x-5 gap-y-1 sm:grid-cols-2">
        <TextField<TradeInput> name="name" label="Name" autoComplete="off" maxLength={120} />
        <TextField<TradeInput> name="company" label="Company" autoComplete="off" maxLength={160} />
        <SelectField<TradeInput> name="tradeType" label="Trade" placeholder="Choose a Trade" options={tradeTypes.map((t) => ({ value: t, label: t }))} />
        <EmailField<TradeInput> name="email" label="Email" />
        <PhoneField<TradeInput> name="phone" label="Phone" />
        <div className="sm:col-span-2">
          <TextAreaField<TradeInput> name="notes" label="Notes" rows={2} maxLength={2000} />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <FormError message={error} />
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : contactId ? "Save Contact" : "Add Contact"}
          </Button>
          {onDone ? (
            <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={onDone}>
              Cancel
            </button>
          ) : null}
        </div>
    </FormPage>
  );
}

/** A row's Edit and Delete, with the form opening in place. */
export function TradeRowActions({ contactId, initial }: { contactId: string; initial: TradeInput }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  return (
    <div className="grid w-full gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
          {editing ? "Close" : `Edit ${initial.name}`}
        </button>
        <ConfirmInline
          label="Delete"
          ariaLabel={`Delete ${initial.name}`}
          confirmLabel="Confirm Delete"
          message="Their past emails stay on each project."
          onConfirm={async () => {
            const result = await deleteTrade(contactId).catch(() => null);
            if (!result?.ok) return void toast.error(genericFailure);
            toast.success("Contact deleted");
            router.refresh();
          }}
        />
      </div>
      {editing ? <TradeForm contactId={contactId} initial={initial} onDone={() => setEditing(false)} /> : null}
    </div>
  );
}

/** Puts an existing tradesperson on a project. */
export function LinkTrade({ projectId, trades }: { projectId: string; trades: { id: string; label: string }[] }) {
  const router = useRouter();
  const id = useId();
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  if (!trades.length) return null;
  return (
    <form
      aria-label="Add a trade to this project"
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!choice) return;
        setBusy(true);
        const result = await linkTrade(choice, projectId).catch(() => null);
        setBusy(false);
        if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
        setChoice("");
        toast.success("Added to the project");
        router.refresh();
      }}
    >
      <div className="grid min-w-56 flex-1 gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          Add Someone From Your Trades
        </label>
        <select id={id} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm" value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Choose a Contact</option>
          {trades.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="outline" disabled={busy || !choice}>
        Add to Project
      </Button>
    </form>
  );
}

export function UnlinkTrade({ contactId, projectId, name }: { contactId: string; projectId: string; name: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-sm underline underline-offset-4 pointer-coarse:min-h-11"
      aria-label={`Take ${name} off this project`}
      onClick={async () => {
        const result = await unlinkTrade(contactId, projectId).catch(() => null);
        if (!result?.ok) return void toast.error(genericFailure);
        router.refresh();
      }}
    >
      Remove
    </button>
  );
}
