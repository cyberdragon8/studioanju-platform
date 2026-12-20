import { ArrowRight, CalendarCheck, Clock, Flame, ListChecks, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { areas, modulesFor } from "@/content/learn/modules";
import type { LessonModule } from "@/content/learn/types";
import { AllLessons, type LessonGroup } from "@/components/learn/all-lessons";
import { LearnIcon } from "@/components/learn/icons";
import { IconTile, LessonBar, LessonStateLabel, type LessonState } from "@/components/learn/lesson-state";
import { largeAction, largePrimary } from "@/components/projects/workspace/ui";
import { PageHeader } from "@/components/shell/page-header";
import { requireContext } from "@/lib/auth/session";
import { byStep, groupProgress, learnActivity, moduleHref, moduleProgress, overallProgress, stepState, type ModuleProgress } from "@/lib/learn/progress";
import { progressFor } from "@/lib/learn/queries";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Learn" };

const sectionTitle = "font-sans text-lg font-semibold tracking-tight";

/** About how long every lesson takes together, rounded to the nearest half hour once it is over an hour. */
function totalTime(minutes: number) {
  if (minutes < 60) return `About ${minutes} minutes`;
  const hours = Math.round(minutes / 30) / 2;
  return `About ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Brisbane" });

/** The small line under the step count: a streak, or when the last step was done. */
function activityLine(a: ReturnType<typeof learnActivity>): { streak: boolean; text: string } {
  if (a.daysAgo === null || !a.last) return { streak: false, text: "Your first step takes about a minute" };
  if (a.streak >= 2) return { streak: true, text: `${a.streak} day streak, last step ${a.daysAgo === 0 ? "today" : "yesterday"}` };
  if (a.daysAgo === 0) return { streak: false, text: "Last step today" };
  if (a.daysAgo === 1) return { streak: false, text: "Last step yesterday" };
  if (a.daysAgo < 14) return { streak: false, text: `Last step ${a.daysAgo} days ago` };
  return { streak: false, text: `Last step on ${shortDate.format(a.last)}` };
}

/**
 * A ring that fills as steps are done. The track is split into one arc per lesson, so even at 0% it reads as a plan
 * to work through rather than an empty gauge.
 */
function ProgressRing({ fraction, parts }: { fraction: number; parts: number[] }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const total = parts.reduce((n, p) => n + p, 0) || 1;
  const gap = parts.length > 1 ? 3 : 0;
  const segments = parts.map((p, i) => {
    const before = parts.slice(0, i).reduce((n, x) => n + x, 0);
    return { offset: -(before / total) * c, len: Math.max(0, (p / total) * c - gap) };
  });
  const percent = fraction >= 1 ? 100 : Math.floor(fraction * 100);
  return (
    <div className="relative size-32 shrink-0">
      <svg aria-hidden viewBox="0 0 120 120" className="size-full -rotate-90">
        {segments.map((s, i) => (
          <circle key={i} cx="60" cy="60" r={r} fill="none" strokeWidth="8" strokeDasharray={`${s.len} ${c}`} strokeDashoffset={s.offset} className="stroke-foreground/[0.09]" />
        ))}
        {fraction > 0 ? (
          <circle cx="60" cy="60" r={r} fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${fraction * c} ${c}`} className={cn(fraction >= 1 ? "stroke-[var(--success)]" : "stroke-clay", "motion-safe:transition-[stroke-dasharray] motion-safe:duration-700")} />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums">
          {percent}
          <span className="ml-0.5 text-base font-medium text-muted-foreground">%</span>
        </span>
        <span className="mt-1 text-[11px] font-medium text-muted-foreground">{fraction >= 1 ? "All Done" : "Complete"}</span>
      </div>
    </div>
  );
}

function cardState(m: LessonModule, p: ModuleProgress): LessonState {
  return m.pendingCapture ? "soon" : p.state;
}

const lift = "card-link transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 motion-reduce:hover:translate-y-0";
const chip = "inline-flex h-6 items-center gap-1 rounded-md bg-muted px-2 text-xs font-medium text-foreground/80";

