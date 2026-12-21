import { Check } from "lucide-react";
import Link from "next/link";
import type { CapturedImage, CapturedStep } from "@/content/learn/types";
import { cn } from "@/lib/utils";
import { LearnIcon } from "./icons";
import { IconTile, LessonBar, LessonStateLabel, type LessonState } from "./lesson-state";

// Your Path: every area in the order the studio works, as stops on one winding route. On wide screens it runs
// along a row of four, turns down and comes back along the next row. In a narrower space it winds through two
// columns, and on a phone it runs straight down the left. The line is filled in behind each finished area.

export type PathStop = {
  id: string;
  title: string;
  icon: string;
  lessons: number;
  steps: number;
  minutes: number;
  done: number;
  total: number;
  fraction: number;
  state: LessonState;
  href: string | null;
  current: boolean;
  /** The first picture of the area's first lesson. */
  shot?: CapturedStep;
};

type Segment = "right" | "left" | "turnRight" | "turnLeft" | "none";

/** Where a stop sits when the route winds through `cols` columns, and which way the line leaves it. */
function place(i: number, count: number, cols: number): { col: number; row: number; segment: Segment } {
  const row = Math.floor(i / cols);
  const along = i % cols;
  const ltr = row % 2 === 0;
  const col = ltr ? along + 1 : cols - along;
  let segment: Segment = "none";
  if (i < count - 1) segment = along < cols - 1 ? (ltr ? "right" : "left") : ltr ? "turnRight" : "turnLeft";
  return { col, row: row + 1, segment };
}

// The line pieces, drawn from the middle of one stop's marker to the next. Markers are 40px, so their middle is
// at 20px, and the gap between stops is 1.25rem.
const lineShape: Record<Exclude<Segment, "none">, string> = {
  right: "left-1/2 top-[19px] h-0.5 w-[calc(100%+1.25rem)]",
  left: "right-1/2 top-[19px] h-0.5 w-[calc(100%+1.25rem)]",
  turnRight: "left-1/2 -right-7 top-[19px] h-[calc(100%+1.25rem+2px)] rounded-r-[2.25rem] border-2 border-l-0",
  turnLeft: "right-1/2 -left-7 top-[19px] h-[calc(100%+1.25rem+2px)] rounded-l-[2.25rem] border-2 border-r-0",
};

function lineTone(stop: PathStop, segment: Segment) {
  const turn = segment === "turnRight" || segment === "turnLeft";
  if (stop.state === "done") return turn ? "border-clay" : "bg-clay";
  if (stop.fraction > 0) return turn ? "border-clay/35" : "bg-clay/35";
  return turn ? "border-foreground/12" : "bg-foreground/12";
}

