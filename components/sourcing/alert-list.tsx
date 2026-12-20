"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { acceptAlertPrice, dismissAlert, loadAlertSubstitutes, swapAlertProduct } from "@/app/(app)/projects/alert-actions";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import type { AlertCard } from "@/lib/sourcing/alert-cards";
import type { SimilarView } from "@/lib/sourcing/similar-view";

const kindTone = { price: "ochre", discontinued: "warn", out_of_stock: "warn" } as const;

function Substitutes({ alert, items, onSwap, busy }: { alert: AlertCard; items: SimilarView[]; onSwap: (item: SimilarView) => void; busy: boolean }) {
  if (!items.length) {
    return (
      <p className="text-sm">
        Nothing in stock is close enough in price and size.{" "}
        <Link href={`/catalogue/similar?product=${alert.productId}&project=${alert.projectId}&slot=${alert.slotId}`} className="underline underline-offset-4">
          Search Wider With Find Similar
        </Link>
      </p>
    );
  }
  return (
    <div>
      <h4 className="font-sans text-sm font-medium tracking-normal">Suggested Substitutes</h4>
      <p className="text-[13px] text-muted-foreground">In stock, within 15% of the price and a similar size.</p>
      <ul aria-label={`Substitutes for ${alert.productName}`} className="mt-2 grid gap-3 sm:grid-cols-3 lg:max-w-3xl">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.08]">
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
              <img src={item.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain p-2" />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">No image</span>
            )}
            <Link href={`/catalogue/${item.id}`} className="mt-2 text-sm font-medium leading-snug underline-offset-4 hover:underline">
              {item.name}
            </Link>
            <span className="text-[13px] text-muted-foreground">{item.detail}</span>
            {item.size ? <span className="text-[13px] text-muted-foreground">{item.size}</span> : null}
            <span className="mt-1 text-sm">{item.price ?? "Price on Application"}</span>
            <span className="mt-1 text-[13px] leading-snug text-muted-foreground">{item.why}</span>
            <Button type="button" size="sm" className="mt-3 self-start pointer-coarse:h-11" disabled={busy || !item.variantId} aria-label={`Swap ${alert.productName} for ${item.name}`} onClick={() => onSwap(item)}>
              Swap for This
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AlertItem({ alert, showProject }: { alert: AlertCard; showProject: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [substitutes, setSubstitutes] = useState<SimilarView[] | null>(alert.substitutes.length || alert.kind !== "price" ? alert.substitutes : null);
  const open = alert.status === "open";

  const run = async (work: () => Promise<{ ok: boolean; formError?: string } | null>, done: string) => {
    setBusy(true);
    const result = await work().catch(() => null);
    setBusy(false);
    if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
    toast.success(done);
    router.refresh();
  };

  async function findSubstitutes() {
    setBusy(true);
    const result = await loadAlertSubstitutes(alert.id).catch(() => null);
    setBusy(false);
    if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
    setSubstitutes(result.substitutes);
  }

  return (
    <li aria-label={`${alert.kindLabel}: ${alert.productName}`} className="grid gap-2.5 px-5 py-4">
      <div className="flex flex-wrap items-start gap-3">
        {alert.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
          <img src={alert.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-12 shrink-0 rounded-lg bg-white object-contain ring-1 ring-foreground/10" />
        ) : (
          <span aria-hidden className="size-12 shrink-0 rounded-lg border border-dashed border-foreground/15 bg-background" />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <Pill tone={kindTone[alert.kind]}>{alert.kindLabel}</Pill>
            {open ? null : <Pill>{alert.statusLabel}</Pill>}
            <span className="text-[13px] text-muted-foreground">{alert.when}</span>
          </p>
          <h3 className="font-sans text-[15px] font-medium leading-snug tracking-normal">
            <Link href={`/catalogue/${alert.productId}`} className="underline-offset-4 hover:underline">
              {alert.productName}
            </Link>
          </h3>
          <p className="text-[13px] text-muted-foreground">
            {alert.supplierName}. Selected for {alert.slotName}
            {alert.quantity > 1 ? ` × ${alert.quantity}` : ""} in {alert.roomName}
            {showProject ? (
              <>
                ,{" "}
                <Link href={`/projects/${alert.projectId}/alerts`} className="underline underline-offset-4 hover:text-foreground">
                  {alert.projectName}
                </Link>
              </>
            ) : null}
            .
          </p>
        </div>
      </div>

      <div className="grid gap-0.5 text-sm leading-relaxed">
        <p className="font-medium">{alert.headline}</p>
        {alert.budgetLines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {alert.marginLine ? <p className="text-muted-foreground">{alert.marginLine}</p> : null}
        {alert.swappedToName ? <p className="text-muted-foreground">Swapped for {alert.swappedToName}.</p> : null}
        {open && !alert.stillSelected ? <p className="text-muted-foreground">This product is no longer the one selected for the item, so there is nothing left to decide.</p> : null}
      </div>

      {open && alert.stillSelected && substitutes ? <Substitutes alert={alert} items={substitutes} busy={busy} onSwap={(item) => run(() => swapAlertProduct(alert.id, item.variantId!), `Swapped for ${item.name}`)} /> : null}

      {open ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {alert.kind === "price" && alert.stillSelected ? (
            <Button type="button" disabled={busy} className="pointer-coarse:h-11" aria-label={`Accept the new price of ${alert.productName}`} onClick={() => run(() => acceptAlertPrice(alert.id), "New price accepted")}>
              Accept New Price
            </Button>
          ) : null}
          {alert.stillSelected && !substitutes ? (
            <Button type="button" variant="outline" disabled={busy} className="pointer-coarse:h-11" aria-label={`Swap ${alert.productName} for a substitute`} onClick={findSubstitutes}>
              {busy ? "Finding Substitutes" : "Swap for a Substitute"}
            </Button>
          ) : null}
          <ConfirmInline
            label="Dismiss"
            ariaLabel={`Dismiss the alert for ${alert.productName}`}
            confirmLabel="Confirm Dismiss"
            message={alert.kind === "price" ? "The alert is closed. The item keeps this product at its new price." : "The alert is closed. The item keeps this product, which cannot be ordered as it stands."}
            onConfirm={() => run(() => dismissAlert(alert.id), "Alert dismissed")}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Price and stock alerts as rows in one panel, each with Accept New Price, Swap for a Substitute and Dismiss. */
export function AlertList({ alerts, showProject, label }: { alerts: AlertCard[]; showProject: boolean; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-border/70 rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      {alerts.map((alert) => (
        <AlertItem key={alert.id} alert={alert} showProject={showProject} />
      ))}
    </ul>
  );
}