export default async function LearnPage() {
  const ctx = await requireContext();
  if (ctx.role === "client") notFound();
  const mods = modulesFor(ctx.role);
  const rawRecords = await progressFor(ctx.studio.id, ctx.user.id);
  const records = byStep(rawRecords);
  const ready = mods.filter((m) => !m.pendingCapture);
  const overall = overallProgress(ready, records);
  const progress = new Map(mods.map((m) => [m.id, moduleProgress(m, records)]));
  const readyIds = new Set(ready.flatMap((m) => m.steps.map((s) => s.id)));
  const activity = activityLine(learnActivity(rawRecords.filter((r) => readyIds.has(r.stepId))));

  const started = overall.steps > 0;
  const next = ready.find((m) => progress.get(m.id)!.state !== "done");
  const lesson = next ?? ready[0];
  const lessonProgress = lesson ? progress.get(lesson.id)! : undefined;
  const allDone = ready.length > 0 && !next;
  const partWay = !allDone && Boolean(lessonProgress && lessonProgress.state !== "new");
  const action = allDone ? "Review" : partWay || started ? "Continue" : "Start Lesson";
  const href = !lesson || !lessonProgress ? "/learn" : allDone || lessonProgress.state === "new" ? `/learn/${lesson.id}` : lessonProgress.state === "updated" ? `/learn/${lesson.id}/${lessonProgress.updated[0].slug}?refresher=1` : `/learn/${lesson.id}/${lessonProgress.next.slug}`;
  const ActivityIcon = activity.streak ? Flame : CalendarCheck;

  // The path: each area this person sees, with its lessons taken together. The area holding the next lesson is lit.
  const path = areas
    .map((a) => {
      const list = a.modules.flatMap((id) => mods.filter((m) => m.id === id));
      const live = list.filter((m) => !m.pendingCapture);
      const g = groupProgress(live.map((m) => progress.get(m.id)!));
      const target = live.find((m) => progress.get(m.id)!.state !== "done") ?? live[0];
      const state: LessonState = live.length ? g.state : "soon";
      return {
        ...a,
        list,
        lessons: list.length,
        steps: live.reduce((n, m) => n + m.steps.length, 0),
        minutes: live.reduce((n, m) => n + m.minutes, 0),
        fraction: g.fraction,
        state,
        href: target ? moduleHref(target, progress.get(target.id)!) : null,
        current: !allDone && Boolean(next && a.modules.includes(next.id)),
      };
    })
    .filter((a) => a.list.length > 0);

  const groups: LessonGroup[] = path.map((a) => ({
    id: a.id,
    title: a.title,
    lessons: a.list.map((m) => {
      const p = progress.get(m.id)!;
      return {
        id: m.id,
        title: m.title,
        summary: m.summary,
        icon: m.icon,
        steps: m.steps.length,
        minutes: m.minutes,
        state: cardState(m, p),
        fraction: p.fraction,
        href: m.pendingCapture ? null : moduleHref(m, p),
        words: m.steps.map((s) => s.title).join(" "),
        next: !allDone && m.id === next?.id,
      };
    }),
  }));

  return (
    <>
      <PageHeader title="Learn" eyebrow="Training" route="/learn" intro="Short picture lessons. Follow the path or pick any lesson." />

      <section aria-labelledby="training-title" data-guide="learn.progress" className="rise -mt-4 mb-12 rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
        <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center lg:gap-0">
          <div className="flex items-center gap-5 lg:pr-8">
            <ProgressRing fraction={overall.fraction} parts={ready.map((m) => m.steps.length)} />
            <div className="min-w-0">
              <h2 id="training-title" className={sectionTitle}>
                Your Training
              </h2>
              <p className="mt-2 text-[15px] font-medium">
                <span className="tabular-nums">{overall.steps}</span> of <span className="tabular-nums">{overall.totalSteps}</span> steps
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">{totalTime(ready.reduce((n, m) => n + m.minutes, 0))} in total</p>
              <p className="mt-2.5 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <ActivityIcon aria-hidden className={cn("size-3.5 shrink-0", activity.streak && "text-clay")} />
                {activity.text}
              </p>
            </div>
          </div>

          {lesson && lessonProgress ? (
            <div className="min-w-0 border-t border-border/70 pt-6 lg:border-l lg:border-t-0 lg:px-8 lg:pt-0">
              <p className="text-[13px] font-medium text-muted-foreground">{allDone ? "All Done, Review Any Lesson" : lessonProgress.state === "updated" ? "Updated Since You Finished" : "Up Next"}</p>
              <div className="mt-3 flex min-w-0 items-start gap-4">
                <IconTile tone="brand" size="lg">
                  <LearnIcon name={lesson.icon} strokeWidth={1.75} />
                </IconTile>
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-semibold leading-snug tracking-tight">{lesson.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{lesson.summary}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className={chip}>
                      <ListChecks aria-hidden className="size-3.5 text-muted-foreground" />
                      {lesson.steps.length} Steps
                    </span>
                    <span className={chip}>
                      <Clock aria-hidden className="size-3.5 text-muted-foreground" />
                      {lesson.minutes} Minutes
                    </span>
                    {lessonProgress.state === "started" ? <LessonStateLabel state="started" label={`${lessonProgress.done} of ${lessonProgress.total} Done`} className="ml-1 text-xs" /> : null}
                    {lessonProgress.state === "updated" ? <LessonStateLabel state="updated" label={`${lessonProgress.updated.length} Changed`} className="ml-1 text-xs" /> : null}
                  </div>
                  <ol aria-label={`Steps in ${lesson.title}`} className="mt-4 flex max-w-sm gap-1">
                    {lesson.steps.map((s) => {
                      const st = stepState(s, records.get(s.id));
                      const current = !allDone && s.id === lessonProgress.next.id;
                      return (
                        <li key={s.id} title={s.title} className={cn("h-1.5 flex-1 rounded-full", st === "done" ? "bg-clay" : st === "updated" ? "bg-clay/45" : current ? "bg-foreground/35" : "bg-foreground/10")}>
                          <span className="sr-only">
                            {s.title}, {st === "done" ? "done" : st === "updated" ? "updated" : current ? "next" : "not started"}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            </div>
          ) : null}

          {lesson ? (
            <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col lg:pl-8">
              <Link href={href} className={largePrimary}>
                {action}
                <ArrowRight aria-hidden />
              </Link>
              {ctx.role === "studio_admin" ? (
                <Link href="/settings/team#training" className={largeAction}>
                  <Users aria-hidden />
                  Team Progress
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="path-title">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="path-title" className={sectionTitle}>
            Your Path
          </h2>
          <p className="text-sm text-muted-foreground">From your first lead to the last invoice, in the order you work.</p>
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {path.map((a, i) => {
            const upNext = a.current && a.state === "new";
            const body = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <IconTile tone={a.current ? "brand" : "neutral"}>
                    <LearnIcon name={a.icon} strokeWidth={1.75} />
                  </IconTile>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">{i + 1}</span>
                </div>
                <p className="mt-3 text-[15px] font-semibold leading-snug">{a.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {a.lessons} {a.lessons === 1 ? "Lesson" : "Lessons"}, {a.steps} Steps, {a.minutes} Min
                </p>
                <LessonBar fraction={a.fraction} className="mt-3" />
                <div className="mt-2.5">
                  <LessonStateLabel state={a.state} label={upNext ? "Up Next" : undefined} className={cn(upNext && "text-clay")} />
                </div>
              </>
            );
            const card = cn("flex h-full flex-col rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)]", a.current ? "ring-2 ring-clay/45" : "ring-1 ring-foreground/[0.06]");
            return (
              <li key={a.id} className="rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }} aria-current={a.current ? "step" : undefined}>
                {a.href ? (
                  <Link href={a.href} className={cn(card, lift)}>
                    {body}
                  </Link>
                ) : (
                  <div className={cn(card, "opacity-70")}>{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="modules-title" className="mt-14">
        <h2 id="modules-title" className={sectionTitle}>
          All Lessons
        </h2>
        <AllLessons groups={groups} />
      </section>
    </>
  );
}