/** The numbered stop on the line. A ring fills around it as steps are done, and it becomes a tick when finished. */
function Marker({ stop, n }: { stop: PathStop; n: number }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  const finished = stop.state === "done";
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none",
        finished ? "bg-clay text-white" : "bg-card shadow-[var(--shadow-soft)]",
        stop.current && !finished ? "text-clay ring-4 ring-clay/12" : !finished && "text-muted-foreground",
      )}
    >
      {finished ? (
        <Check className="size-[18px]" strokeWidth={2.5} />
      ) : (
        <>
          <svg viewBox="0 0 40 40" className="absolute inset-0 size-full -rotate-90">
            <circle cx="20" cy="20" r={r} fill="none" strokeWidth="2" className={stop.current ? "stroke-clay/30" : "stroke-foreground/12"} />
            {stop.fraction > 0 ? <circle cx="20" cy="20" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${c * stop.fraction} ${c}`} className="stroke-clay" /> : null}
          </svg>
          {n}
        </>
      )}
    </span>
  );
}

function ThumbImg({ image, className }: { image: CapturedImage; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small pre-sized pictures, already compressed by pnpm learn:capture
    <img src={image.src} width={image.width} height={image.height} alt="" loading="lazy" decoding="async" className={cn("absolute inset-0 size-full object-cover object-left-top", className)} />
  );
}

/** A small picture of the area's first screen, matched to the theme. A calm tile with the icon until it is captured. */
function Thumb({ stop }: { stop: PathStop }) {
  const light = stop.shot?.light ?? stop.shot?.dark;
  const dark = stop.shot?.dark ?? stop.shot?.light;
  return (
    <div aria-hidden className="relative aspect-[16/10] overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/[0.08]">
      {light && dark ? (
        <>
          <ThumbImg image={light} className="dark:hidden" />
          <ThumbImg image={dark} className="hidden dark:block" />
        </>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center">
          <LearnIcon name={stop.icon} className="size-8 text-foreground/25" strokeWidth={1.25} />
        </span>
      )}
    </div>
  );
}

function StopCard({ stop }: { stop: PathStop }) {
  const upNext = stop.current && stop.state === "new";
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col self-stretch rounded-2xl bg-card p-3 shadow-[var(--shadow-soft)] transition-[box-shadow,transform] duration-200 motion-reduce:transition-none",
        stop.current ? "ring-1 ring-clay/40" : "ring-1 ring-foreground/[0.06]",
        stop.href ? "group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-lift)] motion-reduce:group-hover:translate-y-0" : "opacity-70",
      )}
    >
      <Thumb stop={stop} />
      <div className="mt-3 flex items-start gap-3 px-1">
        <IconTile tone={stop.current ? "brand" : "neutral"}>
          <LearnIcon name={stop.icon} strokeWidth={1.75} />
        </IconTile>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-snug">{stop.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {stop.lessons} {stop.lessons === 1 ? "Lesson" : "Lessons"}, {stop.steps} Steps, {stop.minutes} Min
          </p>
        </div>
      </div>
      <div className="mt-auto px-1 pb-1 pt-4">
        <LessonBar fraction={stop.fraction} />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <LessonStateLabel state={stop.state} label={upNext ? "Up Next" : undefined} className={cn(upNext && "text-clay")} />
          {stop.total > 0 ? (
            <span className="text-xs text-muted-foreground">
              {stop.done} of {stop.total} Steps
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function LearnPath({ stops }: { stops: PathStop[] }) {
  const count = stops.length;
  return (
    <div data-guide="learn.path" className="@container mt-5">
      <ol className="grid gap-5 @xl:grid-cols-2 @xl:auto-rows-fr @xl:px-8 @4xl:grid-cols-4">
        {stops.map((stop, i) => {
          const two = place(i, count, 2);
          const four = place(i, count, 4);
          const label = `${i + 1}. ${stop.title}, ${stop.state === "new" && stop.current ? "Up Next" : stop.state === "done" ? "Done" : stop.state === "started" ? "In Progress" : stop.state === "updated" ? "Updated" : stop.state === "soon" ? "Coming Soon" : "Not Started"}`;
          const inner = (
            <>
              <Marker stop={stop} n={i + 1} />
              <StopCard stop={stop} />
            </>
          );
          const layout = "group flex h-full gap-3 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60 @xl:flex-col @xl:items-center @xl:gap-4";
          return (
            <li
              key={stop.id}
              aria-current={stop.current ? "step" : undefined}
              className="rise relative @xl:[grid-column:var(--c2)] @xl:[grid-row:var(--r2)] @4xl:[grid-column:var(--c4)] @4xl:[grid-row:var(--r4)]"
              style={{ animationDelay: `${Math.min(i, 8) * 40}ms`, "--c2": two.col, "--r2": two.row, "--c4": four.col, "--r4": four.row } as React.CSSProperties}
            >
              {/* Phone: straight down the left. */}
              {i < count - 1 ? <span aria-hidden className={cn("absolute left-[19px] top-5 h-[calc(100%+1.25rem)] w-0.5 @xl:hidden", lineTone(stop, "right"))} /> : null}
              {/* Two columns. */}
              {two.segment !== "none" ? <span aria-hidden className={cn("absolute hidden @xl:block @4xl:hidden", lineShape[two.segment], lineTone(stop, two.segment))} /> : null}
              {/* Four columns. */}
              {four.segment !== "none" ? <span aria-hidden className={cn("absolute hidden @4xl:block", lineShape[four.segment], lineTone(stop, four.segment))} /> : null}
              {stop.href ? (
                <Link href={stop.href} className={layout} aria-label={label}>
                  {inner}
                </Link>
              ) : (
                <div className={layout}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
