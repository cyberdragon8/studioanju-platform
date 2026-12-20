"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { displayCode, followersText, pollDelay, type LiveState } from "@/lib/presentations/live";
import { cn } from "@/lib/utils";

export type LiveProps = {
  sessionId: string;
  role: "presenter" | "follower";
  // Presenter only: the join code, the address to join at, and the QR code for it as an image made on the server.
  code?: string;
  joinHost?: string;
  qrSrc?: string;
  // Where the presenter goes after ending the session.
  exitHref?: string;
  initialFollowers?: number;
  initialDecisionAt: string | null;
};

// Asks for the live state about once a second while the page is in view, less often while hidden, and stops
// once the session has ended or access is lost. An unchanged answer comes back as an empty 304.
export function useLivePoll(sessionId: string | null, onState: (state: LiveState) => void, onGone: () => void) {
  const handlers = useRef({ onState, onGone });
  useEffect(() => {
    handlers.current = { onState, onGone };
  });
  useEffect(() => {
    if (!sessionId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let etag: string | null = null;
    let failures = 0;
    let ended = false;
    let stopped = false;
    let inFlight: AbortController | null = null;

    const schedule = () => {
      clearTimeout(timer);
      if (stopped) return;
      const delay = pollDelay({ visible: document.visibilityState === "visible", ended, failures });
      if (delay !== null) timer = setTimeout(tick, delay);
    };
    const tick = async () => {
      if (inFlight || stopped || ended) return;
      const controller = new AbortController();
      inFlight = controller;
      try {
        const res = await fetch(`/api/present/live/${sessionId}`, { cache: "no-store", headers: etag ? { "If-None-Match": etag } : {}, signal: controller.signal });
        if (res.status === 304) failures = 0;
        else if (res.ok) {
          etag = res.headers.get("ETag");
          const state = (await res.json()) as LiveState;
          failures = 0;
          if (state.endedAt) ended = true;
          handlers.current.onState(state);
        } else if (res.status === 404) {
          ended = true;
          handlers.current.onGone();
        } else failures++;
      } catch {
        if (controller.signal.aborted) return;
        failures++;
      } finally {
        if (inFlight === controller) inFlight = null;
      }
      schedule();
    };
    const onVisibility = () => {
      // Coming back to the page catches up straight away rather than waiting for the slower hidden timer.
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      inFlight?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [sessionId]);
}

// The presenter's strip under the deck header: the join code, how many are following, and End Session.
export function PresenterBar({ live, followers, screenText, showJoin, onToggleJoin, onEnd, ending }: { live: LiveProps; followers: number; screenText: string; showJoin: boolean; onToggleJoin: () => void; onEnd: () => void; ending: boolean }) {
  return (
    <div role="region" aria-label="Presenting live" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-foreground px-5 py-1.5 text-background sm:px-10">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="text-xs font-semibold uppercase tracking-[0.24em]">Presenting Live</span>
        <span className="text-sm text-background/75">{screenText}</span>
        <span className="text-sm">
          Join code <span className="text-lg font-semibold tracking-[0.2em]">{displayCode(live.code ?? "")}</span>
        </span>
        <span className="text-sm font-medium" aria-live="polite" data-testid="live-followers">
          {followersText(followers)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onToggleJoin} aria-expanded={showJoin} className="min-h-11 rounded-md px-4 text-sm font-medium underline-offset-4 hover:underline">
          {showJoin ? "Hide Join Code" : "Show Join Code"}
        </button>
        <button type="button" onClick={onEnd} disabled={ending} className="min-h-11 rounded-md bg-background px-5 text-sm font-medium text-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
          {ending ? "Ending" : "End Session"}
        </button>
      </div>
    </div>
  );
}

// The large join card for the room: a QR code to scan and the code to type, readable from across the room on a TV.
export function JoinCard({ live, followers, onHide }: { live: LiveProps; followers: number; onHide: () => void }) {
  const headingId = useId();
  return (
    <aside aria-labelledby={headingId} className="rise fixed bottom-24 right-4 z-30 w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-card p-6 shadow-[var(--shadow-lift)] ring-1 ring-foreground/[0.08] sm:right-8 lg:w-[26rem] lg:p-8">
      <h2 id={headingId} className="font-heading text-[1.9rem] leading-tight lg:text-[2.4rem]">
        Follow Along on Your Phone
      </h2>
      {live.qrSrc ? (
        <span className="mx-auto mt-5 block aspect-square w-48 rounded-2xl bg-white p-3 lg:w-60">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data address made on the server */}
          <img src={live.qrSrc} alt="QR code to join this live presentation" className="h-full w-full" />
        </span>
      ) : null}
      <p className="mt-5 text-[15px] leading-relaxed text-muted-foreground">
        Scan the code, or go to <span className="font-medium text-foreground">{live.joinHost}/present/live</span> and enter
      </p>
      <p className="mt-2 text-center text-5xl font-semibold tracking-[0.18em] lg:text-6xl" data-testid="live-code">
        {displayCode(live.code ?? "")}
      </p>
      <div className="mt-5 flex items-center justify-between gap-4">
        <span className="text-sm font-medium">{followersText(followers)}</span>
        <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={onHide}>
          Hide
        </Button>
      </div>
    </aside>
  );
}

// The follower's strip under the deck header: whether they are following the presenter, with the switch.
export function FollowBar({ following, ended, onLookAround, onFollow }: { following: boolean; ended: boolean; onLookAround: () => void; onFollow: () => void }) {
  return (
    <div role="region" aria-label="Live session" className={cn("flex items-center justify-between gap-4 border-t border-foreground/[0.06] px-5 py-1.5 sm:px-10", ended ? "bg-muted" : following ? "bg-brand/10" : "bg-background")}>
      <p className="min-w-0 text-sm font-medium" aria-live="polite">
        {ended ? "The live session has ended. You can keep looking through the presentation." : following ? "Following the Presenter" : "Looking Around"}
      </p>
      {ended ? null : following ? (
        <Button type="button" variant="outline" className="h-11 shrink-0" onClick={onLookAround}>
          Look Around
        </Button>
      ) : (
        <Button type="button" className="h-11 shrink-0" onClick={onFollow}>
          Follow Again
        </Button>
      )}
    </div>
  );
}
