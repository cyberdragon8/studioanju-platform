"use client";

import { X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { getStep } from "@/content/learn/modules";
import type { LessonStep } from "@/content/learn/types";
import { Button } from "@/components/ui/button";
import { routeRegex } from "@/lib/learn/routes";
import { cn } from "@/lib/utils";
import { findVisibleAnchor, START_TOUR_EVENT } from "./events";

// Show Me: a spotlight tour on the real page. The page is dimmed, the element a lesson points at is cut out with a
// soft ring, and a small card says what to do. Steps are found by their data-guide anchor. The dimming is only a
// picture, so the page still works underneath and people can try the thing straight away.

type Box = { x: number; y: number; w: number; h: number };
const PAD = 8;
const FIND_FOR_MS = 5000;

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the card goes: under the element when there is room, otherwise above it, kept on screen. */
function cardPlace(box: Box | null, card: { w: number; h: number }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!box) return { left: Math.max(16, (vw - card.w) / 2), top: Math.max(16, (vh - card.h) / 2) };
  const left = Math.min(Math.max(16, box.x + box.w / 2 - card.w / 2), vw - card.w - 16);
  const below = box.y + box.h + PAD + 14;
  if (below + card.h < vh - 16) return { left, top: below };
  const above = box.y - PAD - 14 - card.h;
  if (above > 16) return { left, top: above };
  return { left: Math.min(Math.max(16, box.x + box.w + PAD + 14), vw - card.w - 16), top: Math.max(16, Math.min(box.y, vh - card.h - 16)) };
}

export function GuideTour() {
  const pathname = usePathname();
  const router = useRouter();
  const [steps, setSteps] = useState<LessonStep[]>([]);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  const [cardSize, setCardSize] = useState({ w: 340, h: 180 });
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const step = steps[index];

  const close = useCallback(() => {
    setSteps([]);
    setIndex(0);
    setBox(null);
    setMissing(false);
    target.current = null;
  }, []);

  const begin = useCallback((ids: string[]) => {
    const list = ids.map(getStep).filter((s): s is LessonStep => Boolean(s));
    if (!list.length) return;
    setSteps(list);
    setIndex(0);
    setBox(null);
    setMissing(false);
  }, []);

  // Start from the Show Me event, or from ?tour=a,b in the address after Learn opened this page.
  useEffect(() => {
    const onStart = (e: Event) => begin(((e as CustomEvent).detail?.steps as string[]) ?? []);
    window.addEventListener(START_TOUR_EVENT, onStart);
    return () => window.removeEventListener(START_TOUR_EVENT, onStart);
  }, [begin]);

  useEffect(() => {
    // Learn's own pages pass the tour on to the real page, so it starts only once that page has opened.
    if (pathname.startsWith("/learn")) return;
    const url = new URL(window.location.href);
    const tour = url.searchParams.get("tour");
    if (!tour) return;
    url.searchParams.delete("tour");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    begin(tour.split(",").filter(Boolean));
  }, [pathname, begin]);

  // Find the element for the current step, waiting a moment for the page to finish loading.
  useEffect(() => {
    if (!step || pathname.startsWith("/learn")) return;
    if (!routeRegex(step.route).test(pathname)) {
      // This step is on another page: open it there and carry on the tour.
      router.push(`/learn/go/${encodeURIComponent(step.id)}?tour=${encodeURIComponent(steps.slice(index).map((s) => s.id).join(","))}`);
      return;
    }
    let stop = false;
    const started = Date.now();
    const look = () => {
      if (stop) return;
      const el = findVisibleAnchor(step.target);
      if (el) {
        target.current = el;
        setMissing(false);
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
        return;
      }
      if (Date.now() - started > FIND_FOR_MS) {
        target.current = null;
        setBox(null);
        setMissing(true);
        return;
      }
      setTimeout(look, 150);
    };
    look();
    return () => {
      stop = true;
    };
  }, [step, pathname, router, steps, index]);

  // Follow the element while the page scrolls or changes size.
  useEffect(() => {
    if (!step) return;
    let frame = 0;
    const measure = () => {
      const el = target.current;
      if (el && el.isConnected) {
        const r = el.getBoundingClientRect();
        setBox((b) => (b && Math.abs(b.x - r.left) < 0.5 && Math.abs(b.y - r.top) < 0.5 && Math.abs(b.w - r.width) < 0.5 && Math.abs(b.h - r.height) < 0.5 ? b : { x: r.left, y: r.top, w: r.width, h: r.height }));
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.width - cardSize.w) > 1 || Math.abs(r.height - cardSize.h) > 1) setCardSize({ w: r.width, h: r.height });
  }, [step, missing, box, cardSize.w, cardSize.h]);

  const next = useCallback(() => {
    if (index + 1 < steps.length) {
      setBox(null);
      target.current = null;
      setIndex(index + 1);
    } else close();
  }, [index, steps.length, close]);
  const back = useCallback(() => {
    if (index > 0) {
      setBox(null);
      target.current = null;
      setIndex(index - 1);
    }
  }, [index]);

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" && !e.metaKey && !e.ctrlKey) next();
      else if (e.key === "ArrowLeft" && !e.metaKey && !e.ctrlKey) back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, close, next, back]);

  useEffect(() => {
    if (step) card.current?.focus({ preventScroll: true });
  }, [step]);

  if (!step) return null;
  const hole = box ? { x: box.x - PAD, y: box.y - PAD, w: box.w + PAD * 2, h: box.h + PAD * 2 } : null;
  const place = typeof window === "undefined" ? { left: 16, top: 16 } : cardPlace(missing ? null : hole, cardSize);
  const last = index + 1 === steps.length;
  const motion = "motion-safe:transition-all motion-safe:duration-300 motion-safe:ease-out";

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] print:hidden" data-learn-tour="">
      <svg aria-hidden className="learn-fade absolute inset-0 size-full">
        <defs>
          <mask id={`${titleId}-mask`}>
            <rect width="100%" height="100%" fill="white" />
            {hole ? <rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="12" fill="black" className={motion} /> : null}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgb(20 19 17 / 0.5)" mask={`url(#${titleId}-mask)`} />
      </svg>
      {hole ? (
        <div
          aria-hidden
          className={cn("absolute rounded-xl ring-2 ring-clay shadow-[0_0_0_6px_color-mix(in_oklch,var(--clay),transparent_75%)]", motion)}
          style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
        />
      ) : null}
      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn("pointer-events-auto absolute w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-card p-5 text-card-foreground shadow-[var(--shadow-lift)] ring-1 ring-foreground/10 outline-none", motion)}
        style={place}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium text-muted-foreground">
            Show Me, {index + 1} of {steps.length}
          </p>
          <button type="button" onClick={close} className="-mr-2 -mt-2 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11">
            <X aria-hidden className="size-4" />
            <span className="sr-only">Close Show Me</span>
          </button>
        </div>
        <p id={titleId} className="mt-1 font-semibold text-base leading-snug" aria-live="polite">
          {step.caption}
        </p>
        {missing ? (
          <p className="mt-2 text-sm text-muted-foreground">We could not spot this on the page. It may have moved, so have a look around here.</p>
        ) : step.line ? (
          <p className="mt-2 text-sm text-muted-foreground">{step.line}</p>
        ) : null}
        <div className="mt-4 flex items-center justify-end gap-2">
          {index > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={back}>
              Back
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={next}>
            {last ? "Done" : "Next"}
          </Button>
        </div>
      </div>
    </div>
  );
}
