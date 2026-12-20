import { PackageSearch } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/pricing/money";
import { findProductHref, pricedCount, pricedText } from "@/lib/schemes/compare";
import type { SchemePieceView, SchemeView } from "@/lib/schemes/queries";
import { cn } from "@/lib/utils";
import { imageCardHost } from "@/components/ui/image-card-actions";
import { RemovePiece, SchemePieceActions } from "./scheme-forms";
import { POA_LABEL } from "@/lib/pricing/poa";

// A scheme's real products, led with on every scheme screen: each supplier photo with the product's name, supplier,
// client price and quantity. A piece no supplier sells yet shows as a dashed tile with what to do about it.

/** "$1,200" or "$2,400 for 2". */
export const piecePrice = (piece: SchemePieceView) => {
  const each = piece.product?.figures.sellCents;
  if (each == null) return POA_LABEL;
  return `${formatMoney(each * piece.quantity)}${piece.quantity > 1 ? ` for ${piece.quantity}` : ""}`;
};

/** The quantity laid over a product photo, when more than one. */
export function QuantityTag({ quantity, className }: { quantity: number; className?: string }) {
  if (quantity <= 1) return null;
  return (
    <span className={cn("absolute right-1.5 top-1.5 rounded-md bg-foreground px-1.5 py-0.5 text-[11px] font-semibold text-background", className)}>
      <span className="sr-only">Quantity </span>x{quantity}
    </span>
  );
}

/** A piece with no product: what it is, and Find a Product or Remove From Scheme. Used in the compare table and on a scheme's page. */
export function GapTile({ scheme, piece, settled, compact = false }: { scheme: Pick<SchemeView, "id" | "projectId">; piece: SchemePieceView; settled: boolean; compact?: boolean }) {
  return (
    <div data-guide="schemes.gap" className={cn("flex h-full min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-dashed border-foreground/25 bg-muted/30 text-center", compact ? "p-2" : "p-4")}>
      <PackageSearch aria-hidden className={cn("text-muted-foreground", compact ? "size-4" : "size-5")} strokeWidth={1.6} />
      <p className={cn("line-clamp-2 font-medium leading-snug break-words", compact ? "text-[12px]" : "text-sm")}>{piece.name}</p>
      {piece.quantity > 1 ? <p className={cn("text-muted-foreground", compact ? "text-[11px]" : "text-[12.5px]")}>Qty {piece.quantity}</p> : null}
      <p className={cn("text-muted-foreground", compact ? "text-[11.5px]" : "text-[13px]")}>{NO_MATCH}</p>
      {settled ? (
        <div className="mt-1 grid w-full gap-1">
          <Link href={findProductHref({ projectId: scheme.projectId, schemeId: scheme.id, pieceId: piece.id, productType: piece.productType })} className={cn(tileButton, "bg-foreground/[0.06] hover:bg-foreground/10")}>
            Find a Product
          </Link>
          <RemovePiece projectId={scheme.projectId} schemeId={scheme.id} pieceId={piece.id} name={piece.name} label="Remove" className={cn(tileButton, "text-muted-foreground hover:text-foreground")} />
        </div>
      ) : null}
    </div>
  );
}

const NO_MATCH = "No match in your catalogue yet";
// A compact full width button inside a tile. It never grows past the tile.
const tileButton = "inline-flex h-8 w-full min-w-0 items-center justify-center truncate rounded-md px-2 text-[12.5px] font-medium transition-colors pointer-coarse:h-10";

