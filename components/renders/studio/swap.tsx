"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { swapProduct } from "@/app/(app)/projects/render-actions";
import { Sheet } from "@/components/finishes/sheet";
import { FormError } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { StudioProductInfo, StudioRender } from "@/lib/renders/studio-data";
import { cn } from "@/lib/utils";
import { ProductSearch, type FoundProduct } from "./product-search";
import { fieldLabel, hint, NoPicture } from "./ui";
import { inThisRender } from "./viewer";

/**
 * Swap a Product: choose an item in a finished render, pick the product to put in its place, and a new version is
 * made with only that piece changed. The room's selections stay as they are.
 */
export function SwapSheet({ projectId, render, title, products, onClose }: { projectId: string; render: StudioRender | null; title: string; products: Record<string, StudioProductInfo>; onClose: () => void }) {
  return (
    <Sheet open={Boolean(render)} onClose={onClose} eyebrow={title} title="Swap a Product">
      {render ? <SwapForm key={render.id} projectId={projectId} render={render} products={products} onDone={onClose} /> : null}
    </Sheet>
  );
}

function SwapForm({ projectId, render, products, onDone }: { projectId: string; render: StudioRender; products: Record<string, StudioProductInfo>; onDone: () => void }) {
  const router = useRouter();
  const notesId = useId();
  const items = inThisRender(render, products);
  const [label, setLabel] = useState<string | null>(items.length === 1 ? items[0].ref.label : null);
  const [to, setTo] = useState<FoundProduct | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = items.find((i) => i.ref.label === label);

  if (!items.length) return <p className="text-sm">This render has no recorded products to swap. Make a new render instead.</p>;

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (!label) return setError("Choose the item to swap");
        if (!to) return setError("Choose the new product");
        setBusy(true);
        const result = await swapProduct(projectId, render.id, { label, toVariantId: to.variantId, notes }).catch(() => null);
        setBusy(false);
        if (!result) return setError("That did not work. Check your connection and try again.");
        if (!result.ok) return setError("formError" in result ? result.formError : "Check the choices and try again.");
        toast.success("Swap started");
        onDone();
        router.refresh();
      }}
    >
      <fieldset className="grid gap-2">
        <legend className={cn(fieldLabel, "mb-2")}>1. The Item to Swap</legend>
        <ul className="grid gap-1.5">
          {items.map(({ ref, info }) => (
            <li key={ref.label}>
              <label className={cn("flex cursor-pointer items-center gap-3 rounded-lg p-2 ring-1 transition-colors", label === ref.label ? "bg-muted/60 ring-foreground/40" : "ring-border hover:bg-muted/40")}>
                <input type="radio" name="swap-item" className="size-4 accent-foreground" checked={label === ref.label} onChange={() => setLabel(ref.label)} />
                {info?.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
                  <img src={info.thumb} alt="" referrerPolicy="no-referrer" className="size-11 shrink-0 rounded-md bg-white object-contain p-0.5 ring-1 ring-foreground/10" />
                ) : (
                  <NoPicture label="No picture" className="size-11 shrink-0 rounded-md" />
                )}
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold">{ref.label}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{info?.name ?? ref.productName}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="grid gap-2">
        <p className={fieldLabel}>2. The New Product</p>
        {to ? (
          <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-2 ring-1 ring-foreground/10">
            <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{from ? (from.info?.name ?? from.ref.productName) : "Item"}</span>
            <ArrowRight aria-hidden className="size-4 shrink-0" />
            {to.thumb ? (
              // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
              <img src={to.thumb} alt="" referrerPolicy="no-referrer" className="size-11 shrink-0 rounded-md bg-white object-contain p-0.5" />
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{to.name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{[to.supplierName, to.price].filter(Boolean).join(", ")}</span>
            </span>
            <button type="button" className="text-[13px] font-medium underline underline-offset-4" onClick={() => setTo(null)}>
              Change
            </button>
          </div>
        ) : (
          <ProductSearch projectId={projectId} label="Search for the New Product" onPick={setTo} />
        )}
        <p className={hint}>Only this render changes. The room&apos;s selections stay as they are.</p>
      </div>

      <div className="grid gap-2">
        <label htmlFor={notesId} className={fieldLabel}>
          3. Notes (Optional)
        </label>
        <Textarea id={notesId} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16 bg-card" placeholder="For example, angle it towards the window." />
      </div>

      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Starting" : "Swap and Render Again"}
        </Button>
        <p className={hint}>Everything else in the picture stays the same. About a minute.</p>
      </div>
    </form>
  );
}
