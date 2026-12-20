"use client";

import type { StudioItem, StudioRender, StudioRoom } from "@/lib/renders/studio-data";
import { buildRenderPrompt, RENDER_CAPTION } from "@/lib/renders/prompt";
import { ASPECTS, CAMERAS, cleanWords, directionLines, fixesCamera, LIGHTS, START_LABELS, type ComposerState, type IncludedProduct } from "@/lib/renders/studio";
import { cn } from "@/lib/utils";
import { NoPicture, startIcons } from "./ui";

const row = "grid gap-1.5 border-b border-border/60 py-3.5 first:pt-0 last:border-0 last:pb-0";
const dt = "eyebrow";

/**
 * Exactly what the next render is given: the starting picture, style words, product pictures, the room's size, the
 * light, camera and shape, and the notes. Built from the same rules the server uses, so it never says one thing and
 * sends another.
 */
export function WhatGoesIn({ room, state, start, included, estimateText }: { room: StudioRoom | undefined; state: ComposerState; start: { src: string; label: string } | null; included: IncludedProduct[]; estimateText: string }) {
  const Icon = startIcons[state.start];
  const words = cleanWords(state.styleWords);
  const sent = included.filter((p) => p.sendsPicture);
  const described = included.filter((p) => !p.sendsPicture);
  const promptKind = state.start === "site" || state.start === "photo" ? "photo" : state.start;
  const preview = room
    ? buildRenderPrompt({
        roomName: room.name,
        roomSize: room.size,
        baseKind: promptKind,
        profile: room.profile,
        items: included.map((p) => {
          // Room items and added products carry their details along.
          const d = p as IncludedProduct & Partial<Pick<StudioItem, "materials" | "colour" | "sizeText">>;
          return { slot: p.label, quantity: p.quantity, productName: p.name, materials: d.materials ?? null, colour: d.colour ?? null, sizeText: d.sizeText ?? null, hasImage: p.sendsPicture };
        }),
        notes: state.notes,
        finishes: room.finishes,
        direction: directionLines({ start: state.start, light: state.light, camera: state.camera, aspect: state.aspect, styleWords: state.styleWords }),
      }).prompt
    : "";

  return (
    <dl className="grid text-sm">
      <div className={row}>
        <dt className={dt}>Starting Point</dt>
        <dd className="flex items-center gap-3">
          {start ? (
            // eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes
            <img src={start.src} alt="" className={cn("aspect-[4/3] w-20 shrink-0 rounded-md bg-muted object-cover ring-1 ring-foreground/10", state.start === "plan" && "bg-white object-contain p-0.5")} />
          ) : (
            <span className="flex aspect-[4/3] w-20 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <Icon aria-hidden className="size-5" strokeWidth={1.6} />
            </span>
          )}
          <span className="min-w-0">
            <span className="block font-medium">{START_LABELS[state.start]}</span>
            <span className="block truncate text-[13px] text-muted-foreground">{start?.label ?? (state.start === "none" ? "Words only, no picture" : "Not chosen yet")}</span>
          </span>
        </dd>
      </div>

      <div className={row}>
        <dt className={dt}>Style Words</dt>
        <dd className="text-foreground/85">{words.length ? words.join(", ") : "None"}</dd>
        {room?.profile?.summary ? <dd className="text-[13px] leading-relaxed text-muted-foreground">{room.profile.summary}</dd> : null}
      </div>

      <div className={row}>
        <dt className={dt}>
          Product References ({sent.length} of {included.length} with Pictures)
        </dt>
        <dd>
          {included.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {included.map((p) => (
                <li key={p.variantId} title={`${p.label}: ${p.name}${p.sendsPicture ? "" : " (described in words)"}`}>
                  {p.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
                    <img src={p.thumb} alt={`${p.label}: ${p.name}`} referrerPolicy="no-referrer" className={cn("size-11 rounded-md bg-white object-contain p-0.5 ring-1 ring-foreground/10", !p.sendsPicture && "opacity-45")} />
                  ) : (
                    <NoPicture label={`${p.label}: ${p.name}`} className="size-11 rounded-md" />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-destructive">No products. Include at least one.</p>
          )}
        </dd>
        {described.length ? <dd className="text-[13px] text-muted-foreground">Described in words only: {described.map((p) => p.label).join(", ")}. Only the studio&apos;s stored pictures are sent.</dd> : null}
      </div>

      <div className={row}>
        <dt className={dt}>Room Size</dt>
        <dd className="text-foreground/85">{room?.size ?? "Not set. Add it on the Rooms page for truer proportions."}</dd>
      </div>

      <div className={row}>
        <dt className={dt}>Light, Camera and Shape</dt>
        <dd className="text-foreground/85">
          {LIGHTS.find((l) => l.key === state.light)?.label}, {fixesCamera(state.start) ? "camera from the starting picture" : CAMERAS.find((c) => c.key === state.camera)?.label}, {ASPECTS.find((a) => a.key === state.aspect)?.label} {ASPECTS.find((a) => a.key === state.aspect)?.ratio}
        </dd>
      </div>

      {room?.finishes.length ? (
        <div className={row}>
          <dt className={dt}>Finishes</dt>
          <dd className="text-[13px] leading-relaxed text-foreground/85">{room.finishes.slice(0, 4).join("; ")}{room.finishes.length > 4 ? `, and ${room.finishes.length - 4} more` : ""}</dd>
        </div>
      ) : null}

      <div className={row}>
        <dt className={dt}>Notes</dt>
        <dd className="whitespace-pre-line text-foreground/85">{state.notes.trim() || "None"}</dd>
      </div>

      <div className={row}>
        <dt className={dt}>Estimate</dt>
        <dd className="text-foreground/85">{estimateText}</dd>
        {preview ? (
          <dd>
            <details className="mt-1">
              <summary className="cursor-pointer text-[13px] underline underline-offset-4">Show the Full Instruction</summary>
              <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-line rounded-lg bg-muted/50 p-3 text-[12px] leading-relaxed ring-1 ring-foreground/[0.06]">{preview}</p>
            </details>
          </dd>
        ) : null}
      </div>

      <div className={row}>
        <dt className="sr-only">In Presentations</dt>
        <dd className="text-[13px] leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">Indicative visual, not exact.</span> In a presentation every render carries this caption: {RENDER_CAPTION}
        </dd>
      </div>
    </dl>
  );
}

/** The starting picture to show for the composer's choice. */
export function startPicture(state: ComposerState, room: StudioRoom | undefined, lists: { plans: { id: string; src: string; label: string }[]; inspiration: { id: string; src: string; label: string }[]; unsortedPhotos: { id: string; src: string; label: string }[] }, renders: StudioRender[]) {
  if (!state.startId) return null;
  const all = [...(room?.photos ?? []), ...lists.unsortedPhotos, ...(room?.views ?? []), ...lists.plans, ...lists.inspiration];
  if (state.start === "render") {
    const r = renders.find((x) => x.id === state.startId);
    return r ? { src: r.thumb, label: `Version ${r.version}` } : null;
  }
  const found = all.find((p) => p.id === state.startId);
  return found ? { src: found.src, label: found.label } : null;
}
