"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { finishProcessing, ingestProgress } from "@/app/(app)/suppliers/actions";
import { Button } from "@/components/ui/button";
import { preparingText, stillPreparingText } from "@/lib/catalogue/ingest-driver";
import { cn } from "@/lib/utils";

const POLL_MS = 5000;

/** Follows how many of a supplier's products are still waiting, while any are. The first count seen is the 100%. */
function usePending(supplierId: string, initial: number) {
  const [state, setState] = useState({ pending: initial, total: initial, polls: 0 });
  useEffect(() => {
    if (state.pending <= 0) return;
    const timer = setTimeout(async () => {
      const result = await ingestProgress(supplierId).catch(() => null);
      setState((s) => (result?.ok ? { pending: result.pending, total: Math.max(s.total, result.pending), polls: s.polls + 1 } : { ...s, polls: s.polls + 1 }));
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [supplierId, state.pending, state.polls]);
  return { pending: state.pending, done: state.total - state.pending, total: state.total };
}

function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress value={done} max={Math.max(total, 1)} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-sage [&::-webkit-progress-bar]:bg-foreground/10 [&::-webkit-progress-value]:bg-sage" />;
}

/**
 * On a supplier's page, under Product Import: how many products are still being prepared for search and
 * look-alikes after an import, with progress, and Finish Processing to start the work again if it stopped.
 * Shows nothing when every product is ready.
 */
export function IngestStatus({ supplierId, initialPending }: { supplierId: string; initialPending: number }) {
  const { pending, done, total } = usePending(supplierId, initialPending);
  const [starting, setStarting] = useState(false);
  if (initialPending <= 0) return null;

  if (pending <= 0) {
    return (
      <p role="status" data-guide="suppliers.preparing" className="mt-4 rounded-xl bg-background/70 px-4 py-3 text-sm ring-1 ring-foreground/[0.06]">
        Every product is ready for search and look-alikes.
      </p>
    );
  }

  return (
    <section aria-label="Preparing products" data-guide="suppliers.preparing" className="mt-4 rounded-xl bg-background/70 px-4 py-3.5 ring-1 ring-foreground/[0.06]">
      <p role="status" className="text-sm font-medium">
        {preparingText(pending)}
      </p>
      <div className="mt-2.5">
        <Bar done={done} total={total} label="Products prepared" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-[13px] text-muted-foreground">{stillPreparingText(pending)}. Pictures are stored and each photo is described, so look-alikes and room schemes can find them.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            const result = await finishProcessing(supplierId).catch(() => null);
            setStarting(false);
            if (!result?.ok) toast.error(result && "formError" in result ? result.formError : "Processing could not be started. Try again in a minute.");
            else toast.success(result.alreadyRunning ? "Already being processed" : "Processing started");
          }}
        >
          {starting ? "Starting" : "Finish Processing"}
        </Button>
      </div>
    </section>
  );
}

/** On the suppliers list: one quiet line under the supplier's last import while its products are being prepared. */
export function IngestLine({ supplierId, supplierName, initialPending, className }: { supplierId: string; supplierName: string; initialPending: number; className?: string }) {
  const { pending, done, total } = usePending(supplierId, initialPending);
  if (pending <= 0) return null;
  return (
    <span className={cn("grid gap-1", className)}>
      <span className="text-[13px] text-muted-foreground">{preparingText(pending)}</span>
      <span className="block w-full max-w-48">
        <Bar done={done} total={total} label={`Products prepared for ${supplierName}`} />
      </span>
    </span>
  );
}