/** A piece with no product as a tile the same size as a product tile: a soft picture area, its name and two buttons. */
function GapProductTile({ scheme, piece, settled }: { scheme: Pick<SchemeView, "id" | "projectId">; piece: SchemePieceView; settled: boolean }) {
  return (
    <div data-guide="schemes.gap" className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg bg-card ring-1 ring-foreground/[0.08]">
      <div className="m-1.5 flex aspect-square items-center justify-center rounded-md border border-dashed border-foreground/20 bg-muted/40">
        <PackageSearch aria-hidden className="size-6 text-muted-foreground/70" strokeWidth={1.4} />
      </div>
      <div className="flex flex-1 flex-col gap-0.5 border-t border-border/60 p-2 text-[12px] leading-snug">
        <p className="line-clamp-2 min-h-[2lh] font-medium break-words" title={piece.name}>
          {piece.name}
        </p>
        {piece.quantity > 1 ? <p className="text-[11px] text-muted-foreground">Qty {piece.quantity}</p> : null}
        <p className="text-muted-foreground">{NO_MATCH}</p>
        {settled ? (
          <div className="mt-auto grid gap-1 pt-1.5">
            <Link href={findProductHref({ projectId: scheme.projectId, schemeId: scheme.id, pieceId: piece.id, productType: piece.productType })} className={cn(tileButton, "bg-foreground/[0.06] hover:bg-foreground/10")}>
              Find a Product<span className="sr-only"> for {piece.name}</span>
            </Link>
            <RemovePiece projectId={scheme.projectId} schemeId={scheme.id} pieceId={piece.id} name={piece.name} label="Remove" className={cn(tileButton, "text-muted-foreground hover:text-foreground")} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Every piece of a scheme as a tile of the same size, products first. Used on the scheme cards. */
export function ProductTiles({ scheme, settled, className }: { scheme: SchemeView; settled: boolean; className?: string }) {
  if (!scheme.pieces.length) return null;
  return (
    <ul aria-label={`${scheme.name} products`} data-guide="schemes.products" className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", className)}>
      {scheme.pieces.map((piece) => (
        <li key={piece.id} className="min-w-0">
          {piece.product ? (
            <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg bg-card ring-1 ring-foreground/[0.08]">
              <div className={cn(imageCardHost, "aspect-square bg-white")}>
                {piece.product.imageSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product photo
                  <img src={piece.product.imageSrc} alt={`${piece.name}: ${piece.product.name}`} className="h-full w-full object-contain p-1.5" loading="lazy" />
                ) : (
                  <span className="flex h-full items-center justify-center p-2 text-center text-[11px] text-neutral-600">No Photo</span>
                )}
                <QuantityTag quantity={piece.quantity} className="left-1.5 right-auto" />
                <SchemePieceActions projectId={scheme.projectId} schemeId={scheme.id} pieceId={piece.id} name={piece.product.name} productId={piece.product.productId} canRemove={settled} />
              </div>
              <div className="flex flex-1 flex-col gap-0.5 border-t border-border/60 p-2 text-[12px] leading-snug">
                <p className="line-clamp-2 min-h-[2lh] font-medium break-words" title={piece.product.name}>
                  {piece.product.name}
                </p>
                {!piece.product.available || piece.product.discontinued ? <p className="text-clay">No longer available</p> : null}
                <div className="mt-auto grid gap-0.5 pt-0.5">
                  <p className="truncate text-muted-foreground">{piece.product.supplierName}</p>
                  <p className="font-medium tabular-nums">{piecePrice(piece)}</p>
                </div>
              </div>
            </div>
          ) : (
            <GapProductTile scheme={scheme} piece={piece} settled={settled} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** "$12,400 of $15,000 budget" and "10 of 11 pieces priced". */
export function PricedTotal({ scheme, budgetCents, gstInclusive, className }: { scheme: SchemeView; budgetCents: number | null; gstInclusive: boolean; className?: string }) {
  const count = pricedCount(scheme.pieces);
  const over = budgetCents != null && scheme.totals.againstBudgetCents > budgetCents;
  return (
    <div className={cn("grid gap-0.5", className)}>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-heading text-2xl leading-none tabular-nums">{formatMoney(scheme.totals.sellCents)}</span>
        {budgetCents != null ? (
          <span className={cn("text-sm", over ? "font-medium text-clay" : "text-muted-foreground")}>
            of {formatMoney(budgetCents)} budget {gstInclusive ? "inc" : "ex"} GST{over ? ", over" : ""}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">{gstInclusive ? "inc" : "ex"} GST</span>
        )}
      </p>
      <p className={cn("text-[13px]", count.priced < count.total ? "font-medium text-clay" : "text-muted-foreground")}>{pricedText(count.priced, count.total)}</p>
    </div>
  );
}
