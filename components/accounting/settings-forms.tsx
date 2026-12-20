"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { checkXeroNow, disconnectXero, saveCardAccount, saveFinanceSettings, saveMapping } from "@/app/(app)/settings/accounting/actions";
import { applyServerErrors, CheckboxField, FormError, genericFailure, rowsGrid, SelectField, SwitchField, TextField } from "@/components/form/field";
import { FormPage } from "@/components/form/form-page";
import { cardForm, SaveBar } from "@/components/settings/kit";

import { monthOptions } from "@/lib/finance/settings";
import { cardAccountSchema, financeSettingsSchema, mappingSchema, type CardAccountInput, type FinanceSettingsInput, type MappingInput } from "@/lib/validation/accounting";
import type { XeroChoices } from "@/lib/xero/sync";

const link = "text-sm underline underline-offset-4 disabled:text-muted-foreground disabled:no-underline";

export function AccountingForms({ connected, live }: { connected: boolean; live: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        {/* A plain link, because connecting leaves the app for Xero and comes back. */}
        {live ? null : (
          <a href="/api/xero/connect" className="inline-flex h-12 items-center rounded-md bg-foreground px-7 text-[15px] font-medium text-background shadow-sm transition-colors hover:bg-foreground/85">
            {connected ? "Reconnect Xero" : "Connect Xero"}
          </a>
        )}
        {live ? (
          <button
            type="button"
            className={link}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const result = await checkXeroNow().catch(() => null);
              setBusy(false);
              if (!result?.ok) return setError(result?.formError ?? genericFailure);
              toast.success(result.checked === 0 ? "Nothing is waiting on Xero" : `Checked ${result.checked} against Xero`);
              router.refresh();
            }}
          >
            {busy ? "Checking" : "Check Xero for Payments Now"}
          </button>
        ) : null}
        {connected ? (
          confirming ? (
            <>
              <button
                type="button"
                className={`${link} font-medium text-destructive`}
                onClick={async () => {
                  setError(null);
                  const result = await disconnectXero().catch(() => null);
                  if (!result?.ok) return setError(genericFailure);
                  toast.success("Xero disconnected");
                  setConfirming(false);
                  router.replace("/settings/accounting");
                  router.refresh();
                }}
              >
                Confirm Disconnect
              </button>
              <button type="button" className={link} onClick={() => setConfirming(false)}>
                Keep Connected
              </button>
            </>
          ) : (
            <button type="button" className={link} onClick={() => setConfirming(true)}>
              Disconnect Xero
            </button>
          )
        ) : null}
      </div>
      {confirming ? <p className="max-w-2xl text-sm text-muted-foreground">Invoices and bills already sent stay in Xero and stay listed here, but their payment status will stop updating.</p> : null}
      <FormError message={error} />
    </div>
  );
}

