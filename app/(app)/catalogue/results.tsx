import Link from "next/link";
import type { ReactNode } from "react";
import { Pager, PendingResults, ResultsBar } from "@/components/catalogue/browser";
import { ProductGrid, type PieceTarget, type SlotTarget } from "@/components/catalogue/product-grid";
import type { allRules, ProductCard } from "@/lib/catalogue/queries";
import { productDates } from "@/lib/catalogue/dates";
import { productTypeName } from "@/lib/catalogue/product-types";
import { describeSize, formatDimensions, hasSize, shapeLabel, type SizeLimits } from "@/lib/catalogue/search-query";
import type { SmartSearchResult } from "@/lib/catalogue/search";
import { productPicture } from "@/lib/catalogue/picture-src";
import { budgetFit, clientPrice, fitHint, fitLines, sizeFit, type RoomRanking } from "@/lib/catalogue/room-fit";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { marginAtRetail, tradeCost } from "@/lib/pricing/trade";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";

// One page of catalogue results: the count and what the words were read as, the paging control, the cards and the
// paging control again below. Rendered once for the text matches and again when look-alike matches are blended in.

export type ResultsView = {
  q: string;
  pageSize: number;
  showCosts: boolean;
  canAddToRoom: boolean;
  rules: Awaited<ReturnType<typeof allRules>>;
  targetMarginBps: number;
  /** A type chosen in the filter, so the words are not shown as having named one. */
  productTypeChosen: boolean;
  shapeChosen: boolean;
  sizeFiltered: boolean;
  /** Types the catalogue holds that can be placed, offered as quick searches when nothing matches. */
  suggestions: { key: string; name: string }[];
  /** A scheme piece the designer came from Find a Product to choose a product for. */
  forPiece: PieceTarget | null;
  /** An item in Selections the designer came from Browse the Catalogue to add products to. */
  forSlot: SlotTarget | null;
  /** Each supplier's logo by supplier id, or null before logos are set up (no tile is shown). */
  logos: Record<string, SupplierMark> | null;
  /** The room being searched for, for the fit line on each card. */
  room: RoomRanking | null;
};

/** "Fits the room" and "Within budget" for a card, when searching for a room. */
function roomLines(p: ProductCard, room: RoomRanking | null) {
  if (!room) return [];
  const sell = clientPrice(p, room.rules.filter((r) => r.supplierId === p.supplierId), room.policy);
  return fitLines({ size: sizeFit(p, room.size, fitHint(p)), budget: budgetFit(sell, room.budget) }, formatMoney);
}

type Result = { rows: ProductCard[]; total: number; page: number; pages: number; parsed?: SmartSearchResult["parsed"] | null };

/** Says what was read from the words, so a designer can see why the list looks the way it does. */
function understood(parsed: SmartSearchResult["parsed"], view: ResultsView) {
  const priceRead =
    parsed.minCents != null && parsed.maxCents != null
      ? `${formatMoney(parsed.minCents)} to ${formatMoney(parsed.maxCents)}`
      : parsed.maxCents != null
        ? `up to ${formatMoney(parsed.maxCents)}`
        : parsed.minCents != null
          ? `from ${formatMoney(parsed.minCents)}`
          : null;
  return [
    ...(view.productTypeChosen ? [] : parsed.types.slice(0, 3).map((t) => productTypeName(t))),
    !view.shapeChosen && parsed.shape ? `${shapeLabel(parsed.shape).toLowerCase()} shapes` : null,
    priceRead,
    describeSize(parsed.size as SizeLimits),
  ].filter(Boolean);
}

