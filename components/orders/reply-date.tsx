"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { updateDeliveryFromReply } from "@/app/(app)/projects/order-actions";
import { genericFailure } from "@/components/form/field";
import { Input } from "@/components/ui/input";

const button = "inline-flex h-11 items-center rounded-md px-4 text-sm font-medium transition-colors disabled:opacity-60 pointer-fine:h-9";

/**
 * On a supplier's reply to an order. When the reply gives a new date or a lead time, it asks "Update the delivery
 * date?" with the date filled in, so one click applies it. Otherwise it offers Update Date to set one by hand.
 */
export function ReplyDate({ requestId, messageId, suggested, words, backorder, ask }: { requestId: string; messageId: string; suggested: string | null; words: string | null; backorder: boolean; ask: boolean }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(Boolean(suggested) && ask);
  const [date, setDate] = useState(suggested ?? "");
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    setBusy(true);
    const result = await updateDeliveryFromReply(requestId, { date, messageId }).catch(() => null);
    setBusy(false);
    if (!result) return void toast.error(genericFailure);
    if (!result.ok) return void toast.error(result.formError);
    toast.success(result.lines === 1 ? "Delivery date updated" : `Delivery date updated for ${result.lines} items`);
    if (result.risk) toast.warning(`At Risk: ${result.risk}. Check the installation date.`);
    setOpen(false);
    router.refresh();
  };

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0">
        Update Date
      </button>
    );

  return (
    <div data-guide="planning.reply-date" className="mt-3 grid gap-2 rounded-lg bg-card px-4 py-3 ring-1 ring-foreground/10">
      <p className="text-sm">
        <span className="font-semibold">{suggested ? "Update the Delivery Date?" : "Update the Delivery Date"}</span>
        {suggested && words ? <span className="text-muted-foreground"> The reply mentions {words}{backorder ? " and a back order" : ""}.</span> : null}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={id} className="grid gap-1 text-[13px] font-medium">
          Expected Delivery
          <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 w-44 bg-background pointer-fine:h-9" />
        </label>
        <button type="button" disabled={busy || !date} onClick={apply} className={`${button} bg-foreground text-background hover:opacity-90`}>
          {busy ? "Updating..." : "Update Date"}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className={`${button} ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35`}>
          {suggested ? "Not Now" : "Cancel"}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Sets every item still to come on this order. The old date is kept in the delivery history.</p>
    </div>
  );
}
