"use client";

import { House, MapPin, PencilRuler, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { createBlankPlan, deletePlan, restorePlanVersion, retryPlanExtraction } from "@/app/(app)/projects/plan-actions";
import { FormError } from "@/components/form/field";
import { ListingImport } from "@/components/listings/listing-import";
import type { ImportLead } from "@/lib/listings/one-click";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { PlanUpload } from "./plan-upload";

export { checkPlanFile } from "./plan-upload";

const failure = "That did not work. Check your connection and try again.";

type PlanMethod = "listing" | "upload" | "draw";
type Tile = { id: PlanMethod; title: string; line: string; icon: typeof Upload };

/**
 * Add a Floor Plan: three large tiles, Import From the Listing (with the project's address), Upload a Plan and Draw It
 * Yourself, and the chosen one's panel below. Arrow keys move between the tiles, the same as tabs.
 */
export function NewPlan({ projectId, rooms = [], listings = false, domain = false, lead, large = false }: { projectId: string; rooms?: { id: string; name: string }[]; listings?: boolean; domain?: boolean; lead?: ImportLead; large?: boolean }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const address = lead?.siteAddress ?? null;
  const tiles: Tile[] = [
    ...(listings ? [{ id: "listing" as const, title: "Import From the Listing", line: address ? address : "Add the home's address, then bring in its plan and photos.", icon: House }] : []),
    { id: "upload", title: "Upload a Plan", line: "A PDF or photo of the plan, redrawn for you to check.", icon: Upload },
    { id: "draw", title: "Draw It Yourself", line: "Start from your rooms and draw the walls.", icon: PencilRuler },
  ];
  const [mode, setMode] = useState<PlanMethod>(listings && address ? "listing" : "upload");
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>;
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = (tiles.findIndex((t) => t.id === mode) + keys[e.key] + tiles.length) % tiles.length;
    setMode(tiles[next].id);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };

  return (
    <div className="grid gap-5">
      <div ref={list} role="tablist" aria-label="How to add the plan" data-guide="project.method-tiles" onKeyDown={onKey} className={cn("grid gap-3", tiles.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {tiles.map((t) => {
          const on = t.id === mode;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${id}-${t.id}-tab`}
              aria-selected={on}
              aria-controls={`${id}-panel`}
              aria-labelledby={`${id}-${t.id}-title`}
              aria-describedby={`${id}-${t.id}-line`}
              tabIndex={on ? 0 : -1}
              onClick={() => setMode(t.id)}
              className={cn(
                "group grid cursor-pointer content-start gap-3 rounded-2xl p-4 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:p-5",
                large ? "min-h-40" : "min-h-32",
                on ? "bg-card shadow-[var(--shadow-soft)] ring-2 ring-foreground" : "bg-card/60 ring-1 ring-foreground/12 hover:bg-card hover:ring-foreground/30",
              )}
            >
              <span aria-hidden className={cn("flex size-11 items-center justify-center rounded-xl transition-colors", on ? "bg-foreground text-background" : "bg-muted text-foreground/75 group-hover:text-foreground")}>
                <Icon className="size-5" strokeWidth={1.6} />
              </span>
              <span className="grid gap-1">
                <span id={`${id}-${t.id}-title`} className="text-base font-semibold leading-tight text-foreground">
                  {t.title}
                </span>
                <span id={`${id}-${t.id}-line`} className="flex items-start gap-1.5 text-[13px] leading-snug text-muted-foreground">
                  {t.id === "listing" && address ? <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0" /> : null}
                  <span className="line-clamp-2">{t.line}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${mode}-tab`} className="min-w-0">
        {mode === "listing" ? (
          <ListingImport projectId={projectId} rooms={rooms} domain={domain} lead={lead} start={<p className="text-sm text-muted-foreground">The floor plan is read and redrawn here. The photos go to Site Photos, sorted by room.</p>} />
        ) : mode === "upload" ? (
          <PlanUpload projectId={projectId} />
        ) : (
          <DrawPlan projectId={projectId} roomCount={rooms.length} />
        )}
      </div>
    </div>
  );
}

function DrawPlan({ projectId, roomCount }: { projectId: string; roomCount: number }) {
  const router = useRouter();
  const nameId = useId();
  const [name, setName] = useState("Ground Floor");
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const problem = name.trim().length < 2 ? "Give the plan a name, like Ground Floor" : null;
    setNameError(problem);
    if (problem) return;
    setBusy(true);
    const result = await createBlankPlan(projectId, name.trim()).catch(() => null);
    setBusy(false);
    if (!result) return setFormError(failure);
    if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the plan name and try again.");
    router.push(`/projects/${projectId}/plans/${result.planId}`);
    router.refresh();
  }
  return (
    <form onSubmit={start} noValidate aria-label="Draw a floor plan" className="grid gap-3">
      <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
        {roomCount ? `Your ${roomCount === 1 ? "room is" : `${roomCount} rooms are`} laid out as boxes at their recorded sizes. Drag them into place and draw the walls around them.` : "Start with a blank page, then draw the walls and add room labels."}
      </p>
      <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,20rem)_auto] sm:items-start">
        <div className="grid gap-1">
          <Label htmlFor={nameId}>Plan Name</Label>
          <Input id={nameId} value={name} maxLength={80} className="bg-card" aria-invalid={nameError ? true : undefined} aria-describedby={`${nameId}-msg`} onChange={(e) => setName(e.target.value)} />
          <p id={`${nameId}-msg`} role={nameError ? "alert" : undefined} className="min-h-5 text-[13px] font-medium text-destructive">
            {nameError ?? ""}
          </p>
        </div>
        <div className="sm:pt-6">
          <Button type="submit" disabled={busy} className="h-11 px-6 text-[15px]">
            {busy ? "Starting" : "Start Drawing"}
          </Button>
        </div>
      </div>
      <FormError message={formError} />
    </form>
  );
}

// Refreshes the page every few seconds while the plan is being read.
export function PlanWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function PlanRetry({ projectId, planId }: { projectId: string; planId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await retryPlanExtraction(projectId, planId).catch(() => null);
        if (!result?.ok) toast.error("Could not start again. Try once more.");
        router.refresh();
        setPending(false);
      }}
    >
      {pending ? "Starting" : "Try Again"}
    </Button>
  );
}

