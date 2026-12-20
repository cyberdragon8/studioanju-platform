import Link from "next/link";
import type { ReactNode } from "react";
import { Pill } from "@/components/ui/panel";
import { formatMoney } from "@/lib/pricing/money";
import { stillWorking } from "@/lib/schemes/compare";
import type { SchemeView } from "@/lib/schemes/queries";
import { cn } from "@/lib/utils";
import { CheckDetails, CheckStatus } from "@/components/renders/render-check";
import { IMPRESSION_CAPTION } from "@/lib/renders/prompt";
import { ChooseScheme, RenderAgain, SchemeProgress } from "./scheme-forms";
import { ClampText } from "./clamp-text";
import { PricedTotal, ProductTiles } from "./scheme-products";
import { TrendChip } from "@/components/trends/trend-chip";

/** A status word laid over a picture, on its own light backing so it reads on any image. */
export function OverPicture({ children }: { children: ReactNode }) {
  return <span className="inline-flex rounded-md bg-card shadow-[var(--shadow-soft)]">{children}</span>;
}

export const schemeSettled = (status: SchemeView["status"]) => status === "ready" || status === "chosen" || status === "set_aside";

export const liveState = (scheme: SchemeView) => ({ status: scheme.status, progress: scheme.progress, rendering: scheme.render?.status === "generating", checking: Boolean(scheme.render?.checking) });

/** The render of a scheme, or where it is up to, with its status words over the top. */
export function SchemePicture({ scheme, size = "card" }: { scheme: SchemeView; size?: "card" | "page" | "impression" }) {
  const working = stillWorking(liveState(scheme));
  const ready = scheme.render?.status === "ready";
  const stale = ready && scheme.render!.stale && schemeSettled(scheme.status);
  const placeholder =
    scheme.status === "failed" ? "Not made" : scheme.render?.status === "failed" ? "The render could not be made" : scheme.pieces.some((p) => p.product) ? "No render yet" : "Nothing to render yet";

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden bg-muted",
        size === "card" ? "aspect-[4/3]" : size === "impression" ? "aspect-video rounded-lg ring-1 ring-foreground/[0.06]" : "aspect-[4/3] rounded-2xl shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]",
      )}
    >
      {ready ? (
        // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
        <img src={`/api/renders/${scheme.render!.id}/image`} alt={`Room impression of the ${scheme.name} scheme`} className={cn("h-full w-full object-cover", stale && "opacity-80")} />
      ) : working ? null : (
        <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">{placeholder}</div>
      )}
      {working ? (
        <div className={cn("absolute inset-0 flex", size === "impression" ? "p-2" : "p-4", ready ? "items-end justify-start" : "items-center justify-center bg-linear-to-br from-muted to-brand/10")}>
          <SchemeProgress schemeId={scheme.id} initial={liveState(scheme)} className={size === "impression" ? "p-3" : undefined} />
        </div>
      ) : null}
      <div className={cn("absolute flex flex-wrap gap-1.5", size === "impression" ? "left-2 top-2" : "left-3 top-3")}>
        {scheme.status === "chosen" && size !== "impression" ? (
          <OverPicture>
            <Pill tone="ink">Chosen</Pill>
          </OverPicture>
        ) : null}
        {scheme.status === "set_aside" && size !== "impression" ? (
          <OverPicture>
            <Pill>Set Aside</Pill>
          </OverPicture>
        ) : null}
        {scheme.status === "failed" ? (
          <OverPicture>
            <Pill tone="warn">Not Made</Pill>
          </OverPicture>
        ) : null}
        {stale ? (
          <OverPicture>
            <Pill tone="warn">Render Out of Date</Pill>
          </OverPicture>
        ) : null}
      </div>
      {stale && !working ? (
        <div className={cn("absolute", size === "impression" ? "bottom-2 right-2" : "bottom-3 right-3")}>
          <RenderAgain projectId={scheme.projectId} schemeId={scheme.id} variant="default" />
        </div>
      ) : null}
    </div>
  );
}

