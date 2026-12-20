"use client";

import { ChevronsLeftRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { StudioRender } from "@/lib/renders/studio-data";
import { clampSplit, type CompareChoice } from "@/lib/renders/studio";
import { cn } from "@/lib/utils";

/** Where the "before" side of a comparison comes from: the starting picture, or another version's picture. */
export function compareSrc(choice: CompareChoice, renders: StudioRender[]): string | null {
  if (choice.kind === "start") return `/api/renders/${choice.renderId}/image?which=base`;
  return renders.find((r) => r.id === choice.renderId)?.src ?? null;
}

/**
 * Before and after with a slider: drag, click, or use the arrow keys on the slider. The left side shows the chosen
 * "before", the right side the render.
 */
export function CompareDialog({ render, choices, renders, title, onClose }: { render: StudioRender | null; choices: CompareChoice[]; renders: StudioRender[]; title: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const selectId = useId();
  const [pick, setPick] = useState<string | null>(null);
  const [split, setSplit] = useState(50);
  const choice = choices.find((c) => c.key === pick) ?? choices[0] ?? null;
  const before = choice ? compareSrc(choice, renders) : null;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (render && !el.open) el.showModal();
    if (!render && el.open) el.close();
  }, [render]);

  const fromPointer = (clientX: number) => {
    const box = frame.current?.getBoundingClientRect();
    if (box && box.width) setSplit(clampSplit(((clientX - box.left) / box.width) * 100));
  };
  const ratio = render?.width && render.height ? `${render.width} / ${render.height}` : "3 / 2";

  return (
    <dialog ref={dialog} aria-label={`Compare ${title}`} className="m-0 h-dvh max-h-none w-screen max-w-none bg-neutral-950 p-0 text-white backdrop:bg-black/70" onClose={onClose}>
      {render ? (
        <div className="flex h-full flex-col">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <h2 className="mr-auto text-lg">Compare {title}</h2>
            {choices.length ? (
              <label htmlFor={selectId} className="flex items-center gap-2 text-sm">
                Compare With
                <select id={selectId} value={choice?.key ?? ""} onChange={(e) => setPick(e.target.value)} className="h-10 rounded-md border border-white/20 bg-neutral-900 px-3 text-sm text-white">
                  {choices.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="button" className="inline-flex h-10 items-center gap-2 rounded-md bg-white/10 px-3.5 text-sm font-medium hover:bg-white/20" onClick={onClose}>
              <X aria-hidden className="size-4" />
              Close
            </button>
          </div>
          {before ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <div
                ref={frame}
                className="relative max-h-full w-full max-w-[min(100%,calc((100dvh-9rem)*1.6))] touch-none overflow-hidden rounded-lg bg-neutral-900 select-none"
                style={{ aspectRatio: ratio }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  fromPointer(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e.clientX);
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes */}
                <img src={render.src} alt={`After: ${title}`} draggable={false} className="absolute inset-0 size-full object-cover" />
                {/* eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes */}
                <img src={before} alt={`Before: ${choice?.label ?? ""}`} draggable={false} className="absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
                <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]" style={{ left: `${split}%` }}>
                  <span className="absolute top-1/2 left-1/2 inline-flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-neutral-900 shadow">
                    <ChevronsLeftRight aria-hidden className="size-5" />
                  </span>
                </div>
                <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/60 px-2 py-1 text-[12px] font-medium">{choice?.label}</span>
                <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-black/60 px-2 py-1 text-[12px] font-medium">Version {render.version}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  aria-label="Slide between before and after"
                  onChange={(e) => setSplit(clampSplit(Number(e.target.value)))}
                  className={cn("absolute inset-x-0 bottom-3 mx-auto w-1/2 accent-white opacity-80 focus-visible:opacity-100")}
                />
              </div>
            </div>
          ) : (
            <p className="p-6 text-sm text-white/80">There is nothing to compare this render with yet: it has no starting picture and the room has no other finished versions.</p>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
