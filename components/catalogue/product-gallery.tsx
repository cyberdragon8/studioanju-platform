"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, Expand, Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CataloguePicture } from "@/components/catalogue/catalogue-picture";
import type { GalleryItem } from "@/lib/catalogue/product-page";
import { cn } from "@/lib/utils";

const round = "inline-flex size-10 items-center justify-center rounded-full bg-card/90 text-foreground shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.08] backdrop-blur transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40";

// A small picture in a strip. Its edge is drawn inside the box, on a layer above the picture, so the strip's
// scrolling never clips it, the chosen one's darker edge shows evenly on all four sides, and nothing moves when the
// choice changes. Keyboard focus is an outline drawn inside too. The pictures sit on white in both themes, so the
// edges are a fixed near black rather than the theme's text colour, which is pale in the dark theme.
const thumb =
  "relative block overflow-hidden bg-white transition-opacity after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.08] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#141311]";

/** A swipe this far sideways, in CSS pixels, moves to the next or previous picture. */
const SWIPE_PX = 40;

/**
 * Every picture of a product: a large main picture with arrows, a strip of small ones, the count, and a full screen
 * view with zoom. Arrow keys move between pictures, a swipe does the same on a phone, and Escape closes the full
 * screen view. The main picture uses the 1600 and 2400 pixel copies, the strip the thumbnails, and zoom the largest.
 */
