"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { pictureToInspiration, shopThisPhoto } from "@/app/(app)/projects/picture-actions";
import { AddToRoomPicker } from "@/components/catalogue/add-to-room";
import { Sheet } from "@/components/finishes/sheet";
import { quiet, textAction } from "@/components/projects/workspace/ui";
import type { PictureSource } from "@/lib/pictures/refs";
import type { ShopPiece, ShopProduct } from "@/lib/pictures/shop";
import { TrendChip } from "@/components/trends/trend-chip";
import { cn } from "@/lib/utils";

const sizeOf = (p: ShopPiece["piece"]) => [p.widthMm && `W ${p.widthMm}`, p.depthMm && `D ${p.depthMm}`, p.heightMm && `H ${p.heightMm}`].filter(Boolean).join(" ");

/**
 * Shop This Photo: a button that opens a panel listing each piece seen in the picture, with the catalogue products
 * that look most like it and Add to Room on each. Studio side only. By default it is a text link; pass `look` to
 * give the button its own classes and `children` for its words (such as See All). `guide` marks the Learn anchor,
 * so only one trigger on a page should keep it.
 */
export function ShopThisPhoto({ projectId, source, id, className, look, children, guide = true }: { projectId: string; source: PictureSource; id: string; className?: string; look?: string; children?: ReactNode; guide?: boolean }) {
  const shop = useShopThisPhoto(projectId, source);
  return (
    <>
      <button type="button" data-guide={guide ? "photos.shop" : undefined} className={look ? cn(look, className) : cn(textAction, "text-[13px]", className)} onClick={() => shop.openFor(id)}>
        {children ?? "Shop This Photo"}
      </button>
      {shop.sheet}
    </>
  );
}

/**
 * The Shop This Photo panel without its button, for screens that open it from their own menu: call openFor with the
 * picture's id from a click, and render `sheet` once.
 */
export function useShopThisPhoto(projectId: string, source: PictureSource) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "error"; pieces: ShopPiece[]; error: string | null }>({ status: "idle", pieces: [], error: null });
  const [picking, setPicking] = useState<ShopProduct | null>(null);

  async function load(id: string) {
    setState({ status: "loading", pieces: [], error: null });
    const result = await shopThisPhoto(projectId, source, id).catch(() => null);
    if (!result) return setState({ status: "error", pieces: [], error: "Matching products could not be found just now. Try again in a moment." });
    if (!result.ok) return setState({ status: "error", pieces: [], error: result.formError });
    setState({ status: "done", pieces: result.pieces, error: null });
  }

  function openFor(id: string) {
    setOpen(true);
    if (id !== current) {
      setCurrent(id);
      setPicking(null);
      void load(id);
    } else if (state.status !== "done" && state.status !== "loading") void load(id);
  }

  const sheet = (
    <>
      <Sheet open={open} onClose={() => setOpen(false)} eyebrow="Catalogue" title="Shop This Photo">
        {state.status === "loading" ? (
          <div role="status" className="grid gap-2">
            <p className="text-sm">Finding products that match each piece in this picture. This can take a few seconds the first time.</p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
            </div>
          </div>
        ) : null}
        {state.status === "error" ? (
          <div role="alert" className="grid gap-2 text-sm">
            <p>{state.error}</p>
            <button type="button" className={cn(textAction, "justify-self-start")} onClick={() => current && void load(current)}>
              Try Again
            </button>
          </div>
        ) : null}
        {state.status === "done" && !state.pieces.length ? <p className="text-sm">No furniture or decor pieces could be picked out in this picture.</p> : null}
        {state.status === "done" && state.pieces.length ? (
          <div className="grid gap-6">
            <p className={quiet}>Each piece in the picture, with the closest products from your suppliers by look, type and size.</p>
            {state.pieces.map((p, i) => (
              <section key={i} aria-label={p.typeName} className="grid gap-2">
                <div>
                  <h3 className="text-[1.05rem] font-semibold leading-tight">{p.typeName}</h3>
                  <p className={quiet}>
                    {[p.piece.colour, p.piece.material, p.piece.name].filter(Boolean).join(" ")}
                    {sizeOf(p.piece) ? `, about ${sizeOf(p.piece)} mm` : ""}
                  </p>
                </div>
                {p.products.length ? (
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {p.products.map((t) => (
                      <li key={t.productId} className="group relative min-w-0">
                        <Link href={`/catalogue/${t.productId}`} className="block">
                          {t.imageSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element -- supplier or stored product pictures of any size
                            <img src={t.imageSrc} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain p-2 ring-1 ring-foreground/[0.06]" />
                          ) : (
                            <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">No image</span>
                          )}
                          <span className="mt-1.5 line-clamp-2 text-[13px] font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{t.name}</span>
                          <span className="block truncate text-[12px] text-muted-foreground">{t.supplierName}</span>
                          {t.price ? <span className="block text-[13px]">{t.price}</span> : null}
                          {t.size ? <span className="block text-[12px] text-muted-foreground">{t.size} mm</span> : null}
                        </Link>
                        {t.trend ? (
                          <span className="mt-1 block">
                            <TrendChip trend={t.trend} />
                          </span>
                        ) : null}
                        <button
                          type="button"
                          aria-label={`Add to Room: ${t.name}`}
                          title="Add to Room"
                          aria-expanded={picking?.productId === t.productId}
                          onClick={() => setPicking(picking?.productId === t.productId ? null : t)}
                          className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow-sm ring-1 ring-black/10 transition-colors hover:bg-white pointer-coarse:size-9"
                        >
                          <Plus aria-hidden className="size-4" strokeWidth={1.8} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nothing in the catalogue matches this piece yet.</p>
                )}
                {picking && p.products.some((t) => t.productId === picking.productId) ? (
                  <div className="rounded-xl bg-card p-3 ring-1 ring-foreground/[0.08]">
                    <p className="mb-2 text-[13px] text-muted-foreground">Add {picking.name} to a room</p>
                    <AddToRoomPicker key={picking.productId} compact autoFocus product={{ id: picking.productId, name: picking.name, productType: picking.productType }} onAdded={() => setPicking(null)} />
                  </div>
                ) : null}
              </section>
            ))}
          </div>
        ) : null}
      </Sheet>
    </>
  );
  return { openFor, sheet };
}

/** Use as Inspiration for any project picture: copies it to the project's Inspiration. */
export function UseAsInspiration({ projectId, source, id, className }: { projectId: string; source: PictureSource; id: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <span className={cn(quiet, className)}>In Inspiration</span>;
  return (
    <button
      type="button"
      data-guide="pictures.inspiration"
      className={cn(textAction, "text-[13px]", className)}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await pictureToInspiration(projectId, source, id).catch(() => null);
        setBusy(false);
        if (!result?.ok) return void toast.error(result?.formError ?? "That picture could not be added to Inspiration. Try again.");
        setDone(true);
        toast.success("Added to Inspiration");
        router.refresh();
      }}
    >
      {busy ? "Adding" : "Use as Inspiration"}
    </button>
  );
}
