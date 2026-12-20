"use client";

import { Check, ChevronDown, Info, RefreshCw, RotateCcw, Square, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { retrySupplierUpdate, stopSupplierUpdate, supplierUpdateStatus, updateAllSuppliers } from "@/app/(app)/suppliers/update-actions";
import { Drawer } from "@/components/selection/drawer";
import { RunStatusText } from "@/components/suppliers/status-text";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { runFigures, whenText, type SupplierRoundRow } from "@/lib/scraping/rounds";
import type { UpdateStatus } from "@/lib/scraping/updates";
import { cn } from "@/lib/utils";

// The latest supplier update round: a slim banner at the top of the Catalogue, or a compact control in the Suppliers
// header. Studio admins can start Update All Suppliers, stop it, and retry suppliers that failed. While a round is
// going it checks every few seconds. See Details lists each supplier's last run in the round. Update All reads only
// new and changed products; the arrow beside it offers Full Refresh, which reads every product again.

const POLL_MS = 5000;
const n = (v: number) => v.toLocaleString("en-AU");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

const look = {
  clean: { icon: Check, box: "bg-sage/10 ring-sage/25 dark:bg-sage/12", tone: "text-sage" },
  failed: { icon: TriangleAlert, box: "bg-clay/10 ring-clay/25 dark:bg-clay/12", tone: "text-clay" },
  running: { icon: RefreshCw, box: "bg-muted/70 ring-foreground/10", tone: "text-muted-foreground" },
  none: { icon: Info, box: "bg-muted/70 ring-foreground/10", tone: "text-muted-foreground" },
} as const;

export function SupplierUpdates({ initial, canManage, variant }: { initial: UpdateStatus; canManage: boolean; variant: "banner" | "compact" }) {
  const [status, setStatus] = useState(initial);
  const [open, setOpen] = useState(false);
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
      onClose={() => setOpen(false)}
      eyebrow={`${round.kind === "update_all" ? "Update All Suppliers" : "Sunday Night Update"}, ${round.full ? "Full Refresh" : "New and Changed"}`}
      title="Supplier Updates"
      description={status.text}
      wide
    >
      <ul aria-label="Each supplier's last run" className="divide-y divide-border">
        {round.rows.map((row) => (
          <SupplierRow key={row.id} row={row} canRetry={canManage && (row.status === "failed" || row.status === "partial")} pending={pending} onRetry={() => retry(row.supplierId)} />
        ))}
      </ul>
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

function SupplierRow({ row, canRetry, pending, onRetry }: { row: SupplierRoundRow; canRetry: boolean; pending: boolean; onRetry: () => void }) {
  const finished = row.status !== "waiting" && row.status !== "queued" && row.status !== "running";
  const when = finished ? whenText(new Date(row.finishedAt ?? row.startedAt), new Date()) : row.status === "waiting" ? "waiting for a place" : `started ${whenText(new Date(row.startedAt), new Date())}`;
  const figures = `${runFigures(row)}, ${plural(row.pagesFetched, "page", "pages")} read${row.fullRefresh ? ", full refresh" : ""}`;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <Link href={`/suppliers/${row.supplierId}`} className="font-medium underline-offset-4 hover:underline">
            {row.supplierName}
          </Link>
          <RunStatusText status={row.status === "waiting" ? "queued" : row.status} when={when} />
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{figures}</p>
        {row.problem ? <p className={cn("mt-1 text-[13px] leading-snug", row.status === "failed" ? "text-clay" : "text-muted-foreground")}>{row.problem}</p> : null}
      </div>
      {canRetry ? (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onRetry} aria-label={`Retry ${row.supplierName}`}>
          <RotateCcw aria-hidden />
          Retry
        </Button>
      ) : null}
    </li>
  );
}
