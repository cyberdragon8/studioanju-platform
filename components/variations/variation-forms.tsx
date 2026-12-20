"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { applyVariationNow, billVariation, cancelVariation, deleteVariation, recordApproval, recordDecline, reopenVariation, saveVariation } from "@/app/(app)/projects/variation-actions";
import { applyServerErrors, FieldLayoutProvider, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormActions, FormPage } from "@/components/form/form-page";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill, quietButton } from "@/components/ui/panel";
import { formatMoney, moneyInputValue } from "@/lib/pricing/money";
import { cn } from "@/lib/utils";
import { decisionNoteSchema, emptyLine, lineFromInput, variationSchema, type DecisionNoteInput, type VariationInput, type VariationLineInput } from "@/lib/validation/variations";
import type { ScheduleChoice } from "@/lib/variations/choices";
import { budgetEffect, lineKinds, marginEffect, signedMoney, variationTotals, type LineKind } from "@/lib/variations/totals";

const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11 disabled:text-muted-foreground disabled:no-underline";
const chip = "inline-flex h-9 items-center rounded-md border border-input bg-card px-4 text-sm font-medium transition-colors hover:border-foreground pointer-coarse:h-11";
type Result = { ok: true } | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> };

export type BudgetFacts = { budgetCents: number | null; gstInclusive: boolean; selectedCents: number };

// A line taken from the schedule, ready for the form.
export const lineFromChoice = (c: ScheduleChoice): VariationLineInput => ({ kind: c.kind, description: c.description, quantity: String(c.quantity), amount: moneyInputValue(c.unitCents), hours: "", slotId: c.slotId, roomId: c.roomId, variantId: c.variantId });

