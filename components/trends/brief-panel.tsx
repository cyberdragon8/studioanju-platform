"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Armchair, ArrowDownRight, ArrowRight, ArrowUpRight, Check, ChevronDown, ExternalLink, Layers, PaintRoller, Palette, Pencil, Plus, RefreshCw, Shapes, Sparkles, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { approveBrief, makeBriefNow, removeTheme, saveTheme, withdrawApproval } from "@/app/(app)/settings/trends/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { formActions, formBox, quietAction, secondAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { SourceMark, SourceStack } from "@/components/trends/source-mark";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import type { ThemeAttributes, ThemeEvidence, TrendBriefStatus, TrendMomentum, TrendThemeKind } from "@/lib/db/schema/trends";
import { formatDate } from "@/lib/format";
import { momentumLabels, themeKindLabels, THEME_KINDS, MOMENTA } from "@/lib/trends/rules";
import { sourceRefs } from "@/lib/trends/source-mark";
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

/** Just the arrow of a theme's momentum, in its colour, for inside a chip. */
function MomentumIcon({ momentum }: { momentum: TrendMomentum }) {
  const { icon: Icon, className } = momentumStyle[momentum];
  return <Icon aria-hidden className={className} strokeWidth={2} />;
}

/** A quiet chip for a theme's facts: kind, momentum and confidence all share this one look. */
const chip = "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-muted/70 px-2 text-xs font-medium text-foreground/70 [&_svg]:size-3.5 [&_svg]:shrink-0";

const statusWords: Record<TrendBriefStatus, string> = { draft: "Draft", approved: "Approved", making: "Being Made", failed: "Not Made" };

/** A brief's state as a small calm badge beside its title. Plain words, never a dot or an alarm colour. */
export function BriefStatus({ status }: { status: TrendBriefStatus }) {
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium ring-1 ring-inset", status === "approved" ? "bg-[var(--success)]/8 text-[var(--success)] ring-[var(--success)]/20" : "bg-muted/60 text-foreground/70 ring-foreground/10")}>
      {status === "approved" ? <Check aria-hidden className="size-3.5" strokeWidth={2} /> : null}
      {statusWords[status]}
    </span>
  );
}

