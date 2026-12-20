"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { marginActions, marginPercent, type MarginWarning } from "@/lib/pricing/guardrail";
import { formatMoney } from "@/lib/pricing/money";
import { marginAckSchema, type MarginAck } from "@/lib/validation/cashflow";

// The margin warning a designer sees before prices are committed to a client. A server action that finds the
// margin too low returns a marginWarning instead of doing its work. useMarginGuard shows it, and runs the action
// again with the person's reason if they choose Continue Anyway. Studio only: clients never reach these screens.

type Stopped = { ok: false; marginWarning: MarginWarning };
type Declined = { ok: false; formError: string };
const isStopped = (value: unknown): value is Stopped => typeof value === "object" && value !== null && "marginWarning" in value && Boolean((value as Stopped).marginWarning);

const declined: Declined = { ok: false, formError: "Not done. Review the prices, then try again." };

export function useMarginGuard() {
  const [warning, setWarning] = useState<MarginWarning | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ again: (ack: MarginAck) => Promise<unknown>; settle: (value: unknown) => void } | null>(null);

  /**
   * Runs an action that may be stopped by the margin check. The promise settles with the action's own result,
   * once it has gone through or the person has chosen to review prices instead.
   */
  const run = useCallback(<T,>(call: (ack?: MarginAck) => Promise<T>): Promise<Exclude<T, Stopped> | Declined> => {
    return call().then((first) => {
      if (!isStopped(first)) return first as Exclude<T, Stopped>;
      return new Promise<Exclude<T, Stopped> | Declined>((resolve) => {
        pending.current = { again: (ack) => call(ack), settle: (value) => resolve(value as Exclude<T, Stopped> | Declined) };
        setWarning(first.marginWarning);
      });
    });
  }, []);

  const close = (value: unknown) => {
    pending.current?.settle(value);
    pending.current = null;
    setWarning(null);
    setBusy(false);
  };

  const proceed = async (ack: MarginAck) => {
    const waiting = pending.current;
    if (!waiting) return;
    setBusy(true);
    const result = await waiting.again(ack).catch(() => null);
    // The margin can have fallen further, or a block been set, since the warning was shown.
    if (isStopped(result)) {
      setWarning(result.marginWarning);
      return setBusy(false);
    }
    close(result ?? { ok: false, formError: "That did not save. Check your connection and try again." });
  };

  const dialog: ReactNode = warning ? <MarginDialog warning={warning} busy={busy} onContinue={proceed} onReview={() => close(declined)} /> : null;
  return { run, dialog };
}

function MarginDialog({ warning, busy, onContinue, onReview }: { warning: MarginWarning; busy: boolean; onContinue: (ack: MarginAck) => void; onReview: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Escape belongs to this dialog alone: it closes it (see onCancel) and goes no further. Without this, a drawer
    // or a form the dialog was opened from would hear the same key and close or cancel, losing what was typed.
    const keepEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.stopPropagation();
    };
    dialog.addEventListener("keydown", keepEscape);
    return () => dialog.removeEventListener("keydown", keepEscape);
  }, []);

  const blocked = warning.level === "block";
  const floor = blocked && warning.blockBelowBps != null ? warning.blockBelowBps : warning.warnBelowBps;
  const doing = marginActions[warning.action];
  const title = blocked ? "Margin Is Below the Studio Minimum" : "Margin Is Below Target";

  const submit = () => {
    const parsed = marginAckSchema.safeParse({ reason });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Say why in a few words");
    setError(null);
    onContinue(parsed.data);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onReview();
      }}
      className="m-auto w-[min(40rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-card p-0 text-left text-foreground shadow-2xl ring-1 ring-foreground/10 backdrop:bg-black/50"
    >
      <div className="grid gap-5 p-6 sm:p-8">
        <div>
          <p className="eyebrow mb-2">Margin Check</p>
          <h2 id={`${id}-title`} className="text-[1.75rem] leading-tight">
            {title}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            {warning.showFigures
              ? `Before ${doing}: this project's margin is ${marginPercent(warning.marginBps)}, under the ${blocked ? "studio minimum" : warning.warnBelowBps === warning.targetBps ? "project target" : "studio warning level"} of ${marginPercent(floor)}.`
              : `Before ${doing}: this project's margin is under the level your studio has set. Ask someone who can see costs to review the prices.`}
          </p>
        </div>

        {warning.showFigures ? (
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/[0.06]">
            <div className="bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">Project Margin</dt>
              <dd className="mt-0.5 text-lg font-semibold text-destructive">{marginPercent(warning.marginBps)}</dd>
            </div>
            <div className="bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">Project Target</dt>
              <dd className="mt-0.5 text-lg font-semibold">{marginPercent(warning.targetBps)}</dd>
            </div>
            <div className="bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">{warning.blockBelowBps != null ? "Studio Minimum" : "Warn Below"}</dt>
              <dd className="mt-0.5 text-lg font-semibold">{marginPercent(warning.blockBelowBps ?? warning.warnBelowBps)}</dd>
            </div>
          </dl>
        ) : null}

        {warning.showFigures && warning.lines.length ? (
          <div>
            <h3 className="font-sans text-sm font-semibold">What Is Pulling It Down</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Lowest margin first, before GST.
              {warning.unknownCount ? ` ${warning.unknownCount === 1 ? "1 item has" : `${warning.unknownCount} items have`} no trade cost on file, so ${warning.unknownCount === 1 ? "it is" : "they are"} left out of the margin.` : ""}
            </p>
            <ul aria-label="Items with the lowest margin" className="mt-3 divide-y divide-border/70 rounded-xl ring-1 ring-foreground/[0.08]">
              {warning.lines.map((line) => (
                <li key={line.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    {line.quantity > 1 ? `${line.quantity} x ` : ""}
                    {line.label}
                    <span className="block text-muted-foreground">Client price {formatMoney(line.sellExGstCents)}</span>
                  </span>
                  {line.costUnknown ? (
                    <span className="whitespace-nowrap text-muted-foreground">Cost Unknown</span>
                  ) : (
                    <span className="font-semibold whitespace-nowrap">{marginPercent(line.marginBps)}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {warning.canContinue ? (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-reason`} className="text-sm font-medium">
              Reason for Continuing
            </label>
            <textarea
              id={`${id}-reason`}
              rows={2}
              maxLength={300}
              value={reason}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-reason-note`}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-md border border-input bg-card px-3.5 py-2.5 text-sm aria-invalid:border-destructive"
            />
            <p id={`${id}-reason-note`} role={error ? "alert" : undefined} className={error ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
              {error ?? "Recorded with your name and the time. Clients never see this."}
            </p>
          </div>
        ) : (
          <p role="status" className="rounded-xl border-l-4 border-destructive bg-background/70 px-4 py-3 text-sm">
            Your studio blocks this below {marginPercent(warning.blockBelowBps)}. A studio admin can continue, or the prices can be changed.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={warning.reviewHref}
            onClick={onReview}
            className="inline-flex h-10 items-center rounded-md bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11"
          >
            Review Prices
          </Link>
          {warning.canContinue ? (
            <button type="button" disabled={busy} onClick={submit} className="inline-flex h-10 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/20 transition-colors hover:ring-foreground/40 disabled:opacity-50 pointer-coarse:h-11">
              {busy ? "Working" : "Continue Anyway"}
            </button>
          ) : (
            <button type="button" onClick={onReview} className="inline-flex h-10 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/20 transition-colors hover:ring-foreground/40 pointer-coarse:h-11">
              Close
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