export function CatalogueResults({ result, view, sizeNote, refining = false }: { result: Result; view: ResultsView; sizeNote?: ReactNode; refining?: boolean }) {
  const parsed = result.parsed ?? null;
  const read = parsed ? understood(parsed, view) : [];
  const sizeSet = view.sizeFiltered || Boolean(parsed && hasSize(parsed.size));
  const now = new Date();
  const products = result.total === 1 ? "1 product" : `${result.total.toLocaleString("en-AU")} products`;
  const pager = (place: "above" | "below") => <Pager place={place} page={result.page} pages={result.pages} per={view.pageSize} total={result.total} shown={result.rows.length} />;

  return (
    <>
      <ResultsBar
        count={products}
        searchedFor={view.q || null}
        understood={read.length ? read.join(", ") : null}
        note={sizeSet ? <>Only products with sizes on file are shown.{sizeNote}</> : null}
        refining={refining}
      >
        {pager("above")}
      </ResultsBar>
      <PendingResults refining={refining}>
        {result.rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center sm:px-10">
            <h2 className="text-2xl">No Products Match</h2>
            <p className="mx-auto mt-2 max-w-lg text-muted-foreground">
              {sizeSet ? "Try a wider size range. Only products with sizes on file can match a size." : view.q ? "Try fewer words, a wider price range, or remove a filter." : "Change the filters, or bring products in from a supplier's page."}
            </p>
            {view.suggestions.length ? (
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <span className="sr-only">Try searching for</span>
                {view.suggestions.map((t) => (
                  <Link key={t.key} href={`/catalogue?q=${encodeURIComponent(t.name.toLowerCase())}`} className="inline-flex h-10 items-center rounded-md bg-muted px-4 text-sm transition-colors hover:bg-foreground hover:text-background pointer-coarse:h-11">
                    {t.name}
                  </Link>
                ))}
              </div>
            ) : null}
            <Link href="/catalogue" className="mt-6 inline-flex min-h-11 items-center font-medium underline underline-offset-4">
              Clear All Filters
            </Link>
          </div>
        ) : (
          <ProductGrid
            canAddToRoom={view.canAddToRoom}
            forPiece={view.forPiece}
            forSlot={view.forSlot}
            cards={result.rows.map((p) => {
              const cost = tradeCost({ retailCents: p.minRetailCents, tradeCents: p.minTradeCents, brand: p.brand, category: p.category, supplierDiscountBps: p.supplierDiscountBps, rules: view.rules.filter((r) => r.supplierId === p.supplierId) });
              const margin = marginAtRetail(p.minRetailCents, cost.costCents);
              const dates = productDates(p.createdAt, p.updatedAt, now);
              return {
                id: p.id,
                name: p.name,
                image: productPicture(p, "thumb"),
                detail: [p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", "),
                supplier: view.logos && p.supplierName ? { name: p.supplierName, mark: view.logos[p.supplierId] ?? { src: null, background: null } } : null,
                size: formatDimensions(p.widthMm, p.depthMm, p.heightMm),
                price: p.minRetailCents == null ? null : `${p.variantCount > 1 && p.maxRetailCents !== p.minRetailCents ? "From " : ""}${formatMoney(p.minRetailCents)}`,
                cost: view.showCosts && cost.costCents != null ? `Costs you ${formatMoney(cost.costCents)}` : null,
                margin: view.showCosts && margin ? `${formatPercent(margin.marginBps)} margin` : null,
                marginLow: Boolean(margin && margin.marginBps < view.targetMarginBps),
                added: dates.added,
                updated: dates.updated,
                datesTitle: dates.title,
                isNew: dates.isNew,
                favourite: Boolean(p.favourite),
                productType: p.productType ?? null,
                fit: roomLines(p, view.room),
              };
            })}
          />
        )}
      </PendingResults>
      {pager("below")}
    </>
  );
}

/** The search's final results, once the look-alike matches have been blended in. Until then the text matches show. */
export async function BlendedResults({ blended, first, view }: { blended: Promise<SmartSearchResult | null>; first: SmartSearchResult; view: ResultsView }) {
  const result = (await blended) ?? first;
  return <CatalogueResults result={result} view={view} />;
}
