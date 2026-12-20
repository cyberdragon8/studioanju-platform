"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Plus, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { approveBrief, makeBriefNow, removeTheme, saveTheme, withdrawApproval } from "@/app/(app)/settings/trends/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { formActions, formBox, quiet, quietAction, secondAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import type { ThemeAttributes, ThemeEvidence, TrendMomentum, TrendThemeKind } from "@/lib/db/schema/trends";
import { momentumLabels, themeKindLabels, THEME_KINDS, MOMENTA } from "@/lib/trends/rules";
import { emptyTheme, themeSchema, type ThemeInput } from "@/lib/trends/validation";
import { cn } from "@/lib/utils";

export type ThemeView = {
  id: string;
  kind: TrendThemeKind;
  name: string;
  description: string;
  colourHex: string | null;
  momentum: TrendMomentum;
  confidence: number;
  evidence: ThemeEvidence;
  attributes: ThemeAttributes;
  edited: boolean;
};

const momentumStyle: Record<TrendMomentum, { icon: typeof ArrowUpRight; className: string }> = {
  rising: { icon: ArrowUpRight, className: "text-[var(--success)]" },
  steady: { icon: ArrowRight, className: "text-muted-foreground" },
  fading: { icon: ArrowDownRight, className: "text-clay" },
};

/** A theme's momentum as coloured words with an arrow, never a dot. */
export function Momentum({ momentum }: { momentum: TrendMomentum }) {
  const { icon: Icon, className } = momentumStyle[momentum];
  return (
    <span className={cn("inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap", className)}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2} />
      {momentumLabels[momentum]}
    </span>
  );
}

/** Make This Month's Brief Now, with what it costs. */
export function MakeBriefButton({ label = "Make This Month's Brief Now", primary = false }: { label?: string; primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={primary ? smallPrimary : smallAction}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await makeBriefNow().catch(() => null);
        setBusy(false);
        if (!result) return void toast.error(genericFailure);
        if (!result.ok) return void toast.error("formError" in result ? result.formError : genericFailure);
        toast.success("Making this month's brief. It shows here in a minute or two.");
        router.refresh();
      }}
    >
      <RefreshCw aria-hidden />
      {busy ? "Starting" : label}
    </button>
  );
}

/** While a brief is being made, the page checks again every few seconds. */
export function RefreshWhileMaking({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => router.refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [active, router]);
  return null;
}

/** Approve Brief on a draft, Withdraw Approval on an approved brief. */
export function BriefActions({ briefId, status, themes }: { briefId: string; status: "making" | "draft" | "approved" | "failed"; themes: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<{ ok: boolean; formError?: string } | { ok: false; fieldErrors: unknown }>, done: string) => {
    setBusy(true);
    const result = await action().catch(() => null);
    setBusy(false);
    if (!result) return void toast.error(genericFailure);
    if (!result.ok) return void toast.error("formError" in result && result.formError ? result.formError : genericFailure);
    toast.success(done);
    router.refresh();
  };
  if (status === "draft") {
    return (
      <button type="button" data-guide="trends.approve" className={smallPrimary} disabled={busy || !themes} onClick={() => run(() => approveBrief(briefId), "Brief approved")}>
        <Check aria-hidden />
        {busy ? "Approving" : "Approve Brief"}
      </button>
    );
  }
  if (status === "approved") {
    return (
      <ConfirmInline
        label="Withdraw Approval"
        confirmLabel="Confirm Withdraw"
        message="It goes back to a draft and stops influencing selection."
        triggerClassName="text-sm"
        onConfirm={() => run(() => withdrawApproval(briefId), "Approval withdrawn")}
      />
    );
  }
  return null;
}

const wordsOf = (a: ThemeAttributes) => [...new Set([...a.materials, ...a.colourFamilies, ...a.styles, ...a.words])].join(", ");

