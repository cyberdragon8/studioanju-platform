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

/** A piece with no product: what it is, and Find a Product or Remove From Scheme. */
export function GapTile({ scheme, piece, settled, compact = false }: { scheme: Pick<SchemeView, "id" | "projectId">; piece: SchemePieceView; settled: boolean; compact?: boolean }) {
  return (
    <div data-guide="schemes.gap" className={cn("flex h-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-foreground/25 bg-muted/30 text-center", compact ? "p-2" : "p-4")}>
      <PackageSearch aria-hidden className={cn("text-muted-foreground", compact ? "size-4" : "size-5")} strokeWidth={1.6} />
      <p className={cn("font-medium leading-snug", compact ? "text-[12px]" : "text-sm")}>
        {piece.quantity > 1 ? `${piece.quantity} x ` : ""}
        {piece.name}
      </p>
      <p className={cn("text-muted-foreground", compact ? "text-[11.5px]" : "text-[13px]")}>No Supplier for This Yet</p>
      {settled ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
          <Link
            href={findProductHref({ projectId: scheme.projectId, schemeId: scheme.id, pieceId: piece.id, productType: piece.productType })}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-[12.5px] font-medium ring-1 ring-inset ring-foreground/20 transition-colors hover:bg-muted pointer-coarse:h-10"
          >
            Find a Product
          </Link>
          <RemovePiece projectId={scheme.projectId} schemeId={scheme.id} pieceId={piece.id} name={piece.name} />
        </div>
      ) : null}
    </div>
  );
}

/** Every piece of a scheme as a small tile, products first. Used on the scheme cards. */
export function ProductTiles({ scheme, settled, className }: { scheme: SchemeView; settled: boolean; className?: string }) {
  if (!scheme.pieces.length) return null;
  return (
    <ul aria-label={`${scheme.name} products`} data-guide="schemes.products" className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", className)}>
      {scheme.pieces.map((piece) => (
        <li key={piece.id} className="min-w-0">
          {piece.product ? (
            <div className="flex h-full flex-col overflow-hidden rounded-lg bg-card ring-1 ring-foreground/[0.08]">
              <div className={cn(imageCardHost, "aspect-square bg-white")}>
                {piece.product.imageSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the supplier's own product photo
                  <img src={piece.product.imageSrc} alt={`${piece.name}: ${piece.product.name}`} className="h-full w-full object-contain p-1.5" loading="lazy" />
                ) : (
                  <span className="flex h-full items-center justify-center p-2 text-center text-[11px] text-neutral-600">No Photo</span>
                )}
                <QuantityTag quantity={piece.quantity} className="left-1.5 right-auto" />
                <SchemePieceActions projectId={scheme.projectId} schemeId={scheme.id} pieceId={piece.id} name={piece.product.name} productId={piece.product.productId} canRemove={settled} />
              </div>
              <div className="grid gap-0.5 border-t border-border/60 p-2 text-[12px] leading-snug">
                <p className="line-clamp-2 font-medium" title={piece.product.name}>
                  {piece.product.name}
                </p>
                <p className="truncate text-muted-foreground">{piece.product.supplierName}</p>
                <p className="font-medium tabular-nums">{piecePrice(piece)}</p>
                {!piece.product.available || piece.product.discontinued ? <p className="text-clay">No longer available</p> : null}
              </div>
            </div>
          ) : (
            <GapTile scheme={scheme} piece={piece} settled={settled} compact />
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
