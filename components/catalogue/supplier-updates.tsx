"use client";

import { Check, ChevronDown, Clock, Info, RefreshCw, RotateCcw, Square, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { retrySupplierUpdate, stopSupplierUpdate, supplierUpdateStatus, updateAllSuppliers } from "@/app/(app)/suppliers/update-actions";
import { Drawer } from "@/components/selection/drawer";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { roundTitle } from "@/lib/scraping/round-notice";
import { drawerRows, durationText, whenText, type DrawerRow, type RoundSummary } from "@/lib/scraping/rounds";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";
import type { UpdateStatus } from "@/lib/scraping/updates";
import { cn } from "@/lib/utils";

// The latest supplier update round: a slim banner at the top of the Catalogue, or a compact control in the Suppliers
// header. Studio admins can start Update All Suppliers, stop it, and retry suppliers that failed. While a round is
// going it checks every few seconds. See Details shows the round's progress, its totals and each supplier's last run,
// running and failed ones first. Update All reads only new and changed products; the arrow beside it offers Full
// Refresh, which reads every product again. The summary link (/catalogue?updates=open) opens See Details straight away.

const POLL_MS = 5000;
const n = (v: number) => v.toLocaleString("en-AU");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

const look = {
  clean: { icon: Check, box: "bg-sage/10 ring-sage/25 dark:bg-sage/12", tone: "text-sage" },
  failed: { icon: TriangleAlert, box: "bg-clay/10 ring-clay/25 dark:bg-clay/12", tone: "text-clay" },
  running: { icon: RefreshCw, box: "bg-muted/70 ring-foreground/10", tone: "text-muted-foreground" },
  none: { icon: Info, box: "bg-muted/70 ring-foreground/10", tone: "text-muted-foreground" },
} as const;

export function SupplierUpdates({ initial, canManage, variant, initialOpen = false }: { initial: UpdateStatus; canManage: boolean; variant: "banner" | "compact"; initialOpen?: boolean }) {
  const [status, setStatus] = useState(initial);
  const [open, setOpen] = useState(initialOpen && Boolean(initial.round));
  const close = () => {
    setOpen(false);
    // Closing forgets the link that opened it, so a refresh does not open it again.
    const url = new URL(window.location.href);
    if (url.searchParams.has("updates")) {
      url.searchParams.delete("updates");
      window.history.replaceState(null, "", url);
    }
  };
  const [pending, startTransition] = useTransition();
  const running = status.state === "running";

  const refresh = useCallback(async () => {
    const next = await supplierUpdateStatus().catch(() => null);
    if (next) setStatus(next);
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [running, refresh]);

  const act = (run: () => Promise<{ ok: true; queued?: number; removed?: number } | { ok: false; formError: string }>, done: (r: { queued?: number; removed?: number }) => string) =>
    startTransition(async () => {
      const result = await run().catch(() => null);
      if (!result) toast.error("That did not work. Try again in a minute.");
      else if (!result.ok) toast.error(result.formError);
      else toast.success(done(result));
      await refresh();
    });

  const updateAll = (mode: "changes" | "full") =>
    act(
      () => updateAllSuppliers(mode),
      (r) => `${mode === "full" ? "Full refresh of" : "Updating"} ${plural(r.queued ?? 0, "supplier", "suppliers")}, three at a time`,
    );
  const stop = () => act(stopSupplierUpdate, (r) => (r.removed ? `Stopped. ${plural(r.removed, "supplier", "suppliers")} will not start. Any running now will finish.` : "Stopped. The suppliers running now will finish."));
  const retry = (supplierId?: string) => act(() => retrySupplierUpdate(status.round!.key, supplierId), (r) => `Retrying ${plural(r.queued ?? 0, "supplier", "suppliers")}`);

  const round = status.round;
  const { icon: Icon, box, tone } = look[status.state];
  const details = round ? (
    <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} data-guide="catalogue.update-details">
      See Details
    </Button>
  ) : null;
  const actions = (
    <>
      {details}
      {canManage && status.state === "failed" ? (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => retry()}>
          <RotateCcw aria-hidden />
          Retry Failed
        </Button>
      ) : null}
      {canManage && running ? (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={stop}>
          <Square aria-hidden />
          Stop
        </Button>
      ) : null}
      {canManage && !running ? (
        <span className="inline-flex items-center">
          <Button
            type="button"
            variant={variant === "compact" ? "outline" : "ghost"}
            size="sm"
            disabled={pending}
            onClick={() => updateAll("changes")}
            title="Reads new and changed products only"
            className="rounded-r-none"
            data-guide={variant === "banner" ? "catalogue.update-all" : "suppliers.update-all"}
          >
            <RefreshCw aria-hidden />
            Update All Suppliers
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button type="button" variant={variant === "compact" ? "outline" : "ghost"} size="sm" disabled={pending} className="-ml-px rounded-l-none px-1.5" aria-label="Choose how to update" data-guide={variant === "banner" ? "catalogue.update-mode" : "suppliers.update-mode"} />}
            >
              <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-64">
              <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" onClick={() => updateAll("changes")}>
                <span className="font-medium">New and Changed</span>
                <span className="text-[12.5px] text-muted-foreground">Reads only new and changed products. Quick.</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" onClick={() => updateAll("full")}>
                <span className="font-medium">Full Refresh</span>
                <span className="text-[12.5px] text-muted-foreground">Reads every product again. Slower.</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      ) : null}
    </>
  );

  const drawer = round ? (
    <Drawer
      open={open}
      onClose={close}
      eyebrow={`${roundTitle(round.key)}, ${round.full ? "Full Refresh" : "New and Changed"}`}
      title="Supplier Updates"
      description={status.text}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-0 text-[13px] leading-snug text-muted-foreground">
            {canManage ? (
              <>
                When it finishes, a summary goes to the people chosen in{" "}
                <Link href="/settings/suppliers" className="underline underline-offset-4 hover:text-foreground">
                  Supplier Settings
                </Link>
                .
              </>
            ) : (
              "When it finishes, a summary goes to the studio admins."
            )}
          </p>
          {canManage && (round.failed.length > 0 || running) ? (
            <div className="flex flex-wrap items-center gap-2" data-guide="catalogue.update-footer">
              {round.failed.length > 0 ? (
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => retry()}>
                  <RotateCcw aria-hidden />
                  Retry Failed
                </Button>
              ) : null}
              {running ? (
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={stop}>
                  <Square aria-hidden />
                  Stop
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      }
    >
      <RoundOverview round={round} />
      <div role="list" aria-label="Each supplier's last run" className="mt-5 border-t border-border">
        <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_repeat(4,4.25rem)] gap-x-2 border-b border-border py-2 text-[11.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground sm:grid">
          <span>Supplier</span>
          {countColumns.map((c) => (
            <span key={c.key} className="text-right">
              {c.label}
            </span>
          ))}
        </div>
        {drawerRows(round.rows).map((row) => (
          <SupplierRow key={row.id} row={row} logo={status.logos ? (status.logos[row.supplierId] ?? { src: null, background: null }) : null} canRetry={canManage && row.group === "failed"} pending={pending} onRetry={() => retry(row.supplierId)} />
        ))}
      </div>
    </Drawer>
  ) : null;

  if (variant === "compact") {
    // Only admins can start an update, so the control is theirs, plus the line while a round is going.
    if (!canManage && !running) return null;
    return (
      <div className="flex flex-wrap items-center gap-2" data-guide="suppliers.updates">
        {running ? (
          <p role="status" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <RefreshCw aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
            {status.text}
          </p>
        ) : null}
        {actions}
        {drawer}
      </div>
    );
  }

  if (status.state === "none" && !canManage) return null;
  return (
    <section aria-label="Catalogue updates" data-guide="catalogue.updates" className={cn("rise mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-4 py-2 ring-1 ring-inset", box)}>
      <p role="status" className="flex min-w-0 items-center gap-2.5 py-1 text-[14px] leading-snug">
        <Icon aria-hidden className={cn("size-4 shrink-0", tone, running && "animate-spin motion-reduce:animate-none")} strokeWidth={1.9} />
        <span className="min-w-0">{status.text}</span>
      </p>
      <div className="-my-0.5 flex flex-wrap items-center gap-1.5">{actions}</div>
      {drawer}
    </section>
  );
}

const countColumns = [
  { key: "productsNew", label: "New", word: "new" },
  { key: "productsChanged", label: "Changed", word: "changed" },
  { key: "pricesChanged", label: "Price", word: "price changes" },
  { key: "productsUnchanged", label: "Unchanged", word: "unchanged" },
] as const;

const chipTone = { plain: "bg-muted/70 text-foreground", clay: "bg-clay/10 text-clay" } as const;

/** Progress across the round, then the round's totals as small figures. */
function RoundOverview({ round }: { round: RoundSummary }) {
  const share = round.suppliers ? Math.round((round.done / round.suppliers) * 100) : 0;
  const chips: { label: string; value: number; tone: keyof typeof chipTone }[] = [
    { label: "New", value: round.productsNew, tone: "plain" },
    { label: "Changed", value: round.productsChanged, tone: "plain" },
    { label: "Price Changes", value: round.pricesChanged, tone: "plain" },
    { label: "Possibly Discontinued", value: round.discontinued, tone: "plain" },
    { label: "Failed", value: round.failed.length, tone: round.failed.length ? "clay" : "plain" },
  ];
  return (
    <section aria-label="Progress" data-guide="catalogue.update-progress">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <p className="font-medium">
          {n(round.done)} of {plural(round.suppliers, "supplier", "suppliers")} done
        </p>
        <p className="text-[13px] text-muted-foreground">{round.waiting + round.running ? `${n(round.running)} running, ${n(round.waiting)} in the queue` : "Finished"}</p>
      </div>
      <div role="progressbar" aria-label="Suppliers done" aria-valuemin={0} aria-valuemax={round.suppliers} aria-valuenow={round.done} className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none", round.failed.length ? "bg-clay" : "bg-sage")} style={{ width: `${share}%` }} />
      </div>
      <ul aria-label="Totals" className="mt-4 flex flex-wrap gap-2">
        {chips.map((c) => (
          <li key={c.label} className={cn("inline-flex items-baseline gap-1.5 rounded-md px-2.5 py-1 text-[13px]", chipTone[c.tone])}>
            <span className="font-semibold tabular-nums">{n(c.value)}</span>
            <span className={c.tone === "plain" ? "text-muted-foreground" : undefined}>{c.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The state of one supplier's run: an icon and words in one colour, and one quieter line under it. */
function rowState(row: DrawerRow, now: Date): { icon: typeof Check; tone: string; label: string; spin?: boolean; detail: string | null } {
  const started = new Date(row.startedAt);
  const finished = row.finishedAt ? new Date(row.finishedAt) : null;
  const took = finished ? durationText(finished.getTime() - started.getTime()) : null;
  const pages = row.pagesFetched ? `, ${plural(row.pagesFetched, "page", "pages")} read` : "";
  if (row.status === "running" || row.status === "queued") return { icon: RefreshCw, tone: "text-foreground", label: row.status === "queued" ? "Starting" : "Running", spin: true, detail: `Started ${whenText(started, now)}${pages}` };
  if (row.status === "waiting") return { icon: Clock, tone: "text-muted-foreground", label: row.queuePosition ? `In the queue, position ${n(row.queuePosition)}` : "In the queue", detail: null };
  if (row.status === "failed") return { icon: TriangleAlert, tone: "text-clay", label: "Failed", detail: row.problem };
  const when = finished ? `Finished ${whenText(finished, now)}` : null;
  if (row.status === "partial") return { icon: TriangleAlert, tone: "text-ochre", label: took ? `Done with gaps in ${took}` : "Done with gaps", detail: [row.problem, when].filter(Boolean).join(" ") || null };
  return { icon: Check, tone: "text-sage", label: took ? `Done in ${took}` : "Done", detail: `${when ?? ""}${pages}${row.fullRefresh ? ", full refresh" : ""}`.replace(/^, /, "") || null };
}

function SupplierRow({ row, logo, canRetry, pending, onRetry }: { row: DrawerRow; logo: SupplierMark | null; canRetry: boolean; pending: boolean; onRetry: () => void }) {
  const state = rowState(row, new Date());
  const Icon = state.icon;
  // A supplier still waiting has read nothing yet, so it shows no figures at all.
  const counts = row.group === "waiting" ? [] : countColumns.map((c) => ({ ...c, value: row[c.key] }));
  return (
    <div role="listitem" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-2 border-b border-border py-3.5 sm:grid-cols-[minmax(0,1fr)_repeat(4,4.25rem)]">
      <div className="flex min-w-0 items-start gap-3">
        <SupplierLogo name={row.supplierName} mark={logo} size={24} className="mt-0.5" />
        <div className="min-w-0">
          <Link href={`/suppliers/${row.supplierId}`} className="font-medium underline-offset-4 hover:underline">
            {row.supplierName}
          </Link>
          <p className={cn("mt-0.5 flex items-center gap-1.5 text-[13px] font-medium leading-5", state.tone)}>
            <Icon aria-hidden className={cn("size-3.5 shrink-0", state.spin && "animate-spin motion-reduce:animate-none")} />
            {state.label}
          </p>
          {state.detail ? <p className={cn("mt-0.5 text-[13px] leading-snug", row.status === "failed" ? "text-clay/90" : "text-muted-foreground")}>{state.detail}</p> : null}
          {canRetry ? (
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onRetry} aria-label={`Retry ${row.supplierName}`} className="mt-2">
              <RotateCcw aria-hidden />
              Retry
            </Button>
          ) : null}
        </div>
      </div>
      {/* On a phone the figures sit in a small column of their own, each with its word. */}
      <dl className="flex flex-col items-end gap-0.5 text-[13px] sm:hidden">
        {counts
          .filter((c) => c.value)
          .map((c) => (
            <div key={c.key} className="flex items-baseline gap-1">
              <dd className="font-medium tabular-nums">{n(c.value)}</dd>
              <dt className="text-muted-foreground">{c.word}</dt>
            </div>
          ))}
      </dl>
      {countColumns.map((c) => {
        const value = counts.find((x) => x.key === c.key)?.value ?? 0;
        return (
          <p key={c.key} className="hidden pt-0.5 text-right text-sm tabular-nums sm:block">
            {value ? (
              <>
                {n(value)}
                <span className="sr-only"> {c.word}</span>
              </>
            ) : null}
          </p>
        );
      })}
    </div>
  );
}