function LineFields({ index, kind, amountText, ordered, onRemove }: { index: number; kind: LineKind; amountText: string; ordered: boolean; onRemove: () => void }) {
  const item = kind === "item_removed" || kind === "item_added";
  return (
    <li className="grid gap-x-3 gap-y-0.5 rounded-xl bg-background/70 px-4 pb-1 pt-3 ring-1 ring-foreground/[0.08] lg:grid-cols-[12rem_minmax(0,1fr)]">
      <SelectField<VariationInput> name={`lines.${index}.kind`} label="Kind of Line" placeholder="Choose" options={lineKinds} />
      <TextField<VariationInput> name={`lines.${index}.description`} label="Description" maxLength={300} autoComplete="off" />
      <div className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[7rem_minmax(0,13rem)_minmax(0,1fr)] lg:col-span-2">
        {item ? (
          <>
            <TextField<VariationInput> name={`lines.${index}.quantity`} label="Quantity" inputMode="numeric" autoComplete="off" />
            <TextField<VariationInput> name={`lines.${index}.amount`} label="Client Price Each (AUD)" inputMode="decimal" autoComplete="off" hint="Including GST" />
          </>
        ) : kind === "design_hours" ? (
          <div className="sm:col-span-2">
            <TextField<VariationInput> name={`lines.${index}.hours`} label="Hours" inputMode="decimal" autoComplete="off" placeholder="1.5" hint="Charged at the project's hourly rate" />
          </div>
        ) : (
          <div className="sm:col-span-2">
            <TextField<VariationInput> name={`lines.${index}.amount`} label="Amount Before GST (AUD)" inputMode="decimal" autoComplete="off" hint="Use a minus for a credit, such as -250" />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 pb-5 sm:justify-end">
          <span className="text-sm text-muted-foreground">
            {kind === "item_removed" ? "Credit to the client" : "Line total"} <span className="ml-1 font-medium tabular-nums text-foreground">{amountText}</span>
          </span>
          <button type="button" className={link} aria-label={`Remove line ${index + 1}`} onClick={onRemove}>
            Remove Line
          </button>
        </div>
      </div>
      {ordered && item ? (
        <p className="flex flex-wrap items-center gap-2 text-sm lg:col-span-2">
          <Pill tone="warn">Already Ordered</Pill>
          <span>This item is on a purchase order that has been sent. Under the agreement, ordered items cannot be substituted or returned.</span>
        </p>
      ) : null}
    </li>
  );
}

/**
 * Write or change a variation. Lines can be pulled from the schedule, so the client's price comes across as it is
 * now. Totals are worked out as the form is filled in, with the same sums the server uses when it saves.
 */
export function VariationForm({
  projectId,
  variationId,
  initial,
  choices,
  hourlyRateCents,
  gstRegistered,
  budget,
  costs,
}: {
  projectId: string;
  variationId?: string;
  initial: VariationInput;
  choices: ScheduleChoice[];
  hourlyRateCents: number;
  gstRegistered: boolean;
  budget: BudgetFacts;
  // Trade cost of one, including GST, for each item and product. Given only to people who may see costs.
  costs?: Record<string, number | null>;
}) {
  const router = useRouter();
  const pick = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const form = useForm<VariationInput>({ resolver: zodResolver(variationSchema), mode: "onTouched", defaultValues: initial });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" }) ?? [];

  const parsed = watched.map((l) => ({ ...lineFromInput(l, hourlyRateCents), unitCostCents: costs && l.slotId && l.variantId ? (costs[`${l.slotId}:${l.variantId}`] ?? null) : null }));
  const totals = variationTotals(parsed, gstRegistered);
  const effect = budgetEffect({ totals, ...budget });
  const margin = costs ? marginEffect(parsed, gstRegistered) : undefined;
  const orderedSlots = new Set(choices.filter((c) => c.ordered).map((c) => c.slotId));
  const used = new Set(watched.map((l) => `${l.kind}:${l.slotId}:${l.variantId}`));
  const free = choices.filter((c) => !used.has(c.key));
  const listError = form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;

  const guard = useMarginGuard();
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await guard.run((ack) => saveVariation(projectId, variationId ?? null, values, ack)).catch(() => null)) as (Result & { id?: string }) | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      applyServerErrors<VariationInput>(form.setError, Object.fromEntries(Object.entries(result.fieldErrors ?? {}).filter(([name]) => name !== "lines")));
      return setFormError(result.formError ?? genericFailure);
    }
    toast.success(variationId ? "Variation saved" : "Variation raised as a draft");
    if (variationId) {
      form.reset(values);
      router.refresh();
    } else router.push(`/projects/${projectId}/variations/${result.id}`);
  });

  return (
    <>
      {/* Beside the form, not inside it, so keys pressed in the margin dialog never save or cancel the form. */}
      {guard.dialog}
      {/* A full page form: the shared layout with its action bar, in the workspace's tighter spacing. */}
      <FormPage hints="tip" form={form} onSubmit={submit} onCancel={() => router.push(`/projects/${projectId}/variations`)} label={variationId ? "Edit variation" : "Raise a variation"} embedded className="gap-4" bodyClassName="gap-4">
        <div className="grid max-w-3xl gap-x-3 gap-y-0.5">
          <TextField<VariationInput> name="title" label="Title" maxLength={120} autoComplete="off" placeholder="For example, Swap the Sofa in the Living Room" />
          <TextAreaField<VariationInput> name="reason" label="Reason for the Change" rows={3} maxLength={2000} hint="The client reads this, so say it plainly." />
        </div>

        <fieldset className="grid gap-3">
          <legend className="mb-2 text-[15px] font-semibold">Lines</legend>
          {lines.fields.length ? (
            <ol aria-label="Variation lines" className="grid gap-3">
              {lines.fields.map((field, i) => {
                const kind = (watched[i]?.kind ?? field.kind) as LineKind;
                return <LineFields key={field.id} index={i} kind={kind} amountText={totals.lines[i] ? signedMoney(totals.lines[i].incGst) : formatMoney(0)} ordered={Boolean(watched[i]?.slotId && orderedSlots.has(watched[i].slotId))} onRemove={() => lines.remove(i)} />;
              })}
            </ol>
          ) : (
            <p className="text-muted-foreground">No lines yet. Take an item off or put one on from the schedule, or add design hours or another amount.</p>
          )}
          {listError ? <FormError message={listError} /> : null}

          <div className="grid gap-3 rounded-xl bg-background/50 p-4 ring-1 ring-foreground/[0.06]">
            {choices.length ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="grid min-w-0 flex-1 basis-72 gap-1">
                  <label htmlFor={pick} className="text-[13px] font-medium">
                    Add From the Schedule
                  </label>
                  <select id={pick} value={chosen} onChange={(e) => setChosen(e.target.value)} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm">
                    <option value="">Choose an item</option>
                    <optgroup label="Take Off (Credit)">
                      {free
                        .filter((c) => c.kind === "item_removed")
                        .map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}, {formatMoney(c.unitCents)}
                            {c.approved ? ", approved" : ""}
                            {c.ordered ? ", ordered" : ""}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Put On">
                      {free
                        .filter((c) => c.kind === "item_added")
                        .map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}, {formatMoney(c.unitCents)}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!chosen}
                  onClick={() => {
                    const choice = choices.find((c) => c.key === chosen);
                    if (choice) lines.append(lineFromChoice(choice));
                    setChosen("");
                  }}
                >
                  Add Line
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nothing is selected on this project yet, so there is nothing to pull from the schedule. To put a new product on, add it as an option on{" "}
                <Link href={`/projects/${projectId}/schedule`} className="underline underline-offset-4">
                  Selections
                </Link>{" "}
                first.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={chip} onClick={() => lines.append(emptyLine("design_hours"))}>
                Add Extra Design Hours
              </button>
              <button type="button" className={chip} onClick={() => lines.append(emptyLine("other"))}>
                Add Other Amount
              </button>
              <button type="button" className={chip} onClick={() => lines.append(emptyLine("item_added"))}>
                Add an Item by Hand
              </button>
            </div>
          </div>
        </fieldset>

        <section aria-label="Variation totals" className="grid max-w-3xl gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/[0.06] sm:grid-cols-3">
          {(
            [
              [gstRegistered ? "Before GST" : "Total", signedMoney(totals.subtotalExGstCents)],
              ...(gstRegistered ? ([["GST", signedMoney(totals.gstCents)], ["Including GST", signedMoney(totals.totalCents)]] as const) : []),
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="bg-card px-4 py-3">
              <p className="text-[13px] text-muted-foreground">{label}</p>
              <p className="mt-0.5 font-heading text-[1.35rem] leading-none tabular-nums">{value}</p>
            </div>
          ))}
        </section>
        <EffectLines effect={effect} budget={budget} margin={margin} />

        <FormActions submitLabel={variationId ? "Save Variation" : "Save as Draft"} error={formError} cancelLabel={variationId ? "Back to Variations" : "Cancel"} />
      </FormPage>
    </>
  );
}

