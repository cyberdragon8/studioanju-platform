"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { discardSetup } from "@/app/(app)/projects/setup-actions";
import { Button } from "@/components/ui/button";

export type DraftItem = { id: string; title: string; detail: string };

// Half finished setups, each with Continue and Discard. Discard asks once more before it removes anything.
export function SetupDrafts({ drafts }: { drafts: DraftItem[] }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const discard = async (id: string) => {
    setBusy(id);
    const result = await discardSetup(id).catch(() => null);
    setBusy(null);
    setConfirming(null);
    if (!result?.ok) return toast.error(result && "formError" in result ? result.formError : "That setup could not be discarded. Try again.");
    toast.success("Setup discarded");
    router.refresh();
  };

  return (
    <section aria-labelledby="continue-setup" data-guide="wizard.drafts.list" className="rise rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <h2 id="continue-setup" className="px-5 pb-1 pt-5 text-[1.35rem] leading-tight sm:px-6">
        Continue a Setup
      </h2>
      <ul aria-label="Unfinished setups" className="divide-y divide-border/70">
        {drafts.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
            <span className="min-w-0">
              <span className="block font-medium">{d.title}</span>
              <span className="block text-sm text-muted-foreground">{d.detail}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {confirming === d.id ? (
                <>
                  <span className="text-sm">Discard this setup?</span>
                  <Button type="button" size="sm" variant="destructive" disabled={busy === d.id} onClick={() => discard(d.id)}>
                    {busy === d.id ? "Discarding" : `Yes, Discard`}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                    Keep It
                  </Button>
                </>
              ) : (
                <>
                  <Link href={`/projects/new?setup=${d.id}`} className="inline-flex h-8 items-center rounded-md px-3.5 text-[0.8rem] font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11">
                    Continue<span className="sr-only"> {d.title}</span>
                  </Link>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(d.id)}>
                    Discard<span className="sr-only"> {d.title}</span>
                  </Button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
