import { splitGst } from "@/lib/pricing/money";
import type { OptionFigures } from "@/lib/selection/figures";
import type { Spot } from "./item-labels";

// One row for each product in a scheme, for the Items list on the Schemes page: picture, name, supplier, how many
// and the client price, with cost and margin for the studio. Pure, so the page and its tests share it.

export type SchemeItem = {
  /** The scheme piece's id, so its number on the room picture can be matched. */
  id: string;
  productId: string;
  name: string;
  thumb: string | null;
  supplierId: string;
  supplierName: string;
  productType: string;
  quantity: number;
  /** What the client pays for all of them, including GST. Null for Price on Application. */
  sellCents: number | null;
  /** Trade cost for all of them, including GST. Null when unknown or hidden. */
  costCents: number | null;
  /** Margin before GST, in basis points. Null when unknown or hidden. */
  marginBps: number | null;
  outOfStock: boolean;
  discontinued: boolean;
  /** Where its number sits on the room picture, or null when it cannot be placed. */
  spot: Spot | null;
};

export type ItemSource = {
  id: string;
  quantity: number;
  product: { productId: string; name: string; thumbSrc: string | null; supplierId: string; supplierName: string; productType: string; available: boolean; discontinued: boolean; figures: Pick<OptionFigures, "sellCents" | "costCents" | "marginExGstCents"> } | null;
};

/** The items of a scheme in its own order. Pieces with no product yet are left out. */
export function schemeItems(pieces: ItemSource[], spots: Record<string, Spot> = {}): SchemeItem[] {
  return pieces.flatMap((p) => {
    const c = p.product;
    if (!c) return [];
    const { sellCents, costCents, marginExGstCents } = c.figures;
    const marginBps = sellCents != null && sellCents > 0 && marginExGstCents != null ? Math.round((marginExGstCents * 10000) / splitGst(sellCents, true).exGst) : null;
    return [
      {
        id: p.id,
        productId: c.productId,
        name: c.name,
        thumb: c.thumbSrc,
        supplierId: c.supplierId,
        supplierName: c.supplierName,
        productType: c.productType,
        quantity: p.quantity,
        sellCents: sellCents != null ? sellCents * p.quantity : null,
        costCents: costCents != null ? costCents * p.quantity : null,
        marginBps,
        outOfStock: !c.available && !c.discontinued,
        discontinued: c.discontinued,
        spot: spots[p.id] ?? null,
      },
    ];
  });
}

/** The same items with cost and margin taken out, for people who may not see costs. */
export const redactItems = (items: SchemeItem[]): SchemeItem[] => items.map((i) => ({ ...i, costCents: null, marginBps: null }));

/** How many rows show before Show All. */
export const ITEMS_SHOWN = 5;
