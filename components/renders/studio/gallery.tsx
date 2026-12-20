"use client";

import { Columns2, Download, Ellipsis, ImagePlus, Maximize2, Presentation, Replace, RotateCcw, ShoppingBag, Star, Trash2, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { addRenderToPresentation, cancelRender, deleteRender, makeNewVersion, setRenderFavourite } from "@/app/(app)/projects/render-actions";
import { pictureToInspiration } from "@/app/(app)/projects/picture-actions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatTimestamp } from "@/lib/format";
import type { StudioRender } from "@/lib/renders/studio-data";
import { aspectRatioOf, downloadName, isCancelled, progressFor } from "@/lib/renders/studio";
import { cn } from "@/lib/utils";
import { Picture, startIcons } from "./ui";

export type CardHandlers = {
  onView: (id: string) => void;
  onCompare: (id: string) => void;
  onRefine: (id: string) => void;
  onSwap: (id: string) => void;
  onShop: (id: string) => void;
};

const roundButton =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-black/55 px-3 text-[13px] font-medium text-white shadow-sm ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white pointer-coarse:h-10 [&_svg]:size-4";

/** A gallery of renders: an even masonry of cards, newest first. */
export function RenderGallery({ renders, roomName, projectId, presentations, handlers }: { renders: StudioRender[]; roomName: (id: string) => string; projectId: string; presentations: { id: string; title: string }[]; handlers: CardHandlers }) {
  return (
    <ul className="columns-1 gap-4 sm:columns-2 2xl:columns-3 [&>li]:mb-4">
      {renders.map((r) => (
        <li key={r.id} className="break-inside-avoid">
          <RenderCard render={r} roomName={roomName(r.roomId)} projectId={projectId} presentations={presentations} handlers={handlers} />
        </li>
      ))}
    </ul>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function RenderCard({ render: r, roomName, projectId, presentations, handlers }: { render: StudioRender; roomName: string; projectId: string; presentations: { id: string; title: string }[]; handlers: CardHandlers }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [favourite, setFavourite] = useState(r.favourite);
  const [busy, setBusy] = useState(false);
  const generating = r.status === "generating";
  const now = useNow(generating);
  const ratio = r.width && r.height ? `${r.width} / ${r.height}` : aspectRatioOf(r.settings?.aspect).replace(":", " / ");
  const name = `${roomName}, Version ${r.version}`;
  const StartIcon = startIcons[r.start];
  const elapsed = Math.max(0, Math.round((now - new Date(r.createdAt).getTime()) / 1000));

  async function run<T extends { ok: boolean }>(work: () => Promise<T>, done: string, failed: string) {
    setBusy(true);
    const result = await work().catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      toast.error(result && "formError" in result && typeof result.formError === "string" ? result.formError : failed);
      return false;
    }
    if (done) toast.success(done);
    router.refresh();
    return true;
  }

  return (
    <article aria-label={name} className="group/card relative overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="relative overflow-hidden bg-muted" style={{ aspectRatio: ratio }}>
        {r.status === "ready" ? (
          <button type="button" className="block size-full cursor-zoom-in" onClick={() => handlers.onView(r.id)} aria-label={`View ${name}`}>
            <Picture src={r.src} srcSet={r.srcSet} sizes="(min-width: 1536px) 30vw, (min-width: 640px) 40vw, 100vw" alt={`Render of ${name}`} blur={r.blur} className="size-full transition-transform duration-700 group-hover/card:scale-[1.02]" />
          </button>
        ) : generating ? (
          <div role="status" className="flex size-full flex-col items-center justify-center gap-3 bg-[linear-gradient(135deg,var(--muted),color-mix(in_oklch,var(--muted),var(--foreground)_8%))] p-6 text-center">
            <p className="text-[15px] font-medium">Making Version {r.version}</p>
            <div className="h-1.5 w-2/3 max-w-60 overflow-hidden rounded-full bg-foreground/10">
              <div className="h-full rounded-full bg-brand transition-[width] duration-1000 ease-linear" style={{ width: `${progressFor(r.createdAt, now)}%` }} />
            </div>
            <p className="text-[13px] text-muted-foreground">{elapsed < 60 ? `${elapsed} seconds so far` : `${Math.floor(elapsed / 60)} min ${elapsed % 60} s so far`}. This updates by itself.</p>
            <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ring-1 ring-border hover:bg-background/60" onClick={() => void run(() => cancelRender(projectId, r.id), "Render cancelled", "The render could not be cancelled. Try again.")}>
              <X aria-hidden className="size-4" />
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-[15px] font-medium">{isCancelled(r.error) ? "Cancelled" : "Could Not Be Made"}</p>
            {!isCancelled(r.error) ? <p className="max-w-72 text-[13px] text-muted-foreground">{r.error ?? "Something went wrong."}</p> : null}
            {!r.isChange ? (
              <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium ring-1 ring-border hover:bg-background/60" onClick={() => void run(() => makeNewVersion(projectId, r.id, r.notes ?? ""), "Render started", "The render could not be started. Try again.")}>
                <RotateCcw aria-hidden className="size-4" />
                Try Again
              </button>
            ) : null}
          </div>
        )}

        {r.status === "ready" ? (
          <button
            type="button"
            aria-pressed={favourite}
            aria-label={favourite ? `Remove from favourites: ${name}` : `Favourite: ${name}`}
            title={favourite ? "Favourite" : "Add to Favourites"}
            onClick={async () => {
              const next = !favourite;
              setFavourite(next);
              const result = await setRenderFavourite(projectId, r.id, next).catch(() => null);
              if (!result?.ok) {
                setFavourite(!next);
                toast.error("That did not save. Try again.");
              } else router.refresh();
            }}
            className={cn(
              "absolute top-3 left-3 inline-flex size-9 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md transition-opacity hover:bg-black/65 focus-visible:opacity-100 pointer-coarse:opacity-100",
              favourite ? "opacity-100" : "pointer-fine:opacity-0 pointer-fine:group-hover/card:opacity-100",
            )}
          >
            <Star aria-hidden className="size-4" fill={favourite ? "currentColor" : "none"} strokeWidth={1.8} />
          </button>
        ) : null}

        {r.status !== "generating" ? (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-end gap-1.5 bg-gradient-to-t from-black/55 to-transparent p-3 pt-10 transition-opacity focus-within:opacity-100 pointer-coarse:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/card:opacity-100">
            {r.status === "ready" ? (
              <>
                <button type="button" className={roundButton} onClick={() => handlers.onView(r.id)}>
                  <Maximize2 aria-hidden />
                  View
                </button>
                <button type="button" className={roundButton} onClick={() => handlers.onCompare(r.id)}>
                  <Columns2 aria-hidden />
                  Compare
                </button>
                <button type="button" className={roundButton} onClick={() => handlers.onRefine(r.id)}>
                  <Wand2 aria-hidden />
                  Refine
                </button>
              </>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`More actions: ${name}`} className={cn(roundButton, "px-2.5")}>
                <Ellipsis aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-56">
                {r.status === "ready" ? (
                  <>
                    <DropdownMenuItem className="min-h-9" onClick={() => handlers.onSwap(r.id)}>
                      <Replace aria-hidden strokeWidth={1.8} />
                      Swap a Product
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-9" onClick={() => handlers.onShop(r.id)}>
                      <ShoppingBag aria-hidden strokeWidth={1.8} />
                      Shop This Photo
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-9"
                      onClick={() => void run(() => pictureToInspiration(projectId, "render", r.id), "Added to Inspiration", "That render could not be added to Inspiration. Try again.")}
                    >
                      <ImagePlus aria-hidden strokeWidth={1.8} />
                      Use as Inspiration
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="min-h-9">
                        <Presentation aria-hidden strokeWidth={1.8} />
                        Add to Presentation
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="min-w-56">
                        {presentations.length ? (
                          <>
                            <DropdownMenuLabel>Choose a Presentation</DropdownMenuLabel>
                            {presentations.map((p) => (
                              <DropdownMenuItem key={p.id} className="min-h-9" onClick={() => void run(() => addRenderToPresentation(projectId, r.id, p.id), `Added to ${p.title}`, "The render could not be added. Try again.")}>
                                {p.title}
                              </DropdownMenuItem>
                            ))}
                          </>
                        ) : (
                          <DropdownMenuItem className="min-h-9" render={<Link href={`/projects/${projectId}/presentations`} />}>
                            Make a Presentation First
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem className="min-h-9" render={<a href={r.original} rel="noreferrer noopener" download={downloadName(roomName, r.version, r.contentType)} />}>
                      <Download aria-hidden strokeWidth={1.8} />
                      Download Original
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                ) : null}
                <DropdownMenuItem className="min-h-9" variant="destructive" onClick={() => setConfirming(true)}>
                  <Trash2 aria-hidden strokeWidth={1.8} />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      {confirming ? (
        <div role="alertdialog" aria-label={`Delete ${name}`} className="flex flex-wrap items-center gap-2 border-b border-border/70 bg-destructive/[0.06] px-4 py-3 text-sm">
          <span className="mr-auto font-medium text-destructive">Delete Version {r.version}? Other versions stay.</span>
          <button
            type="button"
            disabled={busy}
            className="inline-flex h-8 items-center rounded-md bg-destructive px-3 text-[13px] font-medium text-white hover:opacity-90"
            onClick={async () => {
              if (await run(() => deleteRender(projectId, r.id), "Render deleted", "The render could not be deleted. Try again.")) setConfirming(false);
            }}
          >
            Delete
          </button>
          <button type="button" className="inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-border" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </div>
      ) : null}

      <Link href={`/projects/${projectId}/renders/${r.id}`} className="group/meta flex items-start gap-3 px-4 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium group-hover/meta:underline group-hover/meta:underline-offset-4">
            {roomName}, Version {r.version}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <StartIcon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
            <span className="truncate">
              {r.startLabel}, {formatTimestamp(new Date(r.createdAt))}
            </span>
          </span>
        </span>
        {r.settings?.variations && r.settings.variations > 1 ? <span className="mt-0.5 shrink-0 text-[12px] text-muted-foreground">Take {r.settings.variation} of {r.settings.variations}</span> : null}
      </Link>
    </article>
  );
}
