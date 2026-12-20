import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TriangleAlert } from "lucide-react";
import { RedrawPiece } from "@/components/renders/check-forms";
import { liveState, RoomImpression } from "@/components/schemes/scheme-card";
import { GapTile, PricedTotal } from "@/components/schemes/scheme-products";
import { ChooseScheme, LockPiece, RenderAgain, RepickScheme, SchemeProgressProvider, SwapPiece } from "@/components/schemes/scheme-forms";
import { FitLine } from "@/components/sourcing/fit-pill";
import { SaveTemplate } from "@/components/sourcing/save-template";
import { Pill } from "@/components/ui/panel";
import { SectionHeader } from "@/components/shell/page-header";
import { productTypeName } from "@/lib/catalogue/product-types";
import { formatMoney } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { getRoom } from "@/lib/projects/queries";
import { can } from "@/lib/auth/permissions";
import { mismatchText } from "@/lib/renders/check-rules";
import type { SchemeCandidate } from "@/lib/schemes/candidates";
import { formatDelta, swapDeltas } from "@/lib/schemes/compare";
import { getScheme } from "@/lib/schemes/queries";
import { fitWarning } from "@/lib/sourcing/fit-notes";
import { loadFitChecker } from "@/lib/sourcing/queries";
import { cn } from "@/lib/utils";
import { formatSupplierPrice, POA_LABEL } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Scheme" };

const size = (p: SchemeCandidate) => [p.widthMm && `W ${p.widthMm}`, p.depthMm && `D ${p.depthMm}`, p.heightMm && `H ${p.heightMm}`].filter(Boolean).join(" x ");

function Picture({ product, alt }: { product: SchemeCandidate; alt: string }) {
  return product.imageSrc ? (
    // eslint-disable-next-line @next/next/no-img-element -- supplier product picture
    <img src={product.imageSrc} alt={alt} className="h-full w-full object-contain" loading="lazy" />
  ) : (
    <span className="flex h-full items-center justify-center p-2 text-center text-xs text-muted-foreground">No picture</span>
  );
}

