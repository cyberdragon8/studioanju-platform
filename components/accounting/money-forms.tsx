"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { approveBill, createBill, createInvoice, deleteBill, deleteInvoice, payApprovedBills, refreshFromXero, sendBillToXero, sendInvoiceToXero } from "@/app/(app)/projects/money-actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextField } from "@/components/form/field";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { Button } from "@/components/ui/button";
import { invoiceKinds, newBillSchema, newInvoiceSchema, type NewBillInput, type NewInvoiceInput } from "@/lib/validation/accounting";

const link = "text-sm underline underline-offset-4 disabled:text-muted-foreground disabled:no-underline";
const chip = "inline-flex h-8 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground disabled:hover:opacity-100";
type ActionResult = { ok: true } | { ok: false; formError?: string; fieldErrors?: unknown };

// Runs one of the row actions, shows what happened and reloads the figures.
function useRowAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, action: () => Promise<ActionResult>, done: string) => {
    setBusy(name);
    setError(null);
    const result = await action().catch(() => null);
    setBusy(null);
    if (!result?.ok) setError(result && "formError" in result && result.formError ? result.formError : genericFailure);
    else toast.success(done);
    router.refresh();
  };
  return { busy, error, run };
}

type Row = { id: string; heading: string; status: string; statusLabel: string; total: string; paid: string | null; due: string; problem: string | null; lines: { id: string; description: string; quantity: number; amount: string }[]; payments: { id: string; text: string }[] };

function RowBody({ row, children, extra }: { row: Row; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <li className="grid gap-3 px-6 py-5 transition-colors hover:bg-background/40 sm:px-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p>
          <span className="font-medium">{row.heading}</span>
          <span className="block text-sm text-muted-foreground">
            {row.statusLabel}, due {row.due}
            {row.paid ? `, ${row.paid} paid` : ""}
            {extra}
          </span>
        </p>
        <p className="text-lg font-semibold tabular-nums lining-nums">{row.total}</p>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground underline-offset-4 hover:underline">{row.lines.length === 1 ? "1 line" : `${row.lines.length} lines`}</summary>
        <ul className="mt-3 grid gap-1.5 rounded-xl bg-background/70 px-4 py-3 ring-1 ring-foreground/[0.06]">
          {row.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-6">
              <span>
                {line.quantity > 1 ? `${line.quantity} x ` : ""}
                {line.description}
              </span>
              <span className="shrink-0">{line.amount}</span>
            </li>
          ))}
        </ul>
        {row.payments.length ? <p className="mt-3 text-muted-foreground">Payments: {row.payments.map((p) => p.text).join(", ")}</p> : null}
      </details>
      {row.problem && row.status === "draft" ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          Not sent: {row.problem}
        </p>
      ) : null}
      {children}
    </li>
  );
}

export function InvoiceRow({ projectId, invoice, canSend }: { projectId: string; canSend: boolean; invoice: Row & { onlineUrl: string | null } }) {
  const { busy, error, run } = useRowAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <RowBody row={invoice}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {invoice.status === "draft" ? (
          <>
            <button type="button" className={chip} disabled={!canSend || busy !== null} aria-label={`Send ${invoice.heading} to Xero`} onClick={() => run("send", () => sendInvoiceToXero(projectId, invoice.id), "Invoice sent to Xero")}>
              {busy === "send" ? "Sending" : "Send to Xero"}
            </button>
            {confirming ? (
              <>
                <button type="button" className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 pointer-coarse:h-11 dark:text-[#1c1a18]" onClick={() => run("delete", () => deleteInvoice(projectId, invoice.id), "Draft deleted")}>
                  Confirm Delete
                </button>
                <button type="button" className={link} onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className={link} aria-label={`Delete ${invoice.heading}`} onClick={() => setConfirming(true)}>
                Delete Draft
              </button>
            )}
          </>
        ) : null}
        {invoice.onlineUrl ? (
          <a href={invoice.onlineUrl} target="_blank" rel="noreferrer noopener" className={link}>
            Open the Client&apos;s Payment Page
          </a>
        ) : null}
      </div>
      <FormError message={error} />
    </RowBody>
  );
}

