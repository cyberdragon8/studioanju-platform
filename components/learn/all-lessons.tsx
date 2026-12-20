"use client";

import { Clock, ListChecks, Search, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { fieldInput, quietAction } from "@/components/projects/workspace/ui";
import { cn } from "@/lib/utils";
import { LearnIcon } from "./icons";
import { IconTile, LessonBar, LessonStateLabel, type LessonState } from "./lesson-state";

export type LessonCard = {
  id: string;
  title: string;
  summary: string;
  icon: string;
  steps: number;
  minutes: number;
  state: LessonState;
  fraction: number;
  /** Null while the lesson is Coming Soon. */
  href: string | null;
  /** Step titles, so search finds a lesson by what is in it. */
  words: string;
  next: boolean;
};

export type LessonGroup = { id: string; title: string; lessons: LessonCard[] };

type Filter = "all" | "new" | "started" | "updated" | "done";

const filters: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "new", label: "Not Started" },
  { key: "started", label: "In Progress" },
  { key: "updated", label: "Updated" },
  { key: "done", label: "Done" },
];

const matchesFilter = (l: LessonCard, f: Filter) => f === "all" || l.state === f;

// Every lesson, grouped by area, with chips to show only some states and a search box.
export function AllLessons({ groups }: { groups: LessonGroup[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const all = useMemo(() => groups.flatMap((g) => g.lessons), [groups]);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchesQuery = (l: LessonCard) => {
    const text = `${l.title} ${l.summary} ${l.words}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  };
  const shown = groups.map((g) => ({ ...g, lessons: g.lessons.filter((l) => matchesFilter(l, filter) && matchesQuery(l)) })).filter((g) => g.lessons.length > 0);
  const guideId = shown.flatMap((g) => g.lessons).find((l) => l.href)?.id;

  return (
    <div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show lessons" className="flex flex-wrap gap-1.5">
          {filters.map((f) => {
            const count = all.filter((l) => matchesFilter(l, f.key)).length;
            if (f.key !== "all" && count === 0 && filter !== f.key) return null;
            const on = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-10",
                  on ? "bg-foreground text-background ring-foreground" : "bg-card text-foreground/80 ring-foreground/15 hover:bg-muted hover:text-foreground",
                )}
              >
                {f.label}
                <span className={cn("tabular-nums", on ? "text-background/70" : "text-muted-foreground")}>{count}</span>
              </button>
            );
          })}
        </div>
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search lessons</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Lessons" className={cn(fieldInput, "pl-9")} />
        </label>
      </div>

      {shown.length === 0 ? (
        <div className="mt-8 flex flex-wrap items-center gap-3 rounded-2xl bg-card p-6 ring-1 ring-foreground/[0.06]">
          <p className="text-sm text-muted-foreground">No lessons match.</p>
          <button
            type="button"
            className={quietAction}
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
          >
            <X aria-hidden />
            Clear
          </button>
        </div>
      ) : (
        <div className="mt-6 grid gap-9">
          {shown.map((g) => (
            <section key={g.id} aria-labelledby={`area-${g.id}`}>
              <h3 id={`area-${g.id}`} className="font-sans text-[15px] font-semibold tracking-normal">
                {g.title}
                <span className="ml-2 font-normal text-muted-foreground tabular-nums">{g.lessons.length}</span>
              </h3>
              <ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.lessons.map((l) => (
                  <li key={l.id}>
                    <LessonTile lesson={l} guide={l.id === guideId ? "learn.module" : undefined} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function LessonTile({ lesson: l, guide }: { lesson: LessonCard; guide?: string }) {
  const body = (
    <>
      <div className="flex items-start gap-3">
        <IconTile tone={l.next ? "brand" : "neutral"}>
          <LearnIcon name={l.icon} strokeWidth={1.75} />
        </IconTile>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug">{l.title}</p>
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{l.summary}</p>
        </div>
      </div>
      <div className="mt-auto pt-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ListChecks aria-hidden className="size-3.5" />
              {l.steps} Steps
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock aria-hidden className="size-3.5" />
              {l.minutes} Min
            </span>
          </span>
          <LessonStateLabel state={l.state} label={l.state === "updated" ? "Updated, 30 Second Refresher" : l.next && l.state === "new" ? "Up Next" : undefined} className={cn(l.next && l.state === "new" && "text-clay")} />
        </div>
        <LessonBar fraction={l.fraction} className="mt-2.5" />
      </div>
    </>
  );
  const card = cn("flex h-full flex-col rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1", l.next ? "ring-clay/35" : "ring-foreground/[0.06]");
  if (!l.href) return <div className={cn(card, "opacity-70")}>{body}</div>;
  return (
    <Link href={l.href} data-guide={guide} className={cn(card, "card-link transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 motion-reduce:hover:translate-y-0")}>
      {body}
    </Link>
  );
}
