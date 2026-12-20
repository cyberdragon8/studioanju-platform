"use client";

import { Home } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Lightbox } from "@/components/presentations/lightbox";
import { cn } from "@/lib/utils";
const photoSrc = (id: string) => `/api/site-photos/${id}/image`;

/**
 * The strip of site photos on The Property. A click opens the full screen viewer. The arrow keys move between the
 * photos and Escape closes it.
 */
export function PropertyPhotoStrip({ photos, compact = false }: { photos: { id: string; label: string }[]; compact?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      else if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % photos.length));
      else if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, photos.length]);

  const current = open === null ? null : photos[open];
  return (
    <>
      <ul className={cn("grid gap-1.5", compact ? "grid-cols-4" : "grid-cols-4 sm:grid-cols-8")}>
        {photos.map((p, i) => (
          <li key={p.id} className="min-w-0">
            <button type="button" onClick={() => setOpen(i)} aria-label={`View ${p.label}`} className="block w-full cursor-zoom-in overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring">
              {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
              <img src={photoSrc(p.id)} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {current ? createPortal(<Lightbox key={current.id} src={photoSrc(current.id)} alt={current.label} onClose={() => setOpen(null)} />, document.body) : null}
    </>
  );
}

/**
 * The Home on the Brief page: one large photo of the home, with the address, facts, a row of small photos and the
 * actions beside it. Any photo opens the full screen viewer; the arrow keys move between them and Escape closes it.
 * With no photos the large picture is a calm placeholder. `extra` is a last tile in the row, such as the floor plan.
 */
export function PropertyGallery({ photos, header, details, extra, actions }: { photos: { id: string; label: string }[]; header: React.ReactNode; details: React.ReactNode; extra?: React.ReactNode; actions: React.ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      else if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % photos.length));
      else if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, photos.length]);

  const [hero, ...more] = photos;
  // One row of small photos: up to six tiles, the floor plan included. The viewer still moves through every photo.
  const rest = more.slice(0, extra ? 5 : 6);
  const current = open === null ? null : photos[open];
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      {hero ? (
        <button type="button" onClick={() => setOpen(0)} aria-label={`View ${hero.label}`} className="block cursor-zoom-in overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
          <img src={photoSrc(hero.id)} alt="" decoding="async" className="aspect-[4/3] size-full object-cover" />
        </button>
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-muted/70 text-muted-foreground ring-1 ring-inset ring-foreground/[0.06]">
          <Home aria-hidden className="size-10" strokeWidth={1.2} />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-4">
        {header}
        {details}
        {rest.length || extra ? (
          <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {rest.map((p, i) => (
              <li key={p.id} className="min-w-0">
                <button type="button" onClick={() => setOpen(i + 1)} aria-label={`View ${p.label}`} className="block w-full cursor-zoom-in overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                  <img src={photoSrc(p.id)} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover" />
                </button>
              </li>
            ))}
            {extra ? <li className="min-w-0">{extra}</li> : null}
          </ul>
        ) : null}
        <div className="mt-auto flex flex-wrap items-start gap-2">{actions}</div>
      </div>
      {current ? createPortal(<Lightbox key={current.id} src={photoSrc(current.id)} alt={current.label} onClose={() => setOpen(null)} />, document.body) : null}
    </div>
  );
}