/** Make This Month's Brief, with what it costs. */
export function MakeBriefButton({ label = "Make This Month's Brief", primary = false, className }: { label?: string; primary?: boolean; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={cn(primary ? smallPrimary : smallAction, className)}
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
        triggerClassName={cn(smallAction, "no-underline")}
        triggerIcon={<Undo2 aria-hidden />}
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

const count = new Intl.NumberFormat("en-AU");

/** A quiet outlined chip for one fact of a theme's evidence, so it never breaks mid phrase. */
const fact = "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs text-muted-foreground ring-1 ring-inset ring-foreground/10";

function Fact({ n, one, many }: { n: number; one: string; many?: string }) {
  return (
    <li className={fact}>
      <span className="font-medium text-foreground/80">{count.format(n)}</span>
      {n === 1 || !many ? one : many}
    </li>
  );
}

/** One article a theme was read from: its source's logo, its headline and, under it, the source and date. */
function EvidenceRow({ item }: { item: ThemeEvidence["items"][number] }) {
  const body = (
    <>
      <SourceMark sourceId={item.sourceId} name={item.source} size={36} />
      <span className="grid min-w-0 gap-1">
        <span className="text-sm leading-5 font-medium break-words text-foreground decoration-foreground/40 underline-offset-4 group-hover:underline">{item.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-4 text-muted-foreground">
          <span className="break-words">{item.source}</span>
          {item.date ? (
            <>
              <span aria-hidden className="h-3 w-px bg-foreground/15" />
              <span className="whitespace-nowrap">{formatDate(item.date)}</span>
            </>
          ) : null}
        </span>
      </span>
    </>
  );
  const row = "grid grid-cols-[2.25rem_minmax(0,1fr)_1rem] items-start gap-x-3 px-3 py-3 sm:px-3.5";
  if (!item.url) return <div className={row}>{body}</div>;
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={cn(row, "group transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none")}>
      {body}
      <ExternalLink aria-hidden className="mt-0.5 size-3.5 text-muted-foreground group-hover:text-foreground" strokeWidth={1.8} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** What a theme rests on: its sources' logos and a few short facts. Where It Comes From opens the articles. */
function Evidence({ evidence }: { evidence: ThemeEvidence }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const sources = sourceRefs(evidence.items);
  const hasItems = evidence.items.length > 0;
  return (
    <div className="grid min-w-0 gap-2.5 pt-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2">
        <SourceStack sources={sources} />
        <ul aria-label="What this theme rests on" className="flex min-w-0 flex-wrap items-center gap-1.5">
          {hasItems ? <Fact n={evidence.items.length} one="Article" many="Articles" /> : null}
          {hasItems ? <Fact n={sources.length} one="Source" many="Sources" /> : null}
          {evidence.catalogue ? <Fact n={evidence.catalogue} one="in Your Catalogue" /> : null}
          {evidence.studio ? <Fact n={evidence.studio} one="in Picks and Saves" /> : null}
          {evidence.pinterest ? <Fact n={evidence.pinterest} one="in Synced Pins" /> : null}
          {!hasItems && !evidence.catalogue && !evidence.studio && !evidence.pinterest ? <li className={fact}>Added by the Studio</li> : null}
        </ul>
      </div>
      {hasItems ? (
        <div>
          <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)} className={smallAction}>
            Where It Comes From
            <ChevronDown aria-hidden className={cn("transition-transform", open && "rotate-180")} />
          </button>
        </div>
      ) : null}
      {hasItems ? (
        <ul id={listId} hidden={!open} aria-label="Articles this theme was read from" className="divide-y divide-border/60 overflow-hidden rounded-xl bg-muted/25 ring-1 ring-inset ring-foreground/[0.07]">
          {evidence.items.map((item, i) => (
            <li key={i}>
              <EvidenceRow item={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const kindIcons: Record<TrendThemeKind, LucideIcon> = { colour: Palette, material: Layers, finish: PaintRoller, form: Shapes, style: Armchair, mood: Sparkles };

/** A theme's swatch: its colour, or for a theme with no colour, an icon for its kind. */
function Swatch({ theme }: { theme: ThemeView }) {
  if (theme.colourHex) return <span aria-hidden className="size-9 rounded-lg ring-1 ring-inset ring-foreground/10" style={{ backgroundColor: theme.colourHex }} />;
  const Icon = kindIcons[theme.kind];
  return (
    <span aria-hidden className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-inset ring-foreground/[0.06]">
      <Icon className="size-4" strokeWidth={1.7} />
    </span>
  );
}

/** The themes of a brief. On a draft each can be changed or removed, and more can be added. */
export function ThemeList({ briefId, themes, editable, footer }: { briefId: string; themes: ThemeView[]; editable: boolean; footer?: ReactNode }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="grid gap-4">
      <ul aria-label="Themes" data-guide="trends.themes" className="divide-y divide-border/60">
        {themes.map((t) => (
          <li key={t.id} className="py-4 first:pt-0 last:pb-0">
            {editing === t.id ? (
              <ThemeForm briefId={briefId} theme={t} onDone={() => setEditing(null)} />
            ) : (
              <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 sm:grid-cols-[2.25rem_minmax(0,1fr)_auto]">
                <Swatch theme={t} />
                <div className="grid min-w-0 gap-1.5">
                  <h3 className="font-sans text-[15px] leading-6 font-semibold break-words">{t.name}</h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={chip}>{themeKindLabels[t.kind]}</span>
                    <span className={chip}>
                      <MomentumIcon momentum={t.momentum} />
                      {momentumLabels[t.momentum]}
                    </span>
                    <span className={chip}>Confidence {Math.round(t.confidence * 100)}%</span>
                    {t.edited ? <span className={chip}>Changed by the Studio</span> : null}
                  </div>
                  {t.description ? <p className="text-sm leading-relaxed text-foreground/85">{t.description}</p> : null}
                  <Evidence evidence={t.evidence} />
                </div>
                {editable ? (
                  <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-3 sm:-mr-2.5 sm:justify-end">
                    <button type="button" className={quietAction} aria-label={`Change ${t.name}`} onClick={() => setEditing(t.id)}>
                      <Pencil aria-hidden />
                      Change
                    </button>
                    <ConfirmInline
                      label="Remove"
                      ariaLabel={`Remove ${t.name}`}
                      confirmLabel="Confirm Remove"
                      triggerClassName={cn(quietAction, "no-underline")}
                      triggerIcon={<Trash2 aria-hidden />}
                      className="justify-end gap-x-3"
                      onConfirm={async () => {
                        const result = await removeTheme(briefId, t.id).catch(() => null);
                        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
                        router.refresh();
                      }}
                    />
                  </div>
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