export function BillRow({ projectId, bill, canSend, canApprove }: { projectId: string; canSend: boolean; canApprove: boolean; bill: Row & { order: string | null } }) {
  const { busy, error, run } = useRowAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <RowBody row={bill} extra={bill.order ? `, for order ${bill.order}` : ""}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {bill.status === "draft" ? (
          <>
            <button type="button" className={chip} disabled={!canSend || busy !== null} aria-label={`Send ${bill.heading} to Xero`} onClick={() => run("send", () => sendBillToXero(projectId, bill.id), "Bill sent to Xero")}>
              {busy === "send" ? "Sending" : "Send to Xero"}
            </button>
            {confirming ? (
              <>
                <button type="button" className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 pointer-coarse:h-11 dark:text-[#1c1a18]" onClick={() => run("delete", () => deleteBill(projectId, bill.id), "Draft deleted")}>
                  Confirm Delete
                </button>
                <button type="button" className={link} onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className={link} aria-label={`Delete ${bill.heading}`} onClick={() => setConfirming(true)}>
                Delete Draft
              </button>
            )}
          </>
        ) : null}
        {bill.status === "in_xero" && canApprove ? (
          <button type="button" className={chip} disabled={!canSend || busy !== null} aria-label={`Approve ${bill.heading} for payment`} onClick={() => run("approve", () => approveBill(projectId, bill.id), "Bill approved")}>
            {busy === "approve" ? "Approving" : "Approve for Payment"}
          </button>
        ) : null}
      </div>
      <FormError message={error} />
    </RowBody>
  );
}

export function RefreshMoney({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex h-9 items-center rounded-md border border-input bg-card px-4 font-medium transition-colors hover:border-foreground disabled:text-muted-foreground pointer-coarse:h-11"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await refreshFromXero(projectId).catch(() => null);
        setBusy(false);
        if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
        toast.success(result.checked === 0 ? "Nothing is waiting on Xero" : "Updated from Xero");
        router.refresh();
      }}
    >
      {busy ? "Checking Xero" : "Check Xero for Payments"}
    </button>
  );
}

export function NewInvoice({ projectId, defaultDue, defaultPercent = "50" }: { projectId: string; defaultDue: string; defaultPercent?: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NewInvoiceInput>({ resolver: zodResolver(newInvoiceSchema), mode: "onTouched", defaultValues: { kind: "deposit", basis: "percent", percent: defaultPercent, amount: "", dueDate: defaultDue } });
  const kind = useWatch({ control: form.control, name: "kind" });
  const basis = useWatch({ control: form.control, name: "basis" });
  const guard = useMarginGuard();
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await guard.run((ack) => createInvoice(projectId, values, ack)).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<NewInvoiceInput>(form.setError, result.fieldErrors);
      else setFormError(result.formError);
      return;
    }
    toast.success("Draft invoice created");
    form.reset({ ...values, amount: "" });
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={submit} noValidate aria-label="New invoice" className="grid max-w-3xl gap-x-4 gap-y-1 sm:grid-cols-2">
        {guard.dialog}
        <SelectField<NewInvoiceInput> name="kind" label="Kind of Invoice" tip="money.invoice_kind" placeholder="Choose a kind" options={invoiceKinds} />
        <TextField<NewInvoiceInput> name="dueDate" label="Payment Due" type="date" />
        {kind === "final" ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">A final invoice lists every selected item at the client&apos;s price, less everything already invoiced.</p>
        ) : (
          <>
            <SelectField<NewInvoiceInput>
              name="basis"
              label="Work Out the Amount As"
              placeholder="Choose"
              options={[
                { value: "percent", label: "A percentage of the selected items" },
                { value: "amount", label: "A set amount" },
              ]}
            />
            {basis === "percent" ? <TextField<NewInvoiceInput> name="percent" label="Percentage" inputMode="decimal" hint="For example 50 for half." /> : <TextField<NewInvoiceInput> name="amount" label="Amount Including GST (AUD)" inputMode="decimal" before="$" />}
          </>
        )}
        <div className="grid gap-3 sm:col-span-2">
          <FormError message={formError} />
          <div>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Creating" : "Create Draft Invoice"}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

