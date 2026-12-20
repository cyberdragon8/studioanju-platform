import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { captured } from "@/content/learn/manifest";
import { journey, modulesFor } from "@/content/learn/modules";
import { JourneyMap, type JourneyNode } from "@/components/learn/journey-map";
import { Shot } from "@/components/learn/shot";
import { PageHeader } from "@/components/shell/page-header";
import { requireContext } from "@/lib/auth/session";
import { byStep, moduleProgress, moduleStateLabel, overallProgress, stepState } from "@/lib/learn/progress";
import { progressFor } from "@/lib/learn/queries";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Learn" };

/** About how long every lesson takes together, rounded to the nearest half hour once it is over an hour. */
function totalTime(minutes: number) {
  if (minutes < 60) return `About ${minutes} minutes in total`;
  const hours = Math.round(minutes / 30) / 2;
  return `About ${hours} ${hours === 1 ? "hour" : "hours"} in total`;
}

/** A ring that fills as steps are done. */
function ProgressRing({ fraction }: { fraction: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg aria-hidden viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90">
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-foreground/10" />
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} className="stroke-clay motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700" style={{ opacity: fraction > 0 ? 1 : 0 }} />
    </svg>
  );
}

export default async function LearnPage() {
  const ctx = await requireContext();
  if (ctx.role === "client") notFound();
  const mods = modulesFor(ctx.role);
  const records = byStep(await progressFor(ctx.studio.id, ctx.user.id));
  const overall = overallProgress(
    mods.filter((m) => !m.pendingCapture),
    records,
  );
  const progress = new Map(mods.map((m) => [m.id, moduleProgress(m, records)]));

  // Designers do not see Finance, so its stop on the path is shown but not opened.
  const nodes: JourneyNode[] = journey.map((j) => {
    const mod = mods.find((m) => m.id === j.module);
    if (!mod) return { stage: j.stage, label: j.label, icon: j.icon, href: null, fraction: 0, state: "For Admins" };
    if (mod.pendingCapture) return { stage: j.stage, label: j.label, icon: j.icon, href: null, fraction: 0, state: "Coming Soon" };
    const step = j.step ? mod.steps.find((s) => s.slug === j.step) : undefined;
    const p = progress.get(mod.id)!;
    if (step) {
      const st = stepState(step, records.get(step.id));
      return { stage: j.stage, label: j.label, icon: j.icon, href: `/learn/${mod.id}/${step.slug}`, fraction: st === "todo" ? 0 : 1, state: st === "todo" ? "Not Started" : st === "done" ? "Done" : "Updated" };
    }
    return { stage: j.stage, label: j.label, icon: j.icon, href: `/learn/${mod.id}`, fraction: p.fraction, state: moduleStateLabel[p.state] };
  });

  const started = overall.steps > 0;
  const ready = mods.filter((m) => !m.pendingCapture);
  const next = ready.find((m) => progress.get(m.id)!.state !== "done");
  const lesson = next ?? ready[0];
  const lessonProgress = lesson ? progress.get(lesson.id)! : undefined;
  const allDone = ready.length > 0 && !next;
  const partWay = !allDone && Boolean(lessonProgress && lessonProgress.state !== "new");
  const action = allDone ? "Review" : partWay || started ? "Continue" : "Start Lesson";
  const href = !lesson || !lessonProgress ? "/learn" : allDone || lessonProgress.state === "new" ? `/learn/${lesson.id}` : lessonProgress.state === "updated" ? `/learn/${lesson.id}/${lessonProgress.updated[0].slug}?refresher=1` : `/learn/${lesson.id}/${lessonProgress.next.slug}`;

  return (
    <>
      <PageHeader title="Learn" eyebrow="Training" route="/learn" intro="Short picture lessons. Follow the path or pick any lesson." />

      <section aria-labelledby="training-title" data-guide="learn.progress" className="rise -mt-4 mb-10 rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="training-title" className="text-base">
            Your Training
          </h2>
          {ctx.role === "studio_admin" ? (
            <Link href="/settings/team#training" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Team Progress
            </Link>
          ) : null}
        </div>
        <div className="mt-5 grid items-center gap-6 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-8">
          <div className="flex items-center gap-4">
            <ProgressRing fraction={overall.fraction} />
            <div>
              <p className="text-base font-medium">
                {overall.steps} of {overall.totalSteps} Steps
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">{totalTime(ready.reduce((n, m) => n + m.minutes, 0))}</p>
            </div>
          </div>
          {lesson ? (
            <Link href={href} className="group flex min-w-0 items-center gap-4 rounded-xl p-1.5 transition-colors hover:bg-muted/60 md:border-l md:border-border/70 md:pl-8">
              <div className="w-28 shrink-0 sm:w-36">
                <Shot shot={captured(lesson.steps[0].id)} alt="" icon={lesson.icon} markers={false} zoom priority className="rounded-lg shadow-none" />
              </div>
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{allDone ? "All Done" : started ? "Next Up" : "First Lesson"}</p>
                <p className="font-semibold text-base leading-snug">{lesson.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {lesson.steps.length} Steps, {lesson.minutes} Minutes
                </p>
              </div>
            </Link>
          ) : null}
          {lesson ? (
            <Link href={href} className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-primary px-6 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-primary/85">
              {action}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="journey-title" className="rise rounded-2xl bg-card px-4 pb-8 pt-7 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8">
        <h2 id="journey-title" className="text-base">
          The Journey of a Job
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Twelve stops, from a new lead to the last invoice. Click a stop to learn it.</p>
        <div className="mt-6">
          <JourneyMap nodes={nodes} />
        </div>
      </section>

      <section aria-labelledby="modules-title" className="mt-14">
        <h2 id="modules-title" className="text-base">
          All Lessons
        </h2>
        <ul className="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {mods.map((m, i) => {
            const p = progress.get(m.id)!;
            const first = m.steps[0];
            const body = (
              <>
                <Shot shot={captured(first.id)} alt="" icon={m.icon} markers={false} className="rounded-lg shadow-none" />
                <div className="mt-4 flex items-baseline justify-between gap-3">
                  <h3 className="text-base leading-snug">{m.title}</h3>
                  <span className="shrink-0 text-xs text-muted-foreground">{i + 1}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{m.summary}</p>
                <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>
                    {m.steps.length} Steps, {m.minutes} Minutes
                  </span>
                  <span className={cn(p.state === "updated" && "font-medium text-clay", p.state === "done" && "text-foreground")}>
                    {m.pendingCapture ? "Coming Soon" : p.state === "updated" ? "Updated, 30 Second Refresher" : moduleStateLabel[p.state]}
                  </span>
                </div>
                <div aria-hidden className="mt-2 h-1 overflow-hidden rounded-full bg-foreground/10">
                  <div className="h-full rounded-full bg-clay" style={{ width: `${Math.round(p.fraction * 100)}%` }} />
                </div>
              </>
            );
            const card = "flex h-full flex-col rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";
            return (
              <li key={m.id} className="rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                {m.pendingCapture ? (
                  <div className={cn(card, "opacity-70")}>{body}</div>
                ) : (
                  <Link href={p.state === "updated" ? `/learn/${m.id}/${p.updated[0].slug}?refresher=1` : `/learn/${m.id}`} className={cn(card, "card-link transition-shadow hover:shadow-[var(--shadow-lift)]")} data-guide={i === 0 ? "learn.module" : undefined}>
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
