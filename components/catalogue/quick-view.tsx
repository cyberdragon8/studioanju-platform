"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { getQuickView, quickAddToRoom, type QuickView } from "@/app/(app)/catalogue/search-actions";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { UseForPiece } from "@/components/schemes/scheme-forms";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { AddToRoomPicker, useAddedToast } from "./add-to-room";
import { CataloguePicture } from "./catalogue-picture";
import { SimilarRows } from "./similar-rows";
import type { CatalogueCard, PieceTarget, SlotTarget } from "./product-grid";


/**
 * A slide-over from the right with a product's picture, details and prices, and Add to Room.
 * It is a native dialog, so focus stays inside while open and Escape closes it.
 */
export function QuickViewPanel({ card, canAddToRoom, forPiece = null, forSlot = null, onClose }: { card: CatalogueCard | null; canAddToRoom: boolean; forPiece?: PieceTarget | null; forSlot?: SlotTarget | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<{ id: string; product: QuickView | null; error: string | null } | null>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (card && !el.open) el.showModal();
    if (!card && el.open) el.close();
  }, [card]);

  // Open Product Page leaves this page in the background with the panel still open, and an open modal dialog
  // stops every press on the page that replaces it. So the dialog is closed whenever the panel goes away.
  useEffect(() => {
    const el = dialog.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  useEffect(() => {
    if (!card) return;
    let live = true;
    getQuickView(card.id)
      .then((r) => live && setView({ id: card.id, product: r.ok ? r.product : null, error: r.ok ? null : r.formError }))
      .catch(() => live && setView({ id: card.id, product: null, error: genericFailure }));
    return () => {
      live = false;
    };
  }, [card]);

  const current = view && card && view.id === card.id ? view : null;
  const product = current?.product ?? null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dimmed backdrop closes the panel.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-foreground/35 open:flex open:flex-col sm:rounded-l-2xl"
    >
      {card ? (
        <>
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4 sm:px-8">
            <div className="min-w-0">
              <p className="eyebrow">Quick View</p>
              <h2 id={titleId} className="mt-1 text-2xl leading-tight">
                {card.name}
              </h2>
              <p className="mt-1 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                {card.supplier ? <SupplierLogo name={card.supplier.name} mark={card.supplier.mark} size={20} /> : null}
                <span className="truncate">{product?.detail ?? card.detail}</span>
              </p>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:px-8">
            {canAddToRoom && product && !product.discontinued && !forPiece ? (
              <section aria-label="Add to Room" data-guide="catalogue.quick-add" className="mb-6 grid gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/[0.08]">
                <h3 className="font-sans text-sm font-semibold">Add to Room</h3>
                {forSlot ? (
                  <AddToSlotButton target={forSlot} productId={product.id} productName={product.name} />
                ) : (
                  <AddToRoomPicker compact product={{ id: product.id, name: product.name, productType: card.productType, variants: product.variants }} />
                )}
              </section>
            ) : null}
            {card.image ? (
              // The card's own thumbnail, already in the browser's cache from the grid.
              <CataloguePicture picture={card.image} alt={card.name} priority className="aspect-square w-full rounded-2xl bg-white object-contain p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]" />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">No image</div>
            )}

            {current?.error ? (
              <p role="alert" className="mt-6 text-destructive">
                {current.error}
              </p>
            ) : !product ? (
              <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
                Loading details
              </p>
            ) : (
              <>
                {product.discontinued ? <p className="mt-6 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">The supplier has stopped listing this product.</p> : null}
                {product.look || product.description ? <p className="mt-6 leading-relaxed">{product.look ?? product.description}</p> : null}
                {product.facts.length ? (
                  <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    {product.facts.map((f) => (
                      <div key={f.label}>
                        <dt className="text-muted-foreground">{f.label}</dt>
                        <dd className="mt-0.5">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                <h3 className="mt-8 text-xl">Prices</h3>
                <ul className="mt-3 grid gap-3">
                  {product.variants.map((v) => (
                    <li key={v.id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06]">
                      <p className="font-medium">
                        {v.name}
                        {v.sku ? <span className="font-normal text-muted-foreground">, code {v.sku}</span> : null}
                        {v.available ? null : <span className="font-normal text-destructive">, out of stock</span>}
                      </p>
                      <dl className="mt-2 grid grid-cols-3 gap-3 text-sm">
                        <div>
                          <dt className="text-muted-foreground">Retail</dt>
                          <dd className="mt-0.5 font-heading text-xl leading-none">{v.retail}</dd>
                        </div>
                        {v.cost ? (
                          <div>
                            <dt className="text-muted-foreground">Costs You</dt>
                            <dd className="mt-0.5 font-heading text-xl leading-none">{v.cost}</dd>
                          </div>
                        ) : null}
                        {v.margin ? (
                          <div>
                            <dt className="text-muted-foreground">Margin</dt>
                            <dd className="mt-0.5 font-heading text-xl leading-none text-brand">{v.margin}</dd>
                          </div>
                        ) : null}
                      </dl>
                    </li>
                  ))}
                </ul>

                {product.alternatives.cheaper.length || product.alternatives.faster.length ? (
                  <div className="mt-8">
                    <SimilarRows alternatives={product.alternatives} canAddToRoom={canAddToRoom} forSlot={forSlot} forPiece={forPiece} narrow />
                  </div>
                ) : null}

                {forPiece && !product.discontinued ? <UseForPiece target={forPiece} variants={product.variants.map((v) => ({ id: v.id, name: v.name, available: v.available }))} /> : null}

                <Link href={`/catalogue/${product.id}`} className="mt-8 inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4">
                  Open Product Page
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </>
            )}
          </div>
        </>
      ) : null}
    </dialog>
  );
}

/** One click to add the product to the Selections item the catalogue was opened from. */
function AddToSlotButton({ target, productId, productName }: { target: SlotTarget; productId: string; productName: string }) {
  const showAdded = useAddedToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-1.5">
      <p className="text-[13px] text-muted-foreground">
        To {target.slotName} in the {target.roomName}
      </p>
      <Button
        type="button"
        disabled={busy}
        className="justify-self-start pointer-coarse:h-11"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await quickAddToRoom({ projectId: target.projectId, roomId: target.roomId, productId, variantId: "", slotId: target.slotId, newItemName: "", quantity: 1 }).catch(() => null);
          setBusy(false);
          if (!result?.ok) return setError(result && "formError" in result ? result.formError : genericFailure);
          showAdded(result, target.projectId, productName, 1);
        }}
      >
        {busy ? "Adding" : `Add to ${target.roomName}`}
      </Button>
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