export function MappingForm({ choices, initial }: { choices: XeroChoices; initial: MappingInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<MappingInput>({ resolver: zodResolver(mappingSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveMapping(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<MappingInput>(form.setError, result.fieldErrors);
      else setFormError(result.formError);
      return;
    }
    toast.success("Accounting settings saved");
    form.reset(values);
    router.refresh();
  });

  return (
    <FormPage form={form} onSubmit={submit} label="Accounts and tax" embedded layout="rows" className={cardForm} bodyClassName={rowsGrid}>
        <SelectField<MappingInput> name="salesAccountCode" label="Account for Client Invoices" tip="xero.sales_account" placeholder="Choose an account" options={choices.revenueAccounts} />
        <SelectField<MappingInput> name="salesTaxType" label="Tax Rate for Client Invoices" placeholder="Choose a tax rate" options={choices.salesTaxes} />
        <SelectField<MappingInput> name="purchasesAccountCode" label="Account for Supplier Bills" tip="xero.purchases_account" placeholder="Choose an account" options={choices.costAccounts} />
        <SelectField<MappingInput> name="purchasesTaxType" label="Tax Rate for Supplier Bills" placeholder="Choose a tax rate" options={choices.purchaseTaxes} />
        <SelectField<MappingInput> name="bankAccountId" label="Bank Account for Paying Suppliers" tip="xero.bank_account" placeholder="Not chosen" allowEmpty options={choices.bankAccounts} hint="Needed only to pay bills in a batch." />
        <SelectField<MappingInput> name="trackingCategoryName" label="Tracking Category for Projects" tip="xero.tracking" placeholder="Do not track by project" allowEmpty options={choices.trackingCategories} />
        <SelectField<MappingInput> name="brandingThemeId" label="Invoice Design" placeholder="Xero's default" allowEmpty options={choices.brandingThemes} />
        <div>
          <CheckboxField<MappingInput> name="approveInvoices" label="Approve Client Invoices as They Are Sent" tip="xero.approve_invoices" />
        </div>
        <div>
          <SaveBar label="Save Accounting Settings" error={formError} />
        </div>
    </FormPage>
  );
}

export function CardAccountForm({ options, initial }: { options: { value: string; label: string }[]; initial: CardAccountInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CardAccountInput>({ resolver: zodResolver(cardAccountSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveCardAccount(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<CardAccountInput>(form.setError, result.fieldErrors);
      else setFormError(result.formError);
      return;
    }
    toast.success(result.sent ? `Card account saved. ${result.sent === 1 ? "1 waiting payment" : `${result.sent} waiting payments`} sent to Xero.` : "Card account saved");
    form.reset(values);
    router.refresh();
  });
  return (
    <FormPage form={form} onSubmit={submit} label="Card payments account" embedded layout="rows" className={cardForm} bodyClassName={rowsGrid}>
        <SelectField<CardAccountInput>
          name="cardAccountId"
          label="Card Payments Account"
          placeholder="Not chosen"
          allowEmpty
          options={options}
          hint="Usually a clearing account for your payment provider. Card payments are recorded here in Xero."
        />
        <SaveBar label="Save Card Payments Account" error={formError} />
    </FormPage>
  );
}

export function FinanceSettingsForm({ initial }: { initial: FinanceSettingsInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FinanceSettingsInput>({ resolver: zodResolver(financeSettingsSchema), mode: "onTouched", defaultValues: initial });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveFinanceSettings(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      applyServerErrors<FinanceSettingsInput>(form.setError, result.fieldErrors);
      return;
    }
    toast.success("Finance settings saved");
    form.reset(values);
    router.refresh();
  });
  return (
    <FormPage form={form} onSubmit={submit} label="Finance settings" embedded layout="rows" className={cardForm} bodyClassName={rowsGrid}>
        <div>
          <SwitchField<FinanceSettingsInput> name="gstRegistered" label="Registered for GST" description="Turn off if the studio is not registered. No GST is then worked out." />
        </div>
        <SelectField<FinanceSettingsInput>
          name="basPeriod"
          label="BAS Lodged"
          placeholder="Choose"
          options={[
            { value: "quarterly", label: "Quarterly" },
            { value: "monthly", label: "Monthly" },
          ]}
        />
        <SelectField<FinanceSettingsInput> name="financialYearStartMonth" label="Financial Year Starts" placeholder="Choose a month" options={monthOptions} hint="July for most Australian businesses." />
        <TextField<FinanceSettingsInput> name="paymentTermsDays" label="Payment Terms" size="xs" inputMode="numeric" after="days" hint="Sets the due date on new client invoices." />
        <TextField<FinanceSettingsInput> name="depositPercent" label="Client Deposit" size="xs" inputMode="decimal" after="%" hint="Suggested on a new deposit invoice." />
        <div>
          <SaveBar label="Save Finance Settings" error={formError} />
        </div>
    </FormPage>
  );
}

// A value to paste somewhere else, such as a web address for the Xero or Stripe dashboard, with a Copy button.
export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-1.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 rounded-lg bg-background px-3 py-2 text-sm break-all ring-1 ring-foreground/10">{value}</code>
        <button
          type="button"
          className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              toast.success("Copied");
              setTimeout(() => setCopied(false), 2000);
            } catch {
              toast.error("Could not copy. Select the address and copy it instead.");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
