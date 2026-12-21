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
import { cn } from "@/lib/utils";

const factCols = { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" } as const;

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
    <li aria-label={`${alert.kindLabel}: ${alert.productName}`} className="grid gap-4 px-5 py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-x-5 sm:px-6">
      {alert.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
        <img src={alert.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-[4.5rem] rounded-xl bg-white object-contain p-1.5 ring-1 ring-foreground/[0.08]" />
      ) : (
        <span aria-hidden className="size-[4.5rem] rounded-xl border border-dashed border-foreground/15 bg-background" />
      )}

      <div className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Pill tone={kindTone[alert.kind]}>{alert.kindLabel}</Pill>
              {open ? null : <Pill>{alert.statusLabel}</Pill>}
              <span className="text-[13px] text-muted-foreground">{alert.when}</span>
            </p>
            <h3 className="mt-1.5 font-sans text-base leading-snug font-medium tracking-normal">
              <Link href={`/catalogue/${alert.productId}`} className="underline-offset-4 hover:underline">
                {alert.productName}
              </Link>
            </h3>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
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
          {alert.price ? (
            <div className="text-left sm:text-right">
              <p className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Retail Price</p>
              <p className="mt-0.5 flex items-baseline gap-2 sm:justify-end">
                <span className="text-sm text-muted-foreground line-through decoration-foreground/30">{alert.price.was}</span>
                <span className="font-heading text-2xl leading-none">{alert.price.now}</span>
              </p>
              {alert.price.percent ? (
                <p className={cn("mt-1 text-[13px] font-medium", alert.price.down ? "text-sage" : "text-clay")}>
                  {alert.price.down ? "Down" : "Up"} {alert.price.percent}%
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {alert.price ? null : <p className="text-sm font-medium">{alert.headline}</p>}

        {alert.facts.length ? (
          <dl className={cn("grid overflow-hidden rounded-xl bg-border/60 ring-1 ring-foreground/[0.06] [&>div]:bg-background/70", "grid-cols-1 gap-px sm:grid-cols-2 sm:[&>div:last-child:nth-child(odd)]:col-span-2 lg:[&>div:last-child:nth-child(odd)]:col-span-1", factCols[Math.min(alert.facts.length, 4) as 1 | 2 | 3 | 4])}>
            {alert.facts.map((fact) => (
              <div key={fact.label} className="min-w-0 px-4 py-3">
                <dt className="text-[0.68rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{fact.label}</dt>
                <dd className={cn("mt-1 text-[15px] leading-snug font-medium", fact.tone === "good" ? "text-sage" : fact.tone === "bad" ? "text-clay" : "text-foreground")}>{fact.value}</dd>
                {fact.note ? <dd className="text-[13px] leading-snug text-muted-foreground">{fact.note}</dd> : null}
              </div>
            ))}
          </dl>
        ) : null}

        {alert.swappedToName || (open && !alert.stillSelected) ? (
          <div className="grid gap-0.5 text-sm text-muted-foreground">
            {alert.swappedToName ? <p>Swapped for {alert.swappedToName}.</p> : null}
            {open && !alert.stillSelected ? <p>This product is no longer the one selected for the item, so there is nothing left to decide.</p> : null}
          </div>
        ) : null}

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
      </div>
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