export function DeletePlan({ projectId, planId }: { projectId: string; planId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="text-sm underline underline-offset-4" onClick={() => setConfirming(true)}>
        Delete This Plan
      </button>
    );
  }
  return (
    <span className="flex items-center gap-5 text-sm">
      <button
        type="button"
        className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 pointer-coarse:h-11 dark:text-[#1c1a18]"
        onClick={async () => {
          const result = await deletePlan(projectId, planId).catch(() => null);
          if (!result?.ok) return void toast.error("The plan could not be deleted. Try again.");
          toast.success("Plan deleted");
          router.push(`/projects/${projectId}/plans`);
          router.refresh();
        }}
      >
        Confirm Delete
      </button>
      <button type="button" className="underline underline-offset-4" onClick={() => setConfirming(false)}>
        Keep
      </button>
    </span>
  );
}

export function PlanVersions({ projectId, planId, versions }: { projectId: string; planId: string; versions: { id: string; label: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <ul aria-label="Earlier versions" className="divide-y divide-border/70">
      {versions.map((v) => (
        <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-2.5 text-sm">
          <span>Saved {v.label}</span>
          <button
            type="button"
            className="text-sm underline underline-offset-4 disabled:text-muted-foreground"
            disabled={busy !== null}
            onClick={async () => {
              setBusy(v.id);
              const result = await restorePlanVersion(projectId, planId, v.id).catch(() => null);
              setBusy(null);
              if (!result?.ok) return void toast.error(result?.formError ?? "That version could not be restored. Try again.");
              toast.success("Version restored");
              // A new address remounts the editor with the restored drawing. A save never does, so work in progress is kept.
              router.replace(`?restored=${Date.now()}`, { scroll: false });
              router.refresh();
            }}
          >
            {busy === v.id ? "Restoring" : "Restore This Version"}
          </button>
        </li>
      ))}
    </ul>
  );
}
