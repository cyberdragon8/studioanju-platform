import { ArrowRight, ChevronDown, GraduationCap, PlayCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { HowTo } from "@/content/help/howto";
import { getArticle, shortTitleOf } from "@/content/help/registry";
import { captured } from "@/content/learn/manifest";
import { getModule, getStep } from "@/content/learn/modules";
import { Shot } from "@/components/learn/shot";
import { articlePicture, showMeTour } from "@/lib/help/show-me";
import { cn } from "@/lib/utils";

// Button looks, written out here because the shared button helper is for the browser only.
const bigButton = "inline-flex h-12 items-center gap-2 rounded-md px-6 text-[15px] font-medium transition-colors";
const label = "text-sm font-medium text-muted-foreground";

/**
 * A help article as a visual how-to: what it is for, then numbered steps of one short sentence and a marked
 * picture each, Show Me on the real page, common problems, related guides as pictures, and the full article
 * folded away under More Detail.
 */
export function HowToArticle({ howTo, title, category, canShowMe, children }: { howTo: HowTo; title: string; category: string; canShowMe: boolean; children: ReactNode }) {
  const tour = showMeTour(howTo);
  const first = getStep(tour[0] ?? "");
  const lesson = first ? getModule(first.module) : undefined;

  return (
    <>
      <header className="mt-8 max-w-4xl">
        <p className="eyebrow">{category}</p>
        <h1 className="mt-3 text-[2.5rem] leading-tight sm:text-5xl">{title}</h1>
        <p className={cn(label, "mt-6")}>What This Is For</p>
        <p className="mt-1.5 max-w-2xl text-xl leading-relaxed">{howTo.purpose}</p>
        {canShowMe && first ? (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a href={`/learn/go/${encodeURIComponent(first.id)}?tour=${encodeURIComponent(tour.join(","))}`} className={cn(bigButton, "bg-primary text-primary-foreground hover:bg-primary/85")}>
              <PlayCircle aria-hidden className="size-5" strokeWidth={1.6} />
              Show Me
            </a>
            {lesson ? (
              <Link href={`/learn/${lesson.id}`} className={cn(bigButton, "bg-card text-foreground ring-1 ring-foreground/12 hover:ring-foreground/30")}>
                <GraduationCap aria-hidden className="size-5" strokeWidth={1.6} />
                Picture Lesson
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>

      <ol aria-label="Steps" className="mt-12 grid max-w-5xl gap-12">
        {howTo.steps.map((step, i) => (
          <li key={i} className="grid items-start gap-5 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.6fr)] md:gap-8">
            <div className="flex items-start gap-4 md:pt-2">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-clay font-semibold text-base text-white">
                {i + 1}
              </span>
              <p className="font-semibold text-lg leading-snug">
                <span className="sr-only">Step {i + 1}. </span>
                {step.text}
              </p>
            </div>
            <Shot shot={captured(step.picture)} alt={step.text} icon={lesson?.icon ?? "compass"} markerLabel={i + 1} />
          </li>
        ))}
      </ol>

      {howTo.problems.length ? (
        <section aria-labelledby="problems" className="mt-16 max-w-3xl">
          <h2 id="problems" className="text-base">
            Common Problems
          </h2>
          <div className="mt-4 divide-y divide-border/70 rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            {howTo.problems.map((p) => (
              <details key={p.q} className="group px-5 sm:px-6">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
                  {p.q}
                  <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-4 text-muted-foreground">{p.a}</p>
              </details>
            ))}
          </div>
        </section>
      ) : null}

      {howTo.related.length ? (
        <section aria-labelledby="related" className="mt-16 max-w-5xl">
          <h2 id="related" className="text-base">
            Related
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {howTo.related.map((slug) => {
              const a = getArticle(slug);
              if (!a) return null;
              return (
                <li key={slug}>
                  <Link href={`/help/${slug}`} className="card-link group flex h-full flex-col rounded-2xl bg-card p-3 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                    <Shot shot={articlePicture(slug)} alt="" icon="compass" markers={false} zoom className="rounded-lg shadow-none" />
                    <span className="mt-3 flex items-start justify-between gap-3 px-1 pb-1">
                      <span className="font-semibold text-base leading-snug">{shortTitleOf(a)}</span>
                      <ArrowRight aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <details className="group mt-16 max-w-4xl rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-6 py-4 sm:px-10 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold text-base">More Detail</span>
            <span className="block text-sm text-muted-foreground">Everything about this, for when you need the fine print.</span>
          </span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-border/70 px-6 pb-10 pt-8 sm:px-10">{children}</div>
      </details>
    </>
  );
}
