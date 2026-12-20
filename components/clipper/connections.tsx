"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronRight, Laptop } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createClipperToken, revokeClipperToken } from "@/app/(app)/catalogue/clipper/actions";
import { applyServerErrors, FormError, genericFailure, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { browserName } from "@/lib/clipper/connect";
import { tokenNameSchema, type TokenNameInput } from "@/lib/validation/clipper";

// The browsers connected to the Web Clipper. On screen it is always a "connection". Underneath, each one is a
// personal key the extension signs in with, shown once only when it is made by hand.

export type ConnectionRow = { id: string; name: string; lastUsed: string };

export function ConnectionList({ connections }: { connections: ConnectionRow[] }) {
  const router = useRouter();
  if (!connections.length) return <p className="text-sm text-muted-foreground">No browsers connected yet.</p>;
  return (
    <ul aria-label="Your connections" className="divide-y divide-border/70 overflow-hidden rounded-xl ring-1 ring-foreground/[0.08]">
      {connections.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-card px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70">
              <Laptop className="size-4" strokeWidth={1.7} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">Connected on {c.name}</p>
              <p className="text-[13px] text-muted-foreground">{c.lastUsed}</p>
            </div>
          </div>
          <ConfirmInline
            label="Disconnect"
            ariaLabel={`Disconnect ${c.name}`}
            confirmLabel="Confirm Disconnect"
            message={`The Web Clipper on ${c.name} stops working straight away.`}
            onConfirm={async () => {
              const result = await revokeClipperToken(c.id).catch(() => null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              toast.success("Disconnected");
              router.refresh();
            }}
          />
        </li>
      ))}
    </ul>
  );
}

/** The fallback when one click Connect cannot reach the extension: make a key here and paste it in. */
export function PasteKey({ open = false }: { open?: boolean }) {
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
    <details open={open} className="group text-sm" data-guide="clipper.paste">
      <summary
        className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-0 [&::-webkit-details-marker]:hidden"
        onClick={() => {
          // The name is filled in for this browser the first time the box opens. It can be changed.
          if (!form.getValues("name")) form.setValue("name", browserName(navigator.userAgent));
        }}
      >
        <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" strokeWidth={2} />
        Connect by Pasting a Key
      </summary>
      <div className="mt-3 grid gap-4">
        <p className="text-muted-foreground">Use this when the Connect button cannot find the Web Clipper. Make a key, then paste it into the Web Clipper.</p>
        {fresh ? (
          <div role="region" aria-label="Your new key" className="rounded-xl bg-background/70 p-4 ring-1 ring-foreground/[0.08]">
            <p className="font-medium">Copy Your Key Now</p>
            <p className="mt-1 text-muted-foreground">It is only shown once. Open the Web Clipper, choose Connect by Pasting a Key and paste it there.</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p data-testid="new-clipper-token" className="min-w-0 flex-1 break-all rounded-lg bg-card px-3 py-2 ring-1 ring-foreground/[0.08]">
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
                {copied ? "Copied" : "Copy Key"}
              </Button>
            </div>
            <button type="button" className="mt-3 underline underline-offset-4" onClick={() => setFresh(null)}>
              Done
            </button>
          </div>
        ) : null}
        <FormProvider {...form}>
          <form onSubmit={onSubmit} noValidate aria-label="Make a key" className="grid gap-3 sm:grid-cols-[minmax(0,18rem)_auto] sm:items-start">
            <TextField<TokenNameInput> name="name" label="Connection Name" maxLength={60} placeholder="For example, Work Laptop" autoComplete="off" />
            <Button type="submit" variant="outline" disabled={form.formState.isSubmitting} className="sm:mt-[1.625rem]">
              {form.formState.isSubmitting ? "Making" : "Make a Key"}
            </Button>
            <div className="sm:col-span-2">
              <FormError message={formError} />
            </div>
          </form>
        </FormProvider>
      </div>
    </details>
  );
}