// What the variation does to the project budget, and to margin for people who may see costs.
export function EffectLines({ effect, budget, margin }: { effect: { deltaCents: number; selectedAfterCents: number; leftAfterCents: number | null; overBudget: boolean }; budget: BudgetFacts; margin?: number | null }) {
  const basis = budget.gstInclusive ? "including GST" : "before GST";
  return (
    <dl aria-label="Effect on the project" className="grid gap-1 text-sm">
      <div className="flex flex-wrap gap-x-2">
        <dt className="font-medium">Effect on the Budget:</dt>
        <dd className={cn(effect.overBudget && "font-medium text-destructive")}>
          {effect.deltaCents === 0 ? "No change to what is selected." : `Selected items go ${effect.deltaCents > 0 ? "up" : "down"} by ${formatMoney(Math.abs(effect.deltaCents))} to ${formatMoney(effect.selectedAfterCents)} ${basis}.`}{" "}
          {effect.leftAfterCents == null ? "No budget is set." : effect.overBudget ? `That is ${formatMoney(-effect.leftAfterCents)} over the ${formatMoney(budget.budgetCents)} budget.` : `${formatMoney(effect.leftAfterCents)} of the ${formatMoney(budget.budgetCents)} budget is left.`}
        </dd>
      </div>
      {margin !== undefined ? (
        <div className="flex flex-wrap gap-x-2">
          <dt className="font-medium">Effect on Margin:</dt>
          <dd className={cn(margin != null && margin < 0 && "font-medium text-destructive")}>{margin == null ? "Not known, because an item's trade cost is missing." : margin === 0 ? "No change, before GST." : `${margin > 0 ? "Up" : "Down"} ${formatMoney(Math.abs(margin))} before GST.`}</dd>
        </div>
      ) : null}
    </dl>
  );
}

