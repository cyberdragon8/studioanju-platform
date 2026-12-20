import Link from "next/link";
import type { ReactNode } from "react";
import { Panel, Pill } from "@/components/ui/panel";
import { productTypeName } from "@/lib/catalogue/product-types";
import { formatMoney } from "@/lib/pricing/money";
import { compareRows, differenceFromCheapest, formatDelta, pricedCount, pricedText } from "@/lib/schemes/compare";
import type { SchemeView } from "@/lib/schemes/queries";
import { cn } from "@/lib/utils";
import { PaletteStrip, RoomImpression, schemeSettled } from "./scheme-card";
import { GapTile, piecePrice, QuantityTag } from "./scheme-products";

// The batch's schemes as columns and their pieces as rows, so the sofa of each sits side by side: each cell is the
// real product's photo, name, supplier, client price and quantity. Studio users only. Trade cost and margin show only
// to people allowed to see them. A small room impression sits under each scheme's name, second to the products.
// On a phone or narrow iPad it scrolls sideways with the piece names fixed.

const firstCol = "sticky left-0 z-10 bg-card";
const chosenCol = "bg-brand/[0.05]";

export function SchemeCompare({ schemes, budgetCents, gstInclusive, showCosts }: { schemes: SchemeView[]; budgetCents: number | null; gstInclusive: boolean; showCosts: boolean }) {
  const columns = schemes.filter((s) => schemeSettled(s.status));
  const waiting = schemes.length - columns.length;
  if (!columns.length) {
    return (
      <Panel title="Nothing to Compare Yet" description={waiting ? "The schemes are still being proposed. They appear here as soon as they are ready." : "None of these schemes could be made. Propose again below."} />
    );
  }
  const rows = compareRows(columns);
  const diff = differenceFromCheapest(columns.map((s) => s.totals.sellCents));
  const cheapestCount = diff.filter((d) => d === 0).length;
  const chosenClass = (s: SchemeView) => (s.status === "chosen" ? chosenCol : undefined);

  return (
    <Panel flush title="Side by Side" description={`Every piece of each scheme, lined up by what it is. Each cell is the real product. Prices are what the client pays, ${gstInclusive ? "including" : "before"} GST.${waiting ? ` ${waiting === 1 ? "One scheme is" : `${waiting} schemes are`} still being proposed.` : ""}`}>
      <div className="overflow-x-auto overscroll-x-contain">
        <table aria-label="Scheme comparison" className="min-w-[44rem] table-fixed">
          <colgroup>
            <col className="w-36 sm:w-44" />
            {columns.map((s) => (
              <col key={s.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={firstCol}>
                Piece
              </th>
              {columns.map((s) => (
                <th key={s.id} scope="col" className={cn("align-top normal-case! tracking-normal!", chosenClass(s))}>
                  <span className="flex flex-col items-start gap-2">
                    <span className="font-heading text-[1.35rem] leading-tight font-normal text-foreground">{s.name}</span>
                    {s.status === "chosen" ? <Pill tone="ink">Chosen</Pill> : null}
                    <PaletteStrip palette={s.palette} className="h-2.5 w-full max-w-40" />
                    <Link href={`/projects/${s.projectId}/schemes/${s.id}`} className="inline-flex min-h-10 items-center text-sm font-medium text-foreground underline underline-offset-4 pointer-coarse:min-h-11">
                      Open {s.name}
                    </Link>
                    <RoomImpression scheme={s} className="w-full max-w-64 text-left font-normal" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className={cn(firstCol, "py-4 pr-4 pl-6 text-left align-top font-normal sm:pl-8")}>
                  <span className="block font-medium">{row.name}</span>
                  <span className="block text-xs text-muted-foreground">{productTypeName(row.productType)}</span>
                </th>
                {row.cells.map((piece, i) => (
                  <td key={columns[i].id} className={cn("align-top", chosenClass(columns[i]))}>
                    {piece?.product ? (
                      <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-3">
                        <span className="relative block aspect-square overflow-hidden rounded-lg bg-white ring-1 ring-foreground/[0.06]">
                          {piece.product.imageSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element -- supplier product picture
                            <img src={piece.product.imageSrc} alt={piece.product.name} className="h-full w-full object-contain p-1" loading="lazy" />
                          ) : null}
                          <QuantityTag quantity={piece.quantity} className="right-1 top-1" />
                        </span>
                        <span className="grid gap-0.5 text-sm">
                          <span className="leading-snug">{piece.product.name}</span>
                          <span className="text-[13px] text-muted-foreground">{piece.product.supplierName}</span>
                          <span className="tabular-nums">{piecePrice(piece)}</span>
                        </span>
                      </div>
                    ) : piece ? (
                      <GapTile scheme={columns[i]} piece={piece} settled={schemeSettled(columns[i].status)} compact />
                    ) : (
                      <span className="text-sm text-muted-foreground">Not in this scheme</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-border">
            <TotalRow label="Client Total" columns={columns} chosenClass={chosenClass} strong value={(s) => formatMoney(s.totals.sellCents)} />
            <TotalRow
              label="Pieces Priced"
              columns={columns}
              chosenClass={chosenClass}
              value={(s) => {
                const count = pricedCount(s.pieces);
                return <span className={count.priced < count.total ? "font-medium text-clay" : "text-muted-foreground"}>{pricedText(count.priced, count.total)}</span>;
              }}
            />
            <TotalRow
              label="Difference From Cheapest"
              columns={columns}
              chosenClass={chosenClass}
              value={(_, i) => (diff[i] === 0 ? <span className="font-medium">{cheapestCount === columns.length ? "Same" : "Cheapest"}</span> : <span className="text-muted-foreground">{formatDelta(diff[i])}</span>)}
            />
            {budgetCents != null ? (
              <TotalRow
                label="Room Budget"
                columns={columns}
                chosenClass={chosenClass}
                value={(s) => {
                  const gap = s.totals.againstBudgetCents - budgetCents;
                  return gap > 0 ? <span className="font-medium text-destructive">{formatMoney(gap)} over</span> : <span className="text-muted-foreground">{formatMoney(-gap)} under</span>;
                }}
              />
            ) : null}
            {showCosts ? <TotalRow label="Trade Cost" columns={columns} chosenClass={chosenClass} value={(s) => <span className="tabular-nums text-muted-foreground">{formatMoney(s.totals.costCents)}</span>} /> : null}
            {showCosts ? <TotalRow
              label="Studio Margin"
              columns={columns}
              chosenClass={chosenClass}
              value={(s) => (
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium tabular-nums">{formatMoney(s.totals.marginExGstCents)}</span>
                  <span className="text-xs text-muted-foreground">before GST</span>
                </span>
              )}
            /> : null}
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function TotalRow({
  label,
  columns,
  value,
  chosenClass,
  strong,
}: {
  label: string;
  columns: SchemeView[];
  value: (s: SchemeView, i: number) => ReactNode;
  chosenClass: (s: SchemeView) => string | undefined;
  strong?: boolean;
}) {
  return (
    <tr className="border-t border-border/70">
      <th scope="row" className={cn(firstCol, "whitespace-nowrap py-3.5 pr-4 pl-6 text-left text-[13px] font-normal text-muted-foreground sm:pl-8")}>
        {label}
      </th>
      {columns.map((s, i) => (
        <td key={s.id} className={cn("px-4 py-3.5 text-sm tabular-nums", strong && "font-heading text-2xl leading-none", chosenClass(s))}>
          {value(s, i)}
        </td>
      ))}
    </tr>
  );
}
