"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export const readingStages = ["Uploading", "Reading Walls", "Finding Doors and Windows", "Naming Rooms", "Measuring"] as const;

// Roughly when each stage starts, in seconds after the upload. Reading usually takes under a minute.
const startsAt = [0, 0, 12, 26, 40];

/** The stage reached after so many seconds, from 1 (Reading Walls) up to the last, which waits until the read is done. */
export function stageAt(seconds: number) {
  let stage = 1;
  for (let i = 1; i < startsAt.length; i++) if (seconds >= startsAt[i]) stage = i;
  return stage;
}

function Steps({ current, done }: { current: number; done: boolean }) {
  return (
    <ol className="grid gap-0" aria-label="Reading steps">
      {readingStages.map((label, i) => {
        const finished = done || i < current;
        const active = !done && i === current;
        return (
          <li key={label} className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-3 pb-4 last:pb-0">
            {i < readingStages.length - 1 ? <span aria-hidden className={cn("absolute top-7 left-[13px] h-[calc(100%-1.75rem)] w-0.5 rounded-full transition-colors duration-500", finished ? "bg-foreground" : "bg-foreground/12")} /> : null}
            <span aria-hidden className={cn("relative flex size-7 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-500", finished ? "bg-foreground text-background" : active ? "bg-card text-foreground ring-2 ring-foreground" : "bg-muted text-muted-foreground")}>
              {finished ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
            </span>
            <span className="grid min-h-7 content-center">
              <span className={cn("text-[15px] leading-tight", finished || active ? "font-medium text-foreground" : "text-muted-foreground")}>
                {label}
                <span className="sr-only">{finished ? ", done" : active ? ", in progress" : ""}</span>
              </span>
              {active ? <span className="mt-0.5 text-[13px] text-muted-foreground">{i === readingStages.length - 1 ? "Working out every room's size" : "In progress"}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * While a plan is being read: the steps on one side, ticking over, and the uploaded plan on the other with a sweep of
 * light across it. The page checks every few seconds and shows the redrawn plan as soon as it is ready.
 */
export function ReadingProgress({ startedAt, imageUrl }: { startedAt: string; imageUrl: string | null }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const refresh = setInterval(() => router.refresh(), 3000);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
    };
  }, [router]);
  const seconds = Math.max(0, Math.round((now - new Date(startedAt).getTime()) / 1000));
  const current = stageAt(seconds);
  return (
    <section role="status" aria-live="polite" aria-label="Reading your plan" data-guide="plans.reading" className="rise grid overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="grid content-start gap-5 p-6 sm:p-7">
        <div>
          <h2 className="text-2xl leading-tight">Reading Your Plan</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">This usually takes under a minute. The page updates by itself, and you can leave and come back.</p>
        </div>
        <Steps current={current} done={false} />
        <p className="text-[13px] text-muted-foreground">{seconds < 60 ? `${seconds} seconds so far` : `${Math.floor(seconds / 60)} min ${seconds % 60} s so far. Large plans take a little longer.`}</p>
      </div>
      <div className="relative min-h-64 overflow-hidden border-t border-border/60 bg-white md:border-t-0 md:border-l">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
          <img src={imageUrl} alt="The uploaded plan" className="absolute inset-0 h-full w-full object-contain p-6 opacity-70" />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-sm text-[#5f574e]">Your PDF is being read</div>
        )}
        <div aria-hidden className="plan-scan pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-[#c9a66b]/25 to-transparent" />
      </div>
    </section>
  );
}

/** Once read: every step ticked, with how long it took. */
export function ReadingDone({ seconds }: { seconds: number | null }) {
  return (
    <div className="grid gap-3">
      <Steps current={readingStages.length} done />
      {seconds !== null && seconds > 0 && seconds < 600 ? <p className="text-[13px] text-muted-foreground">Read in {seconds} seconds.</p> : null}
    </div>
  );
}