export function NewBill({ projectId, orders, today, defaultDue }: { projectId: string; orders: { value: string; label: string }[]; today: string; defaultDue: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NewBillInput>({ resolver: zodResolver(newBillSchema), mode: "onTouched", defaultValues: { requestId: orders.length === 1 ? orders[0].value : "", supplierReference: "", issueDate: today, dueDate: defaultDue, total: "" } });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await createBill(projectId, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<NewBillInput>(form.setError, result.fieldErrors);
      else setFormError(result.formError);
      return;
    }
    toast.success("Draft bill created");
    form.reset({ requestId: "", supplierReference: "", issueDate: today, dueDate: defaultDue, total: "" });
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={submit} noValidate aria-label="Record a supplier bill" className="grid max-w-3xl gap-x-4 gap-y-1 sm:grid-cols-2">
        <SelectField<NewBillInput> name="requestId" label="Purchase Order" placeholder="Choose a purchase order" options={orders} />
        <TextField<NewBillInput> name="supplierReference" label="Supplier's Invoice Number" maxLength={100} />
        <TextField<NewBillInput> name="issueDate" label="Date on the Invoice" type="date" />
        <TextField<NewBillInput> name="dueDate" label="Payment Due" type="date" />
        <TextField<NewBillInput> name="total" label="Total Including GST (AUD)" inputMode="decimal" before="$" hint="The total on the supplier's invoice, with freight." />
        <div className="grid gap-3 sm:col-span-2">
          <FormError message={formError} />
          <div>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Creating" : "Create Draft Bill"}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

export function PayBills({ projectId, bills, bankChosen }: { projectId: string; bankChosen: boolean; bills: { id: string; label: string; amount: string }[] }) {
  const router = useRouter();
  const group = useId();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!bankChosen) return <p className="text-sm font-medium text-destructive">Choose the bank account for paying suppliers in Accounting settings first.</p>;
  return (
    <form
      aria-label="Pay approved bills"
      className="grid max-w-2xl gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!chosen.length) return setError("Tick at least one bill to pay.");
        setBusy(true);
        setError(null);
        const result = await payApprovedBills(projectId, chosen).catch(() => null);
        setBusy(false);
        if (!result?.ok) return setError(result?.formError ?? genericFailure);
        toast.success(result.paid === 1 ? "1 bill added to a batch payment" : `${result.paid} bills added to a batch payment`);
        setChosen([]);
        router.refresh();
      }}
    >
      <ul className="divide-y divide-border/70 overflow-hidden rounded-xl bg-background/50 ring-1 ring-foreground/[0.06]">
        {bills.map((bill) => (
          <li key={bill.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3">
            <label htmlFor={`${group}-${bill.id}`} className="flex items-center gap-3">
              <input
                id={`${group}-${bill.id}`}
                type="checkbox"
                className="size-4 accent-[var(--foreground)]"
                checked={chosen.includes(bill.id)}
                onChange={(e) => {
                  setError(null);
                  setChosen((c) => (e.target.checked ? [...c, bill.id] : c.filter((id) => id !== bill.id)));
                }}
              />
              {bill.label}
            </label>
            <span>{bill.amount}</span>
          </li>
        ))}
      </ul>
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Sending to Xero" : "Pay Selected Bills"}
        </Button>
      </div>
    </form>
  );
}
