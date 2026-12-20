"use client";

import { Camera, Check, Circle, Images, Loader2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createPhotoTour, placeFurnitureNow, readPlanAgain } from "@/app/(app)/projects/tour-actions";
import { FormError } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/panel";
import type { TourBuild, TourRoomStage } from "@/lib/db/schema/tours";
import { BUILD_STEP_LABEL, type CheckState, type ReadinessCheck } from "@/lib/tour/readiness";
import { cn } from "@/lib/utils";

const failure = "That did not work. Check your connection and try again.";
const stateWord: Record<CheckState, string> = { done: "Done", partial: "Part Done", todo: "Needed", working: "Working" };
const stateTone: Record<CheckState, "good" | "brand" | "neutral" | "ink"> = { done: "good", partial: "brand", todo: "neutral", working: "ink" };
const stepWord: Record<TourBuild["steps"][number]["state"], string> = { waiting: "Waiting", running: "Working", done: "Done", skipped: "Not Needed", failed: "Stopped" };
const stageWord: Record<TourRoomStage, string> = { queued: "Waiting Its Turn", preparing: "Setting Up the View", making: "Making the 360" };
const stageOrder: TourRoomStage[] = ["queued", "preparing", "making"];

// Refreshes the page every few seconds while the tour is being created.
export function TourWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export type BuildRoom = { key: string; name: string; stage: TourRoomStage | null; state: string };

