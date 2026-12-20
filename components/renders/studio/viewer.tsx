"use client";

import { ChevronLeft, ChevronRight, Columns2, Download, Replace, ShoppingBag, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { StudioProductInfo, StudioRender } from "@/lib/renders/studio-data";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { downloadName } from "@/lib/renders/studio";
import { Picture, NoPicture } from "./ui";

const darkButton = "inline-flex h-10 items-center gap-2 rounded-md bg-white/10 px-3.5 text-sm font-medium text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white [&_svg]:size-4";

/** The products a render shows, with what the catalogue knows about each. */
export function inThisRender(render: StudioRender, products: Record<string, StudioProductInfo>) {
  return render.references.map((ref) => ({ ref, info: ref.variantId ? (products[ref.variantId] ?? null) : null }));
}

/**
 * A render full screen, with the products in it beside it. Left and Right arrow keys move between renders, Escape
 * closes. It is a native dialog, so focus stays inside while it is open.
 */
export function RenderViewer({
  renders,
  index,
  onIndex,
  onClose,
  roomName,
  products,
  onCompare,
  onRefine,
  onSwap,
  onShop,
}: {
  renders: StudioRender[];
  index: number | null;
  onIndex: (i: number) => void;
  onClose: () => void;
  roomName: (roomId: string) => string;
  products: Record<string, StudioProductInfo>;
  onCompare: (id: string) => void;
  onRefine: (id: string) => void;
  onSwap: (id: string) => void;
  onShop: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const render = index == null ? null : renders[index];

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (render && !el.open) el.showModal();
    if (!render && el.open) el.close();
  }, [render]);

  const go = (step: number) => {
    if (index == null || !renders.length) return;
    onIndex((index + step + renders.length) % renders.length);
  };
  // Leaves the viewer, then runs the action, so a sheet or the composer it opens is not hidden behind it.
  const thenClose = (fn: (id: string) => void) => () => {
    if (!render) return;
    const id = render.id;
    onClose();
    fn(id);
  };

  return (
    <dialog
      ref={dialog}
      aria-label={render ? `${roomName(render.roomId)}, Version ${render.version}` : "Render"}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-neutral-950 p-0 text-white backdrop:bg-black/70"
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          go(1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          go(-1);
        }
      }}
    >
      {render ? (
        <div className="grid h-full lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="relative flex min-h-0 flex-col">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <p className="min-w-0 truncate text-sm">
                <span className="font-medium">
                  {roomName(render.roomId)}, Version {render.version}
                </span>
                <span className="text-white/60">
                  {" "}
                  {index! + 1} of {renders.length}
                </span>
              </p>
              <button type="button" className={darkButton} onClick={onClose}>
                <X aria-hidden />
                Close
              </button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-14 pb-4">
              <Picture key={render.id} src={render.src} srcSet={render.srcSet} sizes="(min-width: 1024px) 75vw, 100vw" alt={`Render of ${roomName(render.roomId)}, version ${render.version}`} blur={render.blur} loading="eager" className="max-h-full max-w-full rounded-lg object-contain" />
              {renders.length > 1 ? (
                <>
                  <button type="button" aria-label="Previous render" className="absolute top-1/2 left-2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" onClick={() => go(-1)}>
                    <ChevronLeft aria-hidden className="size-5" />
                  </button>
                  <button type="button" aria-label="Next render" className="absolute top-1/2 right-2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" onClick={() => go(1)}>
                    <ChevronRight aria-hidden className="size-5" />
                  </button>
                </>
              ) : null}
            </div>
            <p className="px-4 pb-3 text-center text-[12px] text-white/60">{RENDER_CAPTION} Use the arrow keys to move between renders.</p>
          </div>

          <aside aria-label="In This Render" className="min-h-0 overflow-y-auto border-t border-white/10 bg-neutral-900 p-5 lg:border-t-0 lg:border-l">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={darkButton} onClick={thenClose(onCompare)}>
                <Columns2 aria-hidden />
                Compare
              </button>
              <button type="button" className={darkButton} onClick={thenClose(onRefine)}>
                <Wand2 aria-hidden />
                Refine
              </button>
              <button type="button" className={darkButton} onClick={thenClose(onSwap)}>
                <Replace aria-hidden />
                Swap a Product
              </button>
              <button type="button" className={darkButton} onClick={thenClose(onShop)}>
                <ShoppingBag aria-hidden />
                Shop This Photo
              </button>
              <a href={render.original} rel="noreferrer noopener" download={downloadName(roomName(render.roomId), render.version, render.contentType)} className={darkButton}>
                <Download aria-hidden />
                Download
              </a>
            </div>

            <h2 className="mt-6 text-xl">In This Render</h2>
            {render.references.length ? (
              <ul className="mt-3 grid gap-2">
                {inThisRender(render, products).map(({ ref, info }, i) => {
                  const body = (
                    <>
                      {info?.thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
                        <img src={info.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-14 shrink-0 rounded-md bg-white object-contain p-1" />
                      ) : (
                        <NoPicture label="No picture" className="size-14 shrink-0 rounded-md bg-white/10 text-white/60" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] text-white/60">
                          {ref.quantity > 1 ? `${ref.quantity} x ` : ""}
                          {ref.label}
                        </span>
                        <span className="line-clamp-2 text-sm leading-snug font-medium">{info?.name ?? ref.productName}</span>
                        <span className="block truncate text-[12px] text-white/60">{[info?.supplierName ?? ref.supplierName, info?.price].filter(Boolean).join(", ")}</span>
                        {!ref.used ? <span className="block text-[12px] text-white/50">Described in words, no picture sent</span> : null}
                      </span>
                    </>
                  );
                  return (
                    <li key={`${ref.label}-${i}`}>
                      {info ? (
                        <Link href={`/catalogue/${info.productId}`} className="flex items-center gap-3 rounded-lg p-2 hover:bg-white/[0.06]">
                          {body}
                        </Link>
                      ) : (
                        <div className="flex items-center gap-3 p-2">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-white/70">No products were recorded for this render.</p>
            )}
            {render.notes ? (
              <>
                <h3 className="mt-6 text-[13px] font-semibold text-white/80">Notes</h3>
                <p className="mt-1 text-sm whitespace-pre-line text-white/80">{render.notes}</p>
              </>
            ) : null}
          </aside>
        </div>
      ) : null}
    </dialog>
  );
}
