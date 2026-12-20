"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setStage } from "@/app/(app)/projects/actions";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { phases, phaseLabel, type Phase } from "@/lib/projects/steps";
import { cn } from "@/lib/utils";

const installationTip = "Starts by itself once everything on order has arrived";

/**
 * The project's six steps, and the way to change them. Done steps carry a tick and the current one is filled.
 * Clicking a step asks to move the project there, in a small box beside it. Installation is never chosen by hand:
 * it starts by itself once everything on order has arrived, so clicking it explains that and offers Deliveries.
 * Every step is a button, so the bar works the same from the keyboard.
 */
export function StageSteps({ projectId, phase, className }: { projectId: string; phase: Phase; className?: string }) {
  const router = useRouter();
  const [shown, setShown] = useState(phase);
  const [open, setOpen] = useState<Phase | null>(null);
  const [pending, start] = useTransition();
  const at = phases.findIndex((p) => p.key === shown);
  const deliveries = `/projects/${projectId}/receiving`;

  const move = (next: Phase) => {
    const previous = shown;
    setOpen(null);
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

  const body = (key: Phase) => {
    const close = (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(null)}>
        Close
      </Button>
    );
    const openDeliveries = (
      <Link href={deliveries} onClick={() => setOpen(null)} className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-[13px] font-medium text-background hover:opacity-90">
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
          <PopoverDescription>Click another step to move it.</PopoverDescription>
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
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(null)}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={() => move(key)}>
            Move to {phaseLabel(key)}
          </Button>
        </div>
      </>
    );
  };

  return (
    <ol aria-label="Project stage" aria-busy={pending || undefined} className={cn("grid min-w-0 grid-cols-3 gap-1.5 sm:grid-cols-6", className)}>
      {phases.map((p, i) => {
        const done = i < at;
        const now = i === at;
        const look = cn(
          "flex h-10 w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-11",
          now && "bg-foreground font-semibold text-background shadow-[var(--shadow-soft)]",
          done && "bg-sage/12 text-foreground hover:bg-sage/20",
          !now && !done && "text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground hover:ring-foreground/25",
        );
        const inner = (
          <>
            {done ? <Check aria-hidden className="size-3.5 shrink-0 text-sage" strokeWidth={2.4} /> : null}
            <span className="truncate">{p.label}</span>
            <span className="sr-only">{now ? ", current stage" : done ? ", done" : ", still to come"}</span>
          </>
        );
        const trigger = <PopoverTrigger aria-current={now ? "step" : undefined} aria-haspopup="dialog" className={look} />;
        return (
          <li key={p.key} className="min-w-0">
            <Popover open={open === p.key} onOpenChange={(next) => setOpen(next ? p.key : null)}>
              {p.key === "installation" ? (
                <Tooltip>
                  <TooltipTrigger render={trigger}>{inner}</TooltipTrigger>
                  <TooltipContent>{installationTip}</TooltipContent>
                </Tooltip>
              ) : (
                <PopoverTrigger aria-current={now ? "step" : undefined} aria-haspopup="dialog" className={look}>
                  {inner}
                </PopoverTrigger>
              )}
              <PopoverContent side="bottom" align="center" className="w-72 gap-2 p-3 text-[13px] leading-snug">
                {body(p.key)}
              </PopoverContent>
            </Popover>
          </li>
        );
      })}
    </ol>
  );
}
