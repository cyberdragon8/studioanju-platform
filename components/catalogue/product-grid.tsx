"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { setFavourite } from "@/app/(app)/catalogue/favourite-actions";
import { quickAddToRoom, chooseCatalogueProductForPiece } from "@/app/(app)/catalogue/search-actions";
import { genericFailure } from "@/components/form/field";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { ImageCardActions, imageCardHost, type ImageCardAction } from "@/components/ui/image-card-actions";
import type { ShownPicture } from "@/lib/catalogue/picture-src";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";
import { AddToRoomPicker, useAddedToast } from "./add-to-room";
import { CataloguePicture } from "./catalogue-picture";
import { QuickViewPanel } from "./quick-view";

export type CatalogueCard = {
  id: string;
  name: string;
  /** The thumbnail: a signed link to the small copy with its size and preview, or a plain address before one is made. */
  image: ShownPicture | string | null;
  /** Supplier and type, for the small line under the name. */
  detail: string;
  /** The supplier's logo tile, shown before that line. Null before logos are set up. */
  supplier: { name: string; mark: SupplierMark } | null;
  /** "W 200 x D 95 x H 75 cm", or null when no size is on file. */
  size: string | null;
  /** "$520" or "From $520", or null with no price yet. */
  price: string | null;
  /** Studio only: "Costs you $416" and "20% margin". */
  cost: string | null;
  margin: string | null;
  /** The margin is under the target, so it is the one thing on the cost line that stands out. */
  marginLow: boolean;
  /** "Added 3 Days Ago", and "Updated 17 Dec" when it changed more than a day after it was added. */
  added: string;
  updated: string | null;
  /** Both dates in full, shown on hover. */
  datesTitle: string;
  /** Added in the last seven days. */
  isNew: boolean;
  /** Starred by the studio. */
  favourite: boolean;
  /** The product's type key, such as "sofa", used to name a new item and find matching ones. */
  productType: string | null;
  /** Searching for a room: "Fits the room", "Over budget by $1,200". Good lines show in sage, the others in clay. */
  fit?: { text: string; good: boolean }[];
};

/** A scheme piece being found a product for, from Find a Product on a scheme. */
export type PieceTarget = { projectId: string; schemeId: string; pieceId: string; pieceName: string; roomName?: string };

/** An item in Selections being added to, from Browse the Catalogue on that item. */
export type SlotTarget = { projectId: string; roomId: string; slotId: string; roomName: string; slotName: string };

/** The catalogue's product cards. Each opens its product page. The buttons over the photo open Quick View, a slide-over with Add to Room, or star the product. */
export function ProductGrid({ cards, canAddToRoom, forPiece = null, forSlot = null }: { cards: CatalogueCard[]; canAddToRoom: boolean; forPiece?: PieceTarget | null; forSlot?: SlotTarget | null }) {
  const [open, setOpen] = useState<CatalogueCard | null>(null);
  return (
    <>
      <ul data-guide="catalogue.grid" className="grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 lg:grid-cols-4">
        {cards.map((p, index) => (
          <li key={p.id} className={cn(imageCardHost, "flex flex-col")}>
            <Link href={`/catalogue/${p.id}`} className="group flex w-full flex-1 flex-col rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              <span className="block overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] transition duration-500 group-hover:-translate-y-1 group-hover:shadow-[0_18px_40px_-20px_rgb(20_19_17/0.35)]">
                {p.image ? (
                  // The first row (four across on the widest screens) is fetched straight away; the rest as they scroll near.
                  <CataloguePicture picture={p.image} alt="" priority={index < 4} className="aspect-square w-full object-contain p-4" />
                ) : (
                  <span className="flex aspect-square w-full items-center justify-center bg-muted text-sm text-muted-foreground">No image</span>
                )}
              </span>
              <span className="mt-2.5 line-clamp-2 text-[15px] font-medium leading-[1.3] group-hover:underline group-hover:underline-offset-4">{p.name}</span>
              <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-muted-foreground">
                {p.supplier ? <SupplierLogo name={p.supplier.name} mark={p.supplier.mark} size={16} /> : null}
                <span className="truncate">{p.detail}</span>
              </span>
              {p.size ? <span className="block truncate text-[13px] leading-5 text-muted-foreground">{p.size}</span> : null}
              {p.fit?.length ? (
                <span data-guide="catalogue.fit-line" className="block text-[13px] font-medium leading-5">
                  {p.fit.map((line, i) => (
                    <Fragment key={line.text}>
                      {i ? <span className="text-muted-foreground">, </span> : null}
                      <span className={line.good ? "text-sage" : "text-clay"}>{line.text}</span>
                    </Fragment>
                  ))}
                </span>
              ) : null}
              <span className="mt-auto block pt-2">
                {p.price ? (
                  <span className="block">
                    <span className="font-heading text-[1.4rem] leading-none">{p.price}</span>{" "}
                    <span className="text-xs text-muted-foreground">retail</span>
                  </span>
                ) : (
                  <span className="block text-sm text-muted-foreground">Price on Application</span>
                )}
                {p.cost || p.margin ? (
                  <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">
                    {p.cost}
                    {p.cost && p.margin ? ", " : null}
                    {p.margin ? <span className={p.marginLow ? "font-medium text-destructive" : undefined}>{p.margin}</span> : null}
                    {p.margin && p.marginLow ? <span className="sr-only">, below target</span> : null}
                  </span>
                ) : null}
                <span title={p.datesTitle} className="block text-[13px] leading-5 text-muted-foreground">
                  {p.isNew ? <span className="mr-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-foreground">New</span> : null}
                  {p.added}
                  {p.updated ? `, ${p.updated}` : null}
                </span>
              </span>
            </Link>
            <CatalogueCardActions card={p} canAddToRoom={canAddToRoom} forPiece={forPiece} forSlot={forSlot} onOpen={() => setOpen(p)} />
            <Link href={`/catalogue/similar?product=${p.id}`} aria-label={`Find similar to ${p.name}`} className="mt-1.5 inline-flex min-h-11 items-center self-start text-[13px] underline underline-offset-4 pointer-fine:min-h-0">
              Find Similar
            </Link>
          </li>
        ))}
      </ul>
      <QuickViewPanel card={open} canAddToRoom={canAddToRoom} forPiece={forPiece} forSlot={forSlot} onClose={() => setOpen(null)} />
    </>
  );
}

