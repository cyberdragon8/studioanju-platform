"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { AlternativeTile, Alternatives } from "@/lib/catalogue/alternatives-query";
import { cn } from "@/lib/utils";
import { AddToRoomPicker } from "./add-to-room";
import { useContextAdd } from "./context-add";
import type { PieceTarget, SlotTarget } from "./product-grid";

/**
 * Similar for Less and Similar, Shorter Lead Time: two compact rows of look-alikes of the same type. A row with
 * nothing in it is left out. The plus on a tile adds it to the room the catalogue was opened for, or opens the Add to
 * Room picker under the row. The picker sits in the page rather than a popover, so it also works inside Quick View.
 */
export function SimilarRows({ alternatives, canAddToRoom, forSlot = null, forPiece = null, narrow = false }: { alternatives: Alternatives; canAddToRoom: boolean; forSlot?: SlotTarget | null; forPiece?: PieceTarget | null; narrow?: boolean }) {
  if (!alternatives.cheaper.length && !alternatives.faster.length) return null;
  return (
    <div data-guide="catalogue.similar-rows" className="grid gap-6">
      {alternatives.cheaper.length ? <Row title="Similar for Less" tiles={alternatives.cheaper} canAddToRoom={canAddToRoom} forSlot={forSlot} forPiece={forPiece} narrow={narrow} /> : null}
      {alternatives.faster.length ? <Row title="Similar, Shorter Lead Time" tiles={alternatives.faster} canAddToRoom={canAddToRoom} forSlot={forSlot} forPiece={forPiece} narrow={narrow} /> : null}
    </div>
  );
}

function Row({ title, tiles, canAddToRoom, forSlot, forPiece, narrow }: { title: string; tiles: AlternativeTile[]; canAddToRoom: boolean; forSlot: SlotTarget | null; forPiece: PieceTarget | null; narrow: boolean }) {
  const contextAdd = useContextAdd(forSlot, forPiece);
  const [picking, setPicking] = useState<AlternativeTile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <section aria-label={title}>
      <h3 className="font-sans text-sm font-semibold">{title}</h3>
      <ul className={cn("mt-3 grid gap-x-3 gap-y-4", narrow ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-6")}>
        {tiles.map((t) => (
          <li key={t.id} className="relative min-w-0">
            <Link href={`/catalogue/${t.id}`} className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              {t.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                <img src={t.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain p-2 ring-1 ring-foreground/[0.06]" />
              ) : (
                <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">No image</span>
              )}
              <span className="mt-1.5 line-clamp-2 text-[13px] font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{t.name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{t.supplierName}</span>
              <span className="block text-[13px]">{t.price}</span>
              <span className="block text-[12px] font-medium text-sage">{t.note}</span>
            </Link>
            {canAddToRoom ? (
              <button
                type="button"
                disabled={busy === t.id}
                aria-label={`${contextAdd?.label ?? "Add to Room"}: ${t.name}`}
                title={contextAdd?.label ?? "Add to Room"}
                aria-expanded={contextAdd ? undefined : picking?.id === t.id}
                onClick={async () => {
                  if (!contextAdd) return setPicking(picking?.id === t.id ? null : t);
                  setBusy(t.id);
                  await contextAdd.add(t);
                  setBusy(null);
                }}
                className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow-sm ring-1 ring-black/10 transition-colors hover:bg-white disabled:opacity-60 pointer-coarse:size-9"
              >
                <Plus aria-hidden className="size-4" strokeWidth={1.8} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {picking && !contextAdd ? (
        <div className="mt-3 rounded-xl bg-card p-3 ring-1 ring-foreground/[0.08]">
          <p className="mb-2 text-[13px] text-muted-foreground">Add {picking.name} to a room</p>
          <AddToRoomPicker key={picking.id} compact autoFocus product={{ id: picking.id, name: picking.name, productType: picking.productType }} onAdded={() => setPicking(null)} />
        </div>
      ) : null}
    </section>
  );
}