export function ProductGallery({ items, name }: { items: GalleryItem[]; name: string }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const count = items.length;
  const go = useCallback((to: number) => setIndex(((to % count) + count) % count), [count]);
  const swipe = useSwipe((dir) => go(index + dir));

  if (!count) {
    return <div className="flex aspect-square items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#ebe7df,#d9d2c5)] text-sm text-muted-foreground dark:bg-[linear-gradient(135deg,#2a2824,#1f1d1a)]">No Picture Yet</div>;
  }
  const item = items[index];

  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") go(index + 1);
    else if (e.key === "ArrowLeft") go(index - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div data-guide="catalogue.product-gallery" className="grid gap-3">
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={`Pictures of ${name}`}
        tabIndex={0}
        onKeyDown={keys}
        {...swipe}
        className="group relative touch-pan-y overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <button type="button" onClick={() => setOpen(true)} className="block w-full cursor-zoom-in" aria-label={`Open picture ${index + 1} full screen`}>
          <CataloguePicture key={item.main.src} picture={item.main} alt={`${name}, picture ${index + 1} of ${count}`} priority={index === 0} sizes="(min-width: 1024px) 56vw, 100vw" className="aspect-square w-full object-contain p-6 sm:p-10" />
        </button>
        {count > 1 ? (
          <>
            <button type="button" aria-label="Previous picture" onClick={() => go(index - 1)} className={cn(round, "absolute top-1/2 left-3 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}>
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <button type="button" aria-label="Next picture" onClick={() => go(index + 1)} className={cn(round, "absolute top-1/2 right-3 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}>
              <ChevronRight aria-hidden className="size-5" />
            </button>
          </>
        ) : null}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between">
          <span aria-live="polite" className="rounded-full bg-card/90 px-3 py-1 text-[13px] font-medium text-foreground ring-1 ring-foreground/[0.08] backdrop-blur">
            {index + 1} of {count}
          </span>
          <button type="button" onClick={() => setOpen(true)} className={cn(round, "pointer-events-auto")} aria-label="Full screen">
            <Expand aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      {count > 1 ? (
        <ul aria-label="All pictures" className="flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {items.map((p, i) => (
            <li key={p.original} className="shrink-0">
              <button
                type="button"
                aria-label={`Show picture ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => setIndex(i)}
                className={cn(thumb, "size-16 rounded-xl sm:size-20", i === index ? "after:ring-2 after:ring-[#141311]" : "opacity-80 hover:opacity-100")}
              >
                <CataloguePicture picture={p.thumb} alt="" className="size-full object-contain p-1.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {open ? <Lightbox items={items} name={name} index={index} onIndex={go} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

/** Pointer handlers that call back with 1 for a swipe left (next) and -1 for a swipe right (previous). */
function useSwipe(onSwipe: (dir: 1 | -1) => void, enabled = true) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      if (enabled && e.pointerType !== "mouse") start.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - s.y)) onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}

const ZOOMS = [1, 2, 3] as const;

function Lightbox({ items, name, index, onIndex, onClose }: { items: GalleryItem[]; name: string; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // The zoom belongs to one picture, so moving to another starts it back at full view.
  const [zoomed, setZoomed] = useState<{ index: number; zoom: (typeof ZOOMS)[number] }>({ index, zoom: 1 });
  const zoom = zoomed.index === index ? zoomed.zoom : 1;
  const setZoom = (next: (z: (typeof ZOOMS)[number]) => (typeof ZOOMS)[number]) => setZoomed({ index, zoom: next(zoom) });
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const item = items[index];
  const count = items.length;
  const swipe = useSwipe((dir) => onIndex(index + dir), zoom === 1);

  // Focus moves into the view and back to where it was on close. The page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowRight") onIndex(index + 1);
    else if (e.key === "ArrowLeft") onIndex(index - 1);
    else if (e.key === "+" || e.key === "=") setZoom((z) => (z === 3 ? 3 : z === 2 ? 3 : 2));
    else if (e.key === "-") setZoom((z) => (z === 3 ? 2 : 1));
    else return;
    e.preventDefault();
  };
  const follow = (e: PointerEvent<HTMLElement>) => {
    if (zoom === 1) return;
    const box = e.currentTarget.getBoundingClientRect();
    setOrigin({ x: ((e.clientX - box.left) / box.width) * 100, y: ((e.clientY - box.top) / box.height) * 100 });
  };

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={`${name}, picture ${index + 1} of ${count}`} tabIndex={-1} onKeyDown={keys} className="fixed inset-0 z-50 flex flex-col bg-background/[0.97] outline-none backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <p className="min-w-0 truncate text-sm">
          <span className="font-medium">{name}</span>
          <span className="text-muted-foreground">
            , {index + 1} of {count}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className={round} aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom((z) => (z === 3 ? 2 : 1))}>
            <Minus aria-hidden className="size-4" />
          </button>
          <button type="button" className={round} aria-label="Zoom in" disabled={zoom === 3} onClick={() => setZoom((z) => (z === 1 ? 2 : 3))}>
            <Plus aria-hidden className="size-4" />
          </button>
          <a href={item.original} target="_blank" rel="noreferrer noopener" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm font-medium ring-1 ring-foreground/[0.08] hover:bg-muted">
            Open Original
            <ArrowUpRight aria-hidden className="size-4" />
          </a>
          <button type="button" className={round} aria-label="Close" onClick={onClose}>
            <X aria-hidden className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 touch-pan-y overflow-hidden" {...swipe}>
        <button
          type="button"
          aria-label={zoom === 1 ? "Zoom in" : "Zoom out"}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setOrigin({ x: ((e.clientX - box.left) / box.width) * 100, y: ((e.clientY - box.top) / box.height) * 100 });
            setZoom((z) => (z === 1 ? 2 : 1));
          }}
          onPointerMove={follow}
          className={cn("flex size-full items-center justify-center p-4 sm:p-10", zoom === 1 ? "cursor-zoom-in" : "cursor-zoom-out")}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- our own largest copy, signed, or the original */}
          <img
            key={item.zoom}
            src={item.zoom}
            alt={`${name}, picture ${index + 1} of ${count}`}
            referrerPolicy="no-referrer"
            decoding="async"
            draggable={false}
            style={{ transform: `scale(${zoom})`, transformOrigin: `${origin.x}% ${origin.y}%`, backgroundColor: item.main.colour ?? undefined }}
            className="max-h-full max-w-full rounded-xl bg-white object-contain transition-transform duration-200 select-none"
          />
        </button>
        {count > 1 ? (
          <>
            <button type="button" aria-label="Previous picture" onClick={() => onIndex(index - 1)} className={cn(round, "absolute top-1/2 left-3 -translate-y-1/2 sm:left-6")}>
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <button type="button" aria-label="Next picture" onClick={() => onIndex(index + 1)} className={cn(round, "absolute top-1/2 right-3 -translate-y-1/2 sm:right-6")}>
              <ChevronRight aria-hidden className="size-5" />
            </button>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <ul aria-label="All pictures" className="flex justify-center gap-2 overflow-x-auto px-4 py-3">
          {items.map((p, i) => (
            <li key={p.original} className="shrink-0">
              <button type="button" aria-label={`Show picture ${i + 1}`} aria-current={i === index ? "true" : undefined} onClick={() => onIndex(i)} className={cn(thumb, "size-14 rounded-lg", i === index ? "after:ring-2 after:ring-[#141311]" : "opacity-70 hover:opacity-100")}>
                <CataloguePicture picture={p.thumb} alt="" className="size-full object-contain p-1" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
