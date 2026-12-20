// Choosing where a catalogue product goes: which room, which item in it, and what a new item is called. Kept free
// of React and server code so it can be tested on its own.

import { isProductType, productTypeName } from "./product-types";

export type TargetSlot = { id: string; name: string; category: string | null };
export type TargetRoom = { id: string; name: string; slots: TargetSlot[] };

/** The value of the item choice that makes a new item. */
export const NEW_ITEM = "__new__";

/** What a new item for this product is called: its type, such as Sofa, or its own name when it has no type. */
export function newItemName(productType: string | null, productName: string): string {
  if (productType && isProductType(productType)) return productTypeName(productType);
  return productName.trim().slice(0, 80) || "New Item";
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();

/** An item that looks like it is for this kind of product: the same category, or its name says the type. */
export function slotMatches(slot: TargetSlot, productType: string | null): boolean {
  if (!productType) return false;
  if (slot.category === productType) return true;
  if (!isProductType(productType)) return false;
  const type = words(productTypeName(productType));
  const name = ` ${words(slot.name)} `;
  // "Sofa" matches "3 Seater Sofa" and "Sofas", but not "Sofa Table" when the product is a table.
  return name.includes(` ${type} `) || name.includes(` ${type}s `);
}

/** A room's items with those matching the product first, in their usual order otherwise. */
export function orderSlots(slots: TargetSlot[], productType: string | null): { slot: TargetSlot; match: boolean }[] {
  const marked = slots.map((slot) => ({ slot, match: slotMatches(slot, productType) }));
  return [...marked.filter((m) => m.match), ...marked.filter((m) => !m.match)];
}

/** The item chosen at first: the first matching item, otherwise a new one. */
export function defaultSlot(room: TargetRoom | null, productType: string | null): string {
  return room?.slots.find((s) => slotMatches(s, productType))?.id ?? NEW_ITEM;
}

/** The room chosen at first: the last one used in this project, or the first room. */
export function defaultRoom(rooms: TargetRoom[], lastRoomId: string | null): string {
  return rooms.find((r) => r.id === lastRoomId)?.id ?? rooms[0]?.id ?? "";
}

/** "Added to Lounge, 2 Norwich Sofa" for the toast after adding. */
export function addedMessage(roomName: string, productName: string, quantity: number): string {
  return `Added to ${roomName}, ${quantity > 1 ? `${quantity} ` : ""}${productName}`;
}