// ----- What can be done with a saved variation -----

function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (name: string, work: () => Promise<Result>, done: string, then?: () => void) => {
    setBusy(name);
    setError(null);
    const result = await work().catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(result.formError ?? genericFailure);
    toast.success(done);
    if (then) then();
    else router.refresh();
  };
  return { busy, error, act, router };
}

function ApprovalForm({ projectId, variationId, onDone }: { projectId: string; variationId: string; onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<DecisionNoteInput>({ resolver: zodResolver(decisionNoteSchema), mode: "onTouched", defaultValues: { note: "" } });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await recordApproval(projectId, variationId, values).catch(() => null)) as Result | null;
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return result.fieldErrors?.note ? applyServerErrors<DecisionNoteInput>(form.setError, result.fieldErrors) : setFormError(result.formError ?? genericFailure);
    toast.success("Approval recorded and the schedule updated");
    onDone();
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <FieldLayoutProvider hints="tip">
      <form onSubmit={submit} noValidate aria-label="Record an approval" className="grid max-w-2xl gap-1 rounded-xl bg-background/70 p-4 ring-1 ring-foreground/[0.08]">
        <TextField<DecisionNoteInput> name="note" label="How the Client Approved" maxLength={300} autoComplete="off" placeholder="For example, approved by phone on Tuesday" hint="Kept with the variation. The schedule is changed straight away." />
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : "Confirm Approval"}
          </Button>
          <button type="button" className={link} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
          </FieldLayoutProvider>
    </FormProvider>
  );
}