export function BuildPanel({
  projectId,
  checks,
  create,
  photos,
  build,
  running,
  rooms,
}: {
  projectId: string;
  checks: ReadinessCheck[];
  create: { ready: boolean; label: string; note: string };
  photos: { rooms: number; ready: boolean; note: string };
  build: TourBuild | null;
  running: boolean;
  rooms: BuildRoom[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = checks.filter((c) => c.state === "done").length;

  const run = (mode: "plan" | "photos") =>
    start(async () => {
      setError(null);
      const result = await createPhotoTour(projectId, { mode }).catch(() => null);
      if (!result?.ok) return setError(result?.formError ?? failure);
      toast.success(mode === "photos" ? "Making each room from its site photos. About a minute per room." : "Creating the photo tour. You can leave this page.");
      router.refresh();
    });
  const place = () =>
    start(async () => {
      setError(null);
      const result = await placeFurnitureNow(projectId).catch(() => null);
      if (!result?.ok) return setError(result && "formError" in result && result.formError ? result.formError : failure);
      toast.success(result.placed === 1 ? "1 piece placed. Check it in the 3D view." : `${result.placed} pieces placed. Check them in the 3D view.`);
      router.refresh();
    });
  const readPlan = (planId: string) =>
    start(async () => {
      setError(null);
      const result = await readPlanAgain(projectId, planId).catch(() => null);
      if (!result?.ok) return setError(result && "formError" in result && result.formError ? result.formError : failure);
      toast.success("Reading the plan. This takes about a minute.");
      router.refresh();
    });

  return (
    <section aria-labelledby="build-tour" data-guide="tour.build" className="rise mb-6 rounded-3xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="build-tour" className="text-2xl leading-tight">
            Build Your Tour
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {done} of {checks.length} ready. Each check has a button to fix it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="lg" onClick={() => run("plan")} disabled={pending || running || !create.ready} data-guide="tour.create">
            {running || pending ? <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Wand2 aria-hidden />}
            {running ? "Creating the Photo Tour" : create.label}
          </Button>
          <Button type="button" size="lg" variant="outline" onClick={() => run("photos")} disabled={pending || running || !photos.ready} data-guide="tour.from-photos">
            <Images aria-hidden />
            Start From Site Photos
          </Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-x-6 gap-y-1 text-[13px] text-muted-foreground">
        <p>{create.note}</p>
        <p>
          {photos.note}{" "}
          {!photos.ready ? (
            <Link href={`/projects/${projectId}/photos`} className="font-medium text-foreground underline underline-offset-4">
              Add Site Photos
            </Link>
          ) : null}
        </p>
      </div>
      <FormError message={error} />

      <ol aria-label="What the tour needs" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {checks.map((check) => (
          <li key={check.key} data-guide={`tour.check-${check.key}`} className={cn("flex flex-col gap-2 rounded-2xl p-4 ring-1", check.state === "done" ? "bg-background/50 ring-foreground/[0.06]" : "bg-background ring-foreground/12")}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-sans text-[15px] font-semibold tracking-normal">{check.title}</h3>
              <Pill tone={stateTone[check.state]}>{stateWord[check.state]}</Pill>
            </div>
            <p className="text-sm font-medium">{check.summary}</p>
            {check.steps ? (
              <ul className="grid gap-1 text-[13px]">
                {check.steps.map((s) => (
                  <li key={s.label} className={cn("flex items-center gap-1.5", s.done ? "text-foreground" : "text-muted-foreground")}>
                    {s.done ? <Check aria-hidden className="size-3.5" strokeWidth={2.4} /> : <Circle aria-hidden className="size-3.5" strokeWidth={1.6} />}
                    {s.label}
                    <span className="sr-only">{s.done ? ", done" : ", not yet"}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-[13px] leading-snug text-muted-foreground">{check.detail}</p>
            {check.actions.length ? (
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                {check.actions.map((action, i) =>
                  action.kind === "link" ? (
                    <Link key={action.label} href={action.href} className={cn("inline-flex h-8 items-center rounded-lg px-3 text-[0.8rem] font-medium", i === 0 && check.state !== "done" ? "bg-foreground text-background hover:opacity-90" : "ring-1 ring-foreground/12 hover:ring-foreground/30")}>
                      {action.label}
                    </Link>
                  ) : action.kind === "read_plan" ? (
                    <Button key={action.label} type="button" size="sm" onClick={() => readPlan(action.planId)} disabled={pending}>
                      {action.label}
                    </Button>
                  ) : (
                    <Button key={action.label} type="button" size="sm" onClick={place} disabled={pending || running}>
                      {action.label}
                    </Button>
                  ),
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      {build ? <BuildTimeline build={build} running={running} rooms={rooms} /> : null}
    </section>
  );
}

// Where the latest Create the Photo Tour run is up to: each step, then each room being made.
function BuildTimeline({ build, running, rooms }: { build: TourBuild; running: boolean; rooms: BuildRoom[] }) {
  const busy = rooms.filter((r) => r.stage);
  return (
    <div data-guide="tour.timeline" className="mt-6 grid gap-4 rounded-2xl bg-background/60 p-4 ring-1 ring-foreground/[0.06] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div>
        <h3 className="font-sans text-[15px] font-semibold tracking-normal">{running ? "Creating the Photo Tour" : build.steps.some((s) => s.state === "failed") ? "The Last Run Stopped" : "The Last Run"}</h3>
        <p className="mb-3 text-[13px] text-muted-foreground">{build.mode === "photos" ? "Made from site photos." : "Made from the floor plan."} {running ? "This page updates by itself, and you can leave it." : ""}</p>
        <ol className="grid gap-2">
          {build.steps.map((step, i) => (
            <li key={step.key} className="flex items-start gap-3">
              <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ring-1", step.state === "done" ? "bg-foreground text-background ring-foreground" : step.state === "running" ? "ring-foreground" : "text-muted-foreground ring-foreground/20")}>
                {step.state === "done" ? <Check className="size-3.5" strokeWidth={2.6} /> : step.state === "running" ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {BUILD_STEP_LABEL[step.key]} <span className="font-normal text-muted-foreground">{stepWord[step.state]}</span>
                </p>
                {step.note ? <p className={cn("text-[13px]", step.state === "failed" ? "text-destructive" : "text-muted-foreground")}>{step.note}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <h3 className="mb-3 font-sans text-[15px] font-semibold tracking-normal">Each Room</h3>
        {busy.length ? (
          <ul className="grid gap-2.5">
            {busy.map((room) => {
              const at = stageOrder.indexOf(room.stage!);
              return (
                <li key={room.key} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <Camera aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
                      {room.name}
                    </span>
                    <span className="text-[13px] text-muted-foreground">{stageWord[room.stage!]}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1" aria-hidden>
                    {stageOrder.map((s, i) => (
                      <span key={s} className={cn("h-1.5 rounded-full", i < at ? "bg-foreground" : i === at ? "animate-pulse bg-foreground/60 motion-reduce:animate-none" : "bg-foreground/12")} />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">{running ? "Rooms appear here once the plan is ready." : "No rooms are being made right now."}</p>
        )}
      </div>
    </div>
  );
}
