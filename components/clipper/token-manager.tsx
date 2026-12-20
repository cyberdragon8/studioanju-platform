"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createClipperToken, revokeClipperToken } from "@/app/(app)/catalogue/clipper/actions";
import { applyServerErrors, FormError, genericFailure, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { tokenNameSchema, type TokenNameInput } from "@/lib/validation/clipper";

export type TokenRow = { id: string; name: string; prefix: string; created: string; lastUsed: string };

export function TokenManager({ tokens }: { tokens: TokenRow[] }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const form = useForm<TokenNameInput>({ resolver: zodResolver(tokenNameSchema), mode: "onTouched", defaultValues: { name: "" } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await createClipperToken(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<TokenNameInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    setFresh(result.token);
    setCopied(false);
    form.reset({ name: "" });
    router.refresh();
  });

  return (
    <div className="grid gap-6">
      {fresh ? (
        <div role="region" aria-label="Your new token" className="rounded-xl bg-background/70 p-5 ring-1 ring-foreground/[0.08]">
          <p className="font-medium">Copy Your Token Now</p>
          <p className="mt-1 text-sm text-muted-foreground">This is the only time it is shown. Paste it into the Web Clipper when it asks you to connect. If you lose it, revoke it and create another.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p data-testid="new-clipper-token" className="min-w-0 flex-1 break-all rounded-lg bg-card px-3.5 py-2.5 text-sm ring-1 ring-foreground/[0.08]">
              {fresh}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(fresh).catch(() => null);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy Token"}
            </Button>
          </div>
          <button type="button" className="mt-4 text-sm underline underline-offset-4" onClick={() => setFresh(null)}>
            I Have Saved It
          </button>
        </div>
      ) : null}

      {tokens.length ? (
        <ul aria-label="Your tokens" className="divide-y divide-border/70 overflow-hidden rounded-xl ring-1 ring-foreground/[0.08]">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-card px-5 py-4">
              <div className="min-w-0">
                <p className="font-medium">{t.name}</p>
                <p className="text-sm text-muted-foreground">
                  Starts with {t.prefix}. Created {t.created}. {t.lastUsed}
                </p>
              </div>
              <ConfirmInline
                label="Revoke"
                ariaLabel={`Revoke the token ${t.name}`}
                confirmLabel="Confirm Revoke"
                message={`The Web Clipper using ${t.name} stops working straight away.`}
                onConfirm={async () => {
                  const result = await revokeClipperToken(t.id).catch(() => null);
                  if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
                  toast.success("Token revoked");
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">You have no tokens yet. Create one to connect the Web Clipper.</p>
      )}

      <FormProvider {...form}>
        <form onSubmit={onSubmit} noValidate aria-label="Create a token" className="grid gap-3 sm:grid-cols-[minmax(0,22rem)_auto] sm:items-start">
          <TextField<TokenNameInput> name="name" label="Token Name" maxLength={60} placeholder="For example, Work Laptop" autoComplete="off" />
          <Button type="submit" disabled={form.formState.isSubmitting} className="sm:mt-[1.625rem]">
            {form.formState.isSubmitting ? "Creating" : "Create Token"}
          </Button>
          <div className="sm:col-span-2">
            <FormError message={formError} />
          </div>
        </form>
      </FormProvider>
    </div>
  );
}