export default async function SchemePage({ params }: { params: Promise<{ projectId: string; schemeId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { schemeId } = await params;
  const scheme = z.uuid().safeParse(schemeId).success ? await getScheme(ctx.studio.id, project.id, schemeId) : null;
  if (!scheme) notFound();
  const [room, fit] = await Promise.all([getRoom(ctx.studio.id, project.id, scheme.roomId), loadFitChecker(ctx.studio.id, project.id)]);
  const busy = scheme.status === "proposing";
  const settled = scheme.status === "ready" || scheme.status === "chosen" || scheme.status === "set_aside";
  // Trade cost and margin are shown only to people allowed to see them.
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");

  const stale = scheme.render?.status === "ready" && scheme.render.stale && settled;
  // A piece the product check found does not match, unless the impression is already out of date.
  const check = scheme.render?.status === "ready" && !stale ? scheme.render.check?.result : null;
  const mismatchFor = (variantId: string | null) => (variantId ? (check?.pieces.find((p) => p.variantId === variantId && p.matches === false) ?? null) : null);

  return (
    <SchemeProgressProvider projectId={project.id} schemes={[{ id: scheme.id, ...liveState(scheme) }]}>
      <SectionHeader back={{ href: `/projects/${project.id}/rooms/${scheme.roomId}/schemes`, label: `Back to ${room?.name ?? "Room"} Schemes` }} title={busy ? "Re-picking" : scheme.name} intro={scheme.description ?? undefined} route="/projects/[projectId]/schemes/[schemeId]">
        {scheme.status === "chosen" ? <Pill tone="ink">Chosen</Pill> : null}
      </SectionHeader>

      {scheme.status === "failed" ? (
        <p role="alert" className="mb-8 max-w-2xl border border-border bg-card p-5 font-medium text-destructive">
          {scheme.error}
        </p>
      ) : null}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Pieces" className="min-w-0">
          <h2 className="text-4xl">The Pieces</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">Every piece is a real product from your suppliers, in stock on their website when it was chosen. This is what the client buys. Swap any piece for one of the alternatives, or lock the ones you like and re-pick the rest.</p>
          <ol data-guide="schemes.products" className="mt-8 grid gap-6 sm:grid-cols-2 2xl:grid-cols-3">
            {scheme.pieces.map((piece) => {
              const verdict = mismatchFor(piece.variantId);
              return (
                <li key={piece.id} aria-label={piece.name} className={cn("flex flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)]", piece.product ? "border border-border" : "border border-dashed border-foreground/25")}>
                  {piece.product ? (
                    <div className="relative aspect-square bg-white">
                      <div className="h-full p-6">
                        <Picture product={piece.product} alt={`${piece.name}: ${piece.product.name}`} />
                      </div>
                      <span className="absolute left-4 top-4 rounded-md bg-background/90 px-3 py-1 text-xs font-medium backdrop-blur">
                        {piece.quantity > 1 ? `${piece.quantity} x ` : ""}
                        {piece.name}
                      </span>
                      {piece.locked ? <span className="absolute right-4 top-4 rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background">Locked</span> : null}
                    </div>
                  ) : (
                    <div className="aspect-square p-3">
                      <GapTile scheme={scheme} piece={piece} settled={settled} />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col gap-2 border-t border-border p-5">
                    <p className="eyebrow">{productTypeName(piece.productType)}</p>
                    {piece.product ? (
                      <>
                        <h3 className="font-heading text-[26px] leading-tight">
                          {piece.product.url ? (
                            <a href={piece.product.url} target="_blank" rel="noopener noreferrer" className="hover:underline hover:underline-offset-4">
                              {piece.product.name}
                            </a>
                          ) : (
                            piece.product.name
                          )}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          {[piece.product.supplierName, size(piece.product) && `${size(piece.product)} mm`, piece.product.variantName !== "Standard" ? piece.product.variantName : null].filter(Boolean).join(", ")}
                        </p>
                        <div className="flex items-baseline justify-between gap-3 border-y border-border py-2.5 text-sm">
                          <span className="font-medium">{piece.product.figures.sellCents == null ? POA_LABEL : `${formatMoney(piece.product.figures.sellCents)} each`}</span>
                          {showCosts ? <span className="text-muted-foreground">{formatMoney(piece.product.figures.marginExGstCents)} margin ex GST</span> : null}
                        </div>
                        {!piece.product.available || piece.product.discontinued ? <p className="text-sm font-medium text-destructive">No longer available to buy</p> : null}
                        {(() => {
                          // Will it get through the door? Shown to the studio only.
                          const note = fitWarning(fit, scheme.roomId, piece.product);
                          return note ? <FitLine note={note} projectId={project.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground" /> : null;
                        })()}
                      </>
                    ) : null}
                    {verdict ? (
                      <div className="grid gap-2 rounded-lg bg-clay/[0.06] px-3 py-2.5 text-[13px] ring-1 ring-inset ring-clay/15">
                        <p className="flex items-start gap-1.5 font-medium text-clay">
                          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" strokeWidth={2.2} />
                          {mismatchText(verdict)} in the room impression
                        </p>
                        {verdict.reason ? <p className="text-muted-foreground">{verdict.reason}</p> : null}
                        {settled && scheme.render && piece.variantId ? (
                          <div>
                            <RedrawPiece projectId={project.id} renderId={scheme.render.id} variantId={piece.variantId} label={piece.name} />
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {piece.reason ? <p className="text-sm leading-relaxed text-muted-foreground">{piece.reason}</p> : null}
                    <div className="mt-auto grid gap-3 pt-2">
                      {piece.product && settled ? (
                        <div className="flex justify-end">
                          <LockPiece projectId={project.id} schemeId={scheme.id} pieceId={piece.id} locked={piece.locked} name={piece.name} />
                        </div>
                      ) : null}
                      {piece.alternatives.length && settled && !piece.locked ? (
                        <details>
                          <summary className="cursor-pointer text-sm font-medium underline underline-offset-4">
                            {piece.alternatives.length} {piece.alternatives.length === 1 ? "Alternative" : "Alternatives"}
                          </summary>
                          <ul className="mt-4 grid gap-3">
                            {piece.alternatives.map((alt) => {
                              const delta = swapDeltas(piece.product?.figures ?? null, alt.figures, piece.quantity);
                              return (
                                <li key={alt.variantId} className="grid grid-cols-[72px_1fr] items-center gap-3 rounded-xl border border-border p-2.5">
                                  <div className="aspect-square overflow-hidden rounded-lg bg-white">
                                    <Picture product={alt} alt={alt.name} />
                                  </div>
                                  <div className="grid gap-1 text-sm">
                                    <p className="font-medium leading-snug">{alt.name}</p>
                                    <p className="text-muted-foreground">
                                      {alt.supplierName}, {formatSupplierPrice(alt.figures.sellCents)}
                                    </p>
                                    {delta.price != null ? (
                                      <p className="flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span className="sr-only">Compared with the current {piece.name.toLowerCase()}:</span>
                                        <span className="font-medium">
                                          {formatDelta(delta.price)}
                                          {piece.quantity > 1 ? ` for ${piece.quantity}` : ""}
                                        </span>
                                        {delta.margin != null ? <span className="text-muted-foreground">Margin {formatDelta(delta.margin).replace("Same price", "unchanged")}</span> : null}
                                      </p>
                                    ) : null}
                                    <div>
                                      <SwapPiece projectId={project.id} schemeId={scheme.id} pieceId={piece.id} variantId={alt.variantId} productName={alt.name} />
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </details>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <aside aria-label="Scheme summary" className="grid content-start gap-6 self-start lg:sticky lg:top-[calc(var(--tabs-h)+1.25rem)]">
          <div className="grid gap-3 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <PricedTotal scheme={scheme} budgetCents={room?.budgetCents ?? null} gstInclusive={project.gstInclusive} />
            {showCosts ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border/70 pt-3 text-sm">
                <dt className="text-muted-foreground">Trade Cost</dt>
                <dd className="text-right tabular-nums">{formatMoney(scheme.totals.costCents)}</dd>
                <dt className="text-muted-foreground">Studio Margin</dt>
                <dd className="text-right tabular-nums">{formatMoney(scheme.totals.marginExGstCents)} before GST</dd>
              </dl>
            ) : null}
            {settled ? (
              <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-3">
                <ChooseScheme projectId={project.id} schemeId={scheme.id} chosen={scheme.status === "chosen"} />
                {/* When the render is out of date its own Render Again button sits over the picture. */}
                {stale ? null : <RenderAgain projectId={project.id} schemeId={scheme.id} />}
                <SaveTemplate source={{ kind: "scheme", projectId: project.id, schemeId: scheme.id }} suggestedName={scheme.name} label="Save as a Template" />
              </div>
            ) : null}
          </div>

          <RoomImpression scheme={scheme} details />
          {stale ? <p className="-mt-3 text-[13px] text-muted-foreground">Pieces have changed since this impression was made, so it no longer shows the scheme exactly.</p> : null}

          {scheme.palette.length ? (
            <div>
              <h2 className="text-sm text-muted-foreground">Palette</h2>
              <ul className="mt-2 flex flex-wrap gap-3 text-sm">
                {scheme.palette.map((c) => (
                  <li key={c.hex} className="flex items-center gap-2">
                    <span aria-hidden className="h-6 w-6 border border-border" style={{ backgroundColor: c.hex }} />
                    {c.name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {scheme.materials.length ? <p className="text-sm">Materials: {scheme.materials.join(", ")}</p> : null}
        </aside>
      </div>

      {settled ? (
        <section className="mt-14 border-t border-border pt-10">
          <h2 className="mb-6 text-2xl">Re-pick</h2>
          <RepickScheme projectId={project.id} schemeId={scheme.id} />
        </section>
      ) : null}
    </SchemeProgressProvider>
  );
}