/**
 * The quick buttons over a product photo: Quick View, Add to Room and the Favourites star. Add to Room opens a small
 * picker for the project, room, item and how many. Opened from an item in Selections or a scheme piece, it adds
 * straight to that room in one click instead. A starred product keeps its star in view.
 */
function CatalogueCardActions({ card, canAddToRoom, forPiece, forSlot, onOpen }: { card: CatalogueCard; canAddToRoom: boolean; forPiece: PieceTarget | null; forSlot: SlotTarget | null; onOpen: () => void }) {
  const router = useRouter();
  const showAdded = useAddedToast();
  const [on, setOn] = useState(card.favourite);
  const actions: ImageCardAction[] = [
    { kind: "view", label: "Quick View", onSelect: onOpen },
    {
      kind: "favourite",
      label: on ? "Remove From Favourites" : "Add to Favourites",
      pressed: on,
      onSelect: async () => {
        const next = !on;
        setOn(next);
        const result = await setFavourite(card.id, next).catch(() => null);
        if (!result?.ok) {
          setOn(!next);
          return void toast.error(result?.formError ?? genericFailure);
        }
        toast.success(next ? "Added to Favourites" : "Removed from Favourites");
        router.refresh();
      },
    },
  ];
  if (canAddToRoom && forSlot) {
    actions.push({
      kind: "addToRoom",
      label: `Add to ${forSlot.roomName}`,
      onSelect: async () => {
        const result = await quickAddToRoom({ projectId: forSlot.projectId, roomId: forSlot.roomId, productId: card.id, variantId: "", slotId: forSlot.slotId, newItemName: "", quantity: 1 }).catch(() => null);
        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        showAdded(result, forSlot.projectId, card.name, 1);
      },
    });
  } else if (canAddToRoom && forPiece) {
    actions.push({
      kind: "addToRoom",
      label: forPiece.roomName ? `Add to ${forPiece.roomName}` : `Use for ${forPiece.pieceName}`,
      onSelect: async () => {
        const result = await chooseCatalogueProductForPiece(forPiece, card.id).catch(() => null);
        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        toast.success(`Added to ${forPiece.roomName ?? "the scheme"}, ${card.name}`, { action: { label: "Back to the Scheme", onClick: () => router.push(`/projects/${forPiece.projectId}/schemes/${forPiece.schemeId}`) } });
        router.refresh();
      },
    });
  } else if (canAddToRoom) {
    actions.push({ kind: "addToRoom", panel: (close) => <AddToRoomPicker compact autoFocus product={{ id: card.id, name: card.name, productType: card.productType }} onAdded={close} /> });
  }
  return <ImageCardActions context="catalogue" name={card.name} actions={actions} tone="light" />;
}
