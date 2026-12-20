"use client";

import { Home, ImageDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { findDomainListing, stageDomainMatch } from "@/app/(app)/projects/listing-actions";
import { Lightbox } from "@/components/presentations/lightbox";
import { quiet, secondAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import type { DomainMatch } from "@/lib/listings/domain-search";
import { listingFacts } from "@/lib/listings/tags";
import { cn } from "@/lib/utils";

const failure = "That did not work. Check your connection and try again.";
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

/**
 * Find on Domain: looks for the site address through Domain's official search, shows the best match to confirm,
 * then sends it to the listing picker on Site Photos. Only shown when the studio has a Domain API key.
 */
export function FindOnDomain({ projectId, compact = false, small = false, className }: { projectId: string; compact?: boolean; small?: boolean; className?: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "none" } | { kind: "error"; message: string } | { kind: "match"; match: DomainMatch } | { kind: "importing"; match: DomainMatch }>({ kind: "idle" });

  async function find() {
    setState({ kind: "busy" });
    const result = await findDomainListing(projectId).catch(() => null);
    if (!result) return setState({ kind: "error", message: failure });
    if (!result.ok) return setState({ kind: "error", message: result.formError });
    setState(result.match ? { kind: "match", match: result.match } : { kind: "none" });
  }

  async function confirm(match: DomainMatch) {
    setState({ kind: "importing", match });
    const result = await stageDomainMatch(projectId, { id: match.id }).catch(() => null);
    if (!result?.ok) return setState({ kind: "error", message: result && !result.ok ? result.formError : failure });
    router.push(`/projects/${projectId}/photos?listing=${result.listing.id}`);
  }

  if (state.kind === "match" || state.kind === "importing") {
    const m = state.match;
    const facts = listingFacts(m);
    return (
      <div role="status" className={cn("grid gap-3 rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.08]", !compact && "sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center", small && "basis-full")}>
        {m.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Domain's own picture, shown in the designer's browser
          <img src={m.photoUrl} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full rounded-lg bg-muted object-cover" />
        ) : null}
        <div className="grid min-w-0 gap-2">
          <div>
            <p className="text-[13px] text-muted-foreground">Is this the home?</p>
            <p className="font-medium leading-snug">{m.address}</p>
            {facts ? <p className={quiet}>{facts}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => confirm(m)} disabled={state.kind === "importing"}>
              {state.kind === "importing" ? "Bringing In" : "Import This Listing"}
            </Button>
            <button type="button" className={cn(secondAction, "h-8 px-3 text-[13px]")} onClick={() => setState({ kind: "none" })} disabled={state.kind === "importing"}>
              Not This One
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("grid gap-1", className)}>
      {small ? (
        // In a row of small buttons, as on The Home on the Brief page, where it is the main way to import.
        <button type="button" onClick={find} disabled={state.kind === "busy"} className={smallPrimary}>
          <ImageDown aria-hidden />
          {state.kind === "busy" ? "Searching Domain" : "Import Listing Photos"}
        </button>
      ) : (
        <button type="button" onClick={find} disabled={state.kind === "busy"} className="inline-flex h-9 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md bg-foreground px-3.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-60 pointer-coarse:h-10">
          <Search aria-hidden className="size-3.5" strokeWidth={1.9} />
          {state.kind === "busy" ? "Searching Domain" : "Find on Domain"}
        </button>
      )}
      {state.kind === "none" ? <p className={quiet}>No Domain listing matched this address. Try realestate.com.au, or upload the photos.</p> : null}
      {state.kind === "error" ? (
        <p role="alert" className="text-[13px] font-medium text-destructive">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
