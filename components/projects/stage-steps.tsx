"use client";

import { Check, ChevronDown, Shuffle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setStage } from "@/app/(app)/projects/actions";
import { smallAction } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { phases, phaseLabel, type Phase } from "@/lib/projects/steps";
import { cn } from "@/lib/utils";

const installationTip = "Starts by itself once everything on order has arrived";

/**
 * The project's six steps, and the two ways to change them. "Project Stage" names the bar on the left and Change
 * on the right opens a short menu of the six steps with the current one ticked. Clicking a step on the bar works
 * too. Either way a small box asks before the project moves. Done steps carry a sage tick and the current one is
 * filled. Installation is never chosen by hand: it starts by itself once everything on order has arrived, so
 * choosing it explains that and offers Deliveries. Every step is a button, so the bar works from the keyboard.
 */
export function StageSteps({ projectId, phase, className }: { projectId: string; phase: Phase; className?: string }) {
  const router = useRouter();
  const [shown, setShown] = useState(phase);
  const [open, setOpen] = useState<Phase | null>(null);
  const [menu, setMenu] = useState(false);
  const [pick, setPick] = useState<Phase | null>(null);
  const [pending, start] = useTransition();
  const at = phases.findIndex((p) => p.key === shown);
  const deliveries = `/projects/${projectId}/receiving`;

  const closeAll = () => {
    setOpen(null);
    setMenu(false);
    setPick(null);
  };

  const move = (next: Phase) => {
    const previous = shown;
    closeAll();
    setShown(next);
    start(async () => {
      const result = await setStage(projectId, next).catch(() => null);
      if (!result?.ok) {
        setShown(previous);
        toast.error(result && "formError" in result && result.formError ? result.formError : "The stage could not be changed. Try again.");
        return;
      }
      toast.success(`Moved to ${phaseLabel(next)}`);
      router.refresh();
    });
  };

  // What the small box says for a step, from the bar or from the Change menu. `back` returns to the menu's list.
  const body = (key: Phase, back?: () => void) => {
    const close = (
      <Button type="button" size="sm" variant="ghost" onClick={back ?? closeAll}>
        {back ? "Back" : "Close"}
      </Button>
    );
    const openDeliveries = (
      <Link href={deliveries} onClick={closeAll} className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-[13px] font-medium text-background hover:opacity-90">
        Open Deliveries
      </Link>
    );
    if (key === "installation") {
      return (
        <>
          <PopoverTitle>Installation Starts by Itself</PopoverTitle>
          <PopoverDescription>It begins once everything on order has arrived. Check what is still to come in Deliveries.</PopoverDescription>
          <div className="flex justify-end gap-2">
            {close}
            {openDeliveries}
          </div>
        </>
      );
    }
    if (key === shown) {
      return (
        <>
          <PopoverTitle>The Project Is at {phaseLabel(key)}</PopoverTitle>
          <PopoverDescription>Choose another step to move it.</PopoverDescription>
          <div className="flex justify-end">{close}</div>
        </>
      );
    }
    if (key === "ordering" && shown === "installation") {
      return (
        <>
          <PopoverTitle>Everything Has Arrived</PopoverTitle>
          <PopoverDescription>Installation started by itself because everything on order has arrived. It goes back to Ordering when more is ordered.</PopoverDescription>
          <div className="flex justify-end gap-2">
            {close}
            {openDeliveries}
          </div>
        </>
      );
    }
    return (
      <>
        <PopoverTitle>Move the Project to {phaseLabel(key)}?</PopoverTitle>
        <PopoverDescription>The stage also moves on by itself as the work is done.</PopoverDescription>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={back ?? closeAll}>
            {back ? "Back" : "Cancel"}
          </Button>
          <Button type="button" size="sm" onClick={() => move(key)}>
            Move to {phaseLabel(key)}
          </Button>
        </div>
      </>
    );
  };

  const tipFor = (key: Phase, now: boolean) => (key === "installation" ? installationTip : now ? `The project is at ${phaseLabel(key)}` : `Move the project to ${phaseLabel(key)}`);

  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <p id="project-stage-label" className="order-1 shrink-0 text-[13px] font-semibold text-foreground" data-guide="project.stage-label">
        Project Stage
      </p>
      <ol aria-labelledby="project-stage-label" aria-busy={pending || undefined} className="order-3 grid min-w-0 basis-full grid-cols-3 gap-1.5 sm:grid-cols-6 lg:order-2 lg:flex-1 lg:basis-0">
        {phases.map((p, i) => {
          const done = i < at;
          const now = i === at;
          const look = cn(
            "flex h-10 w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-11",
            now && "bg-foreground font-semibold text-background shadow-[var(--shadow-soft)] hover:opacity-90",
            done && "bg-sage/12 text-foreground hover:bg-sage/22",
            !now && !done && "text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground hover:ring-foreground/25",
          );
          return (
            <li key={p.key} className="min-w-0">
              <Popover open={open === p.key} onOpenChange={(next) => setOpen(next ? p.key : null)}>
                <Tooltip>
                  <TooltipTrigger render={<PopoverTrigger aria-current={now ? "step" : undefined} aria-haspopup="dialog" className={look} />}>
                    {done ? <Check aria-hidden className="size-3.5 shrink-0 text-sage" strokeWidth={2.6} /> : null}
                    <span className="truncate">{p.label}</span>
                    <span className="sr-only">{now ? ", current stage" : done ? ", done" : ", still to come"}</span>
                  </TooltipTrigger>
                  <TooltipContent>{tipFor(p.key, now)}</TooltipContent>
                </Tooltip>
                <PopoverContent side="bottom" align="center" className="w-72 gap-2 p-3 text-[13px] leading-snug">
                  {body(p.key)}
                </PopoverContent>
              </Popover>
            </li>
          );
        })}
      </ol>
      <Popover
        open={menu}
        onOpenChange={(next) => {
          setMenu(next);
          if (!next) setPick(null);
        }}
      >
        <PopoverTrigger data-guide="project.stage-change" aria-haspopup="dialog" className={cn(smallAction, "order-2 ml-auto lg:order-3 lg:ml-0")}>
          <Shuffle aria-hidden />
          Change
          <ChevronDown aria-hidden />
        </PopoverTrigger>
        <PopoverContent side="bottom" align="end" className="w-64 gap-2 p-2 text-[13px] leading-snug">
          {pick ? (
            <div className="grid gap-2 p-1">{body(pick, () => setPick(null))}</div>
          ) : (
            <>
              <PopoverTitle className="px-2 pt-1 text-[12.5px] text-muted-foreground">Change the Project Stage</PopoverTitle>
              <ul className="grid">
                {phases.map((p, i) => {
                  const now = i === at;
                  return (
                    <li key={p.key}>
                      <button type="button" onClick={() => setPick(p.key)} aria-current={now ? "step" : undefined} className={cn("flex h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-muted", now && "font-semibold")}>
                        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
                          {now ? <Check className="size-4 text-foreground" strokeWidth={2.4} /> : i < at ? <Check className="size-3.5 text-sage" strokeWidth={2.4} /> : null}
                        </span>
                        <span className="flex-1">{p.label}</span>
                        {now ? <span className="text-[12px] font-normal text-muted-foreground">Now</span> : p.key === "installation" ? <span className="text-[12px] text-muted-foreground">By Itself</span> : null}
                        <span className="sr-only">{now ? ", current stage" : i < at ? ", done" : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
