"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { chooseCatalogueProductForPiece, quickAddToRoom } from "@/app/(app)/catalogue/search-actions";
import { genericFailure } from "@/components/form/field";
import { newItemName } from "@/lib/catalogue/add-target";
import { useAddedToast } from "./add-to-room";
import type { PieceTarget, SlotTarget } from "./product-grid";

/**
 * One click add to the room the catalogue was opened for: the item in Selections, or the scheme piece. Null when the
 * catalogue was not opened for a room, so the caller offers the Add to Room picker instead.
 */
export function useContextAdd(
  forSlot: SlotTarget | null | undefined,
  forPiece: PieceTarget | null | undefined,
  forRoom?: RoomTarget | null,
): { label: string; add: (product: { id: string; name: string; productType?: string | null }) => Promise<void> } | null {
  const router = useRouter();
  const showAdded = useAddedToast();
  if (forSlot) {
    return {
      label: `Add to ${forSlot.roomName}`,
      add: async (product) => {
        const result = await quickAddToRoom({ projectId: forSlot.projectId, roomId: forSlot.roomId, productId: product.id, variantId: "", slotId: forSlot.slotId, newItemName: "", quantity: 1 }).catch(() => null);
        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        showAdded(result, forSlot.projectId, product.name, 1);
      },
    };
  }
  if (forPiece) {
    return {
      label: forPiece.roomName ? `Add to ${forPiece.roomName}` : `Use for ${forPiece.pieceName}`,
      add: async (product) => {
        const result = await chooseCatalogueProductForPiece(forPiece, product.id).catch(() => null);
        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        toast.success(`Added to ${forPiece.roomName ?? "the scheme"}, ${product.name}`, { action: { label: "Back to the Scheme", onClick: () => router.push(`/projects/${forPiece.projectId}/schemes/${forPiece.schemeId}`) } });
        router.refresh();
      },
    };
  }
  if (forRoom) {
    // A room with no item named: the product goes in as a new item named after its type.
    return {
      label: `Add to ${forRoom.roomName}`,
      add: async (product) => {
        const result = await quickAddToRoom({ projectId: forRoom.projectId, roomId: forRoom.roomId, productId: product.id, variantId: "", slotId: "", newItemName: newItemName(product.productType ?? null, product.name), quantity: 1 }).catch(() => null);
        if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        showAdded(result, forRoom.projectId, product.name, 1);
      },
    };
  }
  return null;
}

/** A room the catalogue is searching for, with no item or piece named. */
export type RoomTarget = { projectId: string; roomId: string; roomName: string };