/** A scheme's palette as one rounded strip of colour samples. */
export function PaletteStrip({ palette, className }: { palette: SchemeView["palette"]; className?: string }) {
  if (!palette.length) return null;
  return (
    <ul aria-label="Palette" className={cn("flex h-4 overflow-hidden rounded-sm ring-1 ring-foreground/10", className)}>
      {palette.map((c) => (
        <li key={c.hex} title={c.name} className="flex-1" style={{ backgroundColor: c.hex }}>
          <span className="sr-only">{c.name}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The AI picture of a scheme, kept small and second to the products: the picture, the caption that the products
 * are what is bought, and the product check with its Redraw buttons when asked for.
 */
export function RoomImpression({ scheme, details = false, className }: { scheme: SchemeView; details?: boolean; className?: string }) {
  const render = scheme.render;
  const ready = render?.status === "ready";
  return (
    <figure data-guide="schemes.impression" className={cn("grid gap-2", className)}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[13px] font-medium">Room Impression</span>
        <span className="text-[12.5px] text-muted-foreground">{IMPRESSION_CAPTION}</span>
      </figcaption>
      <SchemePicture scheme={scheme} size="impression" />
      {ready ? <CheckStatus check={render!.check} checking={render!.checking} /> : null}
      {ready && details && !render!.stale ? <CheckDetails projectId={scheme.projectId} renderId={render!.id} check={render!.check} canRedraw={schemeSettled(scheme.status)} /> : null}
    </figure>
  );
}

/**
 * One scheme in a batch, in four parts that line up across the schemes side by side: the name, description and
 * palette; the money; the room impression; then every product. The grid around the cards gives each card five
 * shared rows (a subgrid), so each part starts at the same height in every column.
 */
export function SchemeCard({ scheme, budgetCents, gstInclusive, showCosts }: { scheme: SchemeView; budgetCents: number | null; gstInclusive: boolean; showCosts: boolean }) {
  const href = `/projects/${scheme.projectId}/schemes/${scheme.id}`;
  const settled = schemeSettled(scheme.status);
  const part = "min-w-0 px-5 sm:px-6";

  return (
    <article
      aria-label={`${scheme.name} scheme`}
      className={cn("row-span-5 grid grid-rows-subgrid gap-y-4 overflow-hidden rounded-2xl bg-card pb-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:pb-6", scheme.status === "chosen" && "ring-2 ring-brand/50")}
    >
      <header className={cn(part, "grid content-start gap-3 pt-5 sm:pt-6")}>
        {scheme.status === "chosen" || scheme.status === "set_aside" ? <div className="flex flex-wrap gap-1.5">{scheme.status === "chosen" ? <Pill tone="ink">Chosen</Pill> : <Pill>Set Aside</Pill>}</div> : null}
        <h3 className="text-[1.65rem] leading-tight">{scheme.name}</h3>
        {scheme.description ? <ClampText text={scheme.description} /> : null}
        {scheme.trendNote ? (
          <p className="flex flex-wrap items-center gap-2 text-[13px] leading-snug text-muted-foreground">
            <TrendChip trend={{ label: "On Trend", reason: scheme.trendNote }} />
            <span>{scheme.trendNote}</span>
          </p>
        ) : null}
        {scheme.status === "failed" ? <p className="text-sm font-medium text-destructive">{scheme.error}</p> : null}
        <PaletteStrip palette={scheme.palette} />
      </header>

      <div className={cn(part, "grid content-start gap-2 border-t border-border/70 pt-4")}>
        {settled ? (
          <>
            <PricedTotal scheme={scheme} budgetCents={budgetCents} gstInclusive={gstInclusive} />
            {showCosts ? <p className="text-[13px] text-muted-foreground">Studio margin {formatMoney(scheme.totals.marginExGstCents)} before GST</p> : null}
          </>
        ) : null}
      </div>

      <div className={part}>
        <RoomImpression scheme={scheme} />
      </div>

      <div className={part}>{scheme.status !== "proposing" ? <ProductTiles scheme={scheme} settled={settled} /> : null}</div>

      <div className={cn(part, "grid content-end gap-2")}>
        {settled ? (
          <>
            <ChooseScheme projectId={scheme.projectId} schemeId={scheme.id} chosen={scheme.status === "chosen"} className="w-full" />
            <Link href={href} className="inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30 pointer-coarse:h-11">
              Open and Fine Tune
            </Link>
          </>
        ) : null}
      </div>
    </article>
  );
}