function ThemeForm({ briefId, theme, onDone }: { briefId: string; theme: ThemeView | null; onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ThemeInput>({
    resolver: zodResolver(themeSchema),
    mode: "onTouched",
    defaultValues: theme ? { kind: theme.kind, name: theme.name, description: theme.description, colourHex: theme.colourHex ?? "", momentum: theme.momentum, words: wordsOf(theme.attributes) } : emptyTheme,
  });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await saveTheme(briefId, theme?.id ?? null, values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<ThemeInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      toast.success(theme ? "Theme saved" : "Theme added");
      onDone();
      router.refresh();
    } catch {
      setFormError(genericFailure);
    }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label={theme ? `Change ${theme.name}` : "Add a theme"} className={formBox}>
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          <TextField<ThemeInput> name="name" label="Theme" maxLength={60} placeholder="Warm Clay Neutrals" autoComplete="off" />
          <SelectField<ThemeInput> name="kind" label="Kind" placeholder="Choose" options={THEME_KINDS.map((k) => ({ value: k, label: themeKindLabels[k] }))} />
          <SelectField<ThemeInput> name="momentum" label="Momentum" placeholder="Choose" options={MOMENTA.map((m) => ({ value: m, label: momentumLabels[m] }))} />
          <TextField<ThemeInput> name="colourHex" label="Colour" maxLength={7} placeholder="#B8876B" autoComplete="off" hint="Optional, for colour themes" />
        </div>
        <TextAreaField<ThemeInput> name="description" label="What It Looks Like" rows={2} count={400} />
        <TextField<ThemeInput> name="words" label="Words to Match" maxLength={300} placeholder="clay, terracotta, beige, organic modern" autoComplete="off" hint="Materials, colour families and styles, with commas between" />
        <FormError message={formError} />
        <div className={formActions}>
          <button type="submit" className={smallPrimary} disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : theme ? "Save Theme" : "Add Theme"}
          </button>
          <button type="button" className={secondAction} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

function Evidence({ evidence }: { evidence: ThemeEvidence }) {
  const facts = [
    evidence.items.length ? `${evidence.items.length} ${evidence.items.length === 1 ? "article" : "articles"}` : null,
    evidence.catalogue ? `${evidence.catalogue} new in your catalogue` : null,
    evidence.studio ? `${evidence.studio} in your studio's picks and saves` : null,
    evidence.pinterest ? `${evidence.pinterest} in synced pins` : null,
  ].filter(Boolean);
  return (
    <div className="grid gap-1">
      <p className={quiet}>{facts.length ? facts.join(", ") : "Added by the studio"}</p>
      {evidence.items.length ? (
        <details className="group text-[13px]">
          <summary className="cursor-pointer text-muted-foreground underline decoration-foreground/25 underline-offset-4 hover:text-foreground">Where It Comes From</summary>
          <ul className="mt-1.5 grid gap-1">
            {evidence.items.map((item, i) => (
              <li key={i} className="min-w-0">
                {item.url ? (
                  <a href={item.url} target="_blank" rel="noreferrer noopener" className="underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                    {item.title}
                  </a>
                ) : (
                  item.title
                )}
                <span className="text-muted-foreground">, {item.source}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** The themes of a brief. On a draft each can be changed or removed, and more can be added. */
export function ThemeList({ briefId, themes, editable, footer }: { briefId: string; themes: ThemeView[]; editable: boolean; footer?: ReactNode }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      <ul aria-label="Themes" data-guide="trends.themes" className="divide-y divide-border/60">
        {themes.map((t) => (
          <li key={t.id} className="py-3 first:pt-0">
            {editing === t.id ? (
              <ThemeForm briefId={briefId} theme={t} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <span aria-hidden className="mt-0.5 size-9 shrink-0 rounded-lg ring-1 ring-inset ring-foreground/10" style={t.colourHex ? { backgroundColor: t.colourHex } : undefined}>
                  {t.colourHex ? null : <span className="flex size-full items-center justify-center rounded-lg bg-muted text-[11px] font-medium text-muted-foreground">{themeKindLabels[t.kind].slice(0, 2)}</span>}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <h3 className="font-sans text-[15px] font-semibold">{t.name}</h3>
                    <span className={quiet}>{themeKindLabels[t.kind]}</span>
                    <Momentum momentum={t.momentum} />
                    <span className={quiet}>Confidence {Math.round(t.confidence * 100)}%</span>
                    {t.edited ? <span className={quiet}>Changed by the studio</span> : null}
                  </div>
                  {t.description ? <p className="mt-0.5 text-sm leading-relaxed text-foreground/85">{t.description}</p> : null}
                  <div className="mt-1">
                    <Evidence evidence={t.evidence} />
                  </div>
                </div>
                {editable ? (
                  <span className="flex items-center gap-1">
                    <button type="button" className={quietAction} aria-label={`Change ${t.name}`} onClick={() => setEditing(t.id)}>
                      Change
                    </button>
                    <ConfirmInline
                      label="Remove"
                      ariaLabel={`Remove ${t.name}`}
                      confirmLabel="Confirm Remove"
                      triggerClassName="text-[13px] text-muted-foreground"
                      onConfirm={async () => {
                        const result = await removeTheme(briefId, t.id).catch(() => null);
                        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
                        router.refresh();
                      }}
                    />
                  </span>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editable ? (
        editing === "new" ? (
          <ThemeForm briefId={briefId} theme={null} onDone={() => setEditing(null)} />
        ) : (
          <div>
            <button type="button" className={smallAction} onClick={() => setEditing("new")}>
              <Plus aria-hidden />
              Add a Theme
            </button>
          </div>
        )
      ) : null}
      {footer}
    </div>
  );
}