/** The buttons for a variation that is a draft, out with the client, declined or cancelled. */
export function VariationActions({ projectId, variationId, status, hasLines }: { projectId: string; variationId: string; status: "draft" | "sent" | "declined" | "cancelled"; hasLines: boolean }) {
  const { busy, error, act, router } = useAct();
  const [approving, setApproving] = useState(false);
  const open = status === "draft" || status === "sent";
  return (
    <div className="grid gap-4">
      {approving ? <ApprovalForm projectId={projectId} variationId={variationId} onDone={() => setApproving(false)} /> : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {open && !approving ? (
          <button type="button" className={quietButton} disabled={!hasLines} onClick={() => setApproving(true)}>
            Record an Approval
          </button>
        ) : null}
        {status === "sent" ? (
          <ConfirmInline label="Record a Decline" confirmLabel="Confirm Decline" message="The variation is marked declined and the client's link stops working. Nothing changes on the schedule." onConfirm={() => act("decline", () => recordDecline(projectId, variationId), "Variation marked declined")} />
        ) : null}
        {status === "declined" || status === "cancelled" ? (
          <button type="button" className={quietButton} disabled={busy !== null} onClick={() => act("reopen", () => reopenVariation(projectId, variationId), "Variation is a draft again")}>
            {busy === "reopen" ? "Reopening" : "Reopen as a Draft"}
          </button>
        ) : null}
        {open || status === "declined" ? (
          <ConfirmInline label="Cancel Variation" confirmLabel="Confirm Cancel" keepLabel="Keep It" message="The variation is cancelled. If it is with the client, their link stops working." onConfirm={() => act("cancel", () => cancelVariation(projectId, variationId), "Variation cancelled")} />
        ) : null}
        {status === "draft" ? (
          <ConfirmInline
            label="Delete Draft"
            confirmLabel="Confirm Delete"
            message="The draft is removed for good."
            onConfirm={() => act("delete", () => deleteVariation(projectId, variationId), "Draft deleted", () => router.push(`/projects/${projectId}/variations`))}
          />
        ) : null}
      </div>
      <FormError message={error} />
    </div>
  );
}

/** Billing for an approved variation: put it on the next invoice, or make a draft invoice or credit now. */
export function VariationBilling({ projectId, variationId, totalCents, state, canInvoice, hasItems, hasExtras }: { projectId: string; variationId: string; totalCents: number; state: "invoiced" | "next_invoice" | null; canInvoice: boolean; hasItems: boolean; hasExtras: boolean }) {
  const { busy, error, act } = useAct();
  const credit = totalCents < 0;
  if (totalCents === 0) return <p className="text-muted-foreground">This variation comes to nothing, so there is nothing to invoice.</p>;
  if (state === "invoiced") {
    return (
      <p>
        This variation is on {credit ? "a draft credit" : "an invoice"}.{" "}
        {canInvoice ? (
          <Link href={`/projects/${projectId}/money`} className="underline underline-offset-4">
            Open Money
          </Link>
        ) : null}
      </p>
    );
  }
  if (!canInvoice) return <p className="text-muted-foreground">Someone who can see invoices on this project can bill this variation.</p>;
  return (
    <div className="grid gap-4">
      {state === "next_invoice" ? (
        <p role="status" className="flex flex-wrap items-center gap-2">
          <Pill tone="brand">On the Next Invoice</Pill>
          <span>
            {hasExtras ? "Its design hours and other amounts are added as lines to the next invoice you create on Money." : ""} {hasItems ? "Its item changes are already in the selections that invoices are worked out from." : ""}
          </span>
        </p>
      ) : (
        <p className="max-w-2xl text-muted-foreground">
          {credit ? `The client is owed ${formatMoney(-totalCents)}.` : `${formatMoney(totalCents)} is to be charged.`} Add it to the next invoice, or create a draft {credit ? "credit" : "invoice"} for it now.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {state === "next_invoice" ? (
          <button type="button" className={quietButton} disabled={busy !== null} onClick={() => act("undo", () => billVariation(projectId, variationId, "undo"), "Taken off the next invoice")}>
            Take Off the Next Invoice
          </button>
        ) : (
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => act("next", () => billVariation(projectId, variationId, "next_invoice"), "Added to the next invoice")}>
            {busy === "next" ? "Adding" : "Add to Next Invoice"}
          </Button>
        )}
        <Button type="button" disabled={busy !== null} onClick={() => act("draft", () => billVariation(projectId, variationId, "draft"), credit ? "Draft credit created" : "Draft invoice created")}>
          {busy === "draft" ? "Creating" : credit ? "Create Draft Credit" : "Create Draft Invoice"}
        </Button>
      </div>
      {credit ? <p className="text-sm text-muted-foreground">A draft credit is kept here as a record. Xero does not take a credit as an invoice, so raise the credit note in Xero, or use Add to Next Invoice.</p> : null}
      <FormError message={error} />
    </div>
  );
}

export function ApplyNow({ projectId, variationId }: { projectId: string; variationId: string }) {
  const { busy, error, act } = useAct();
  return (
    <div className="grid gap-3">
      <div>
        <Button type="button" variant="outline" disabled={busy !== null} onClick={() => act("apply", () => applyVariationNow(projectId, variationId), "Schedule updated")}>
          {busy === "apply" ? "Applying" : "Apply to Schedule"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

// ----- On the Selections page -----

/**
 * Shown when a designer goes to change an item the client has approved. They can raise a variation, which changes
 * the schedule only once the client approves it, or go ahead and change it without one.
 */
export function VariationPrompt({ projectId, slotId, itemName, toOptionId, onProceed, onCancel, proceedLabel }: { projectId: string; slotId: string; itemName: string; toOptionId: string | null; onProceed: () => void; onCancel: () => void; proceedLabel: string }) {
  const href = `/projects/${projectId}/variations/new?slot=${slotId}${toOptionId ? `&to=${toOptionId}` : ""}`;
  return (
    <div role="alertdialog" aria-label={`${itemName} was approved`} className="grid gap-3 rounded-xl border-l-4 border-brand bg-card px-5 py-4 ring-1 ring-foreground/[0.08]">
      <p className="font-medium">This item was approved. Raise a Variation?</p>
      <p className="text-sm text-muted-foreground">The client approved what is selected for {itemName}. A variation shows them the change and its price, and the schedule changes once they approve it.</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link href={href} className="inline-flex h-10 items-center rounded-md bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
          Raise a Variation
        </Link>
        <button type="button" className={link} onClick={onProceed}>
          {proceedLabel}
        </button>
        <button type="button" className={link} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
