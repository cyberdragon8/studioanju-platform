"use client";

import { ArrowRight, Check, CircleDashed, FileText, Images, Info, LayoutTemplate, ListChecks, Receipt, Ruler, UserCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { dismissSetupChecklist } from "@/app/(app)/projects/setup-actions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ChecklistItem } from "@/lib/setup/wizard";
import { cn } from "@/lib/utils";

const icons: Record<string, LucideIcon> = { brief: FileText, rooms: Ruler, plans: LayoutTemplate, inspiration: Images, portal: UserCheck, deposit: Receipt };

// Why each step matters, in one sentence, for its tooltip.
const why: Record<string, string> = {
  brief: "Every scheme and selection follows the brief, so it comes first.",
  rooms: "Room sizes let schemes, plans and the fit check work.",
  plans: "A floor plan shows where each piece goes and that it fits.",
  inspiration: "Pictures of the look the client loves guide every choice.",
  portal: "The client can see the project, approve and pay in one place.",
  deposit: "A deposit confirms the job before design time is spent.",
};

// A short verb for each step's button.
const verb: Record<string, string> = { brief: "Write Brief", rooms: "Measure Rooms", plans: "Upload Plan", inspiration: "Add Inspiration", portal: "Invite Client", deposit: "Raise Deposit" };

// Short names for the strip. The full name is read out.
const short: Record<string, string> = { brief: "Brief", rooms: "Rooms", plans: "Plans", inspiration: "Inspiration", portal: "Portal", deposit: "Deposit" };

/**
 * The Setup Checklist on a project's overview, as one slim strip: "Setup 2 of 6" and six small steps, each ticked
 * or with a link to do it. It ticks itself from the project's own records. Once every step is done it folds away
 * behind Show Setup. Hide puts it away for this project.
 */
export function SetupStrip({ projectId, items, done }: { projectId: string; items: ChecklistItem[]; done: number }) {
  const router = useRouter();
  const allDone = done === items.length;
  const [open, setOpen] = useState(!allDone);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  if (!open) {
    return (
      <p className="rise text-sm">
        <span className="inline-flex items-center gap-1 font-medium text-sage">
          <Check aria-hidden className="size-4" strokeWidth={2.4} />
          Setup done
        </span>{" "}
        <button type="button" onClick={() => setOpen(true)} className="ml-2 inline-flex h-8 cursor-pointer items-center rounded-md bg-card px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/15 hover:bg-muted">
          Show Setup
        </button>
      </p>
    );
  }

  const hide = async () => {
    setBusy(true);
    const result = await dismissSetupChecklist(projectId).catch(() => null);
    setBusy(false);
    if (!result?.ok) return toast.error("The checklist could not be hidden. Try again.");
    setHidden(true);
    router.refresh();
  };

  return (
    <section aria-label={`Setup Checklist, ${done} of ${items.length} done`} data-guide="wizard.checklist.card" className="rise rounded-2xl bg-card px-4 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-5">
      <div className="mb-3 flex items-center gap-3">
        <ListChecks aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
        <p className="shrink-0 text-[15px]">
          <span className="font-semibold">Setup</span>{" "}
          <span className="text-muted-foreground">
            {done} of {items.length}
          </span>
        </p>
        <span aria-hidden className="h-1.5 w-32 shrink-0 overflow-hidden rounded-full bg-muted sm:w-48">
          <span className="block h-full rounded-full bg-sage" style={{ width: `${(done / items.length) * 100}%` }} />
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground max-md:hidden" title="Six things every project needs before design starts. Each ticks itself as you go.">
          Six things every project needs before design starts.
        </p>
        <button type="button" disabled={busy} onClick={allDone ? () => setOpen(false) : hide} className="ml-auto shrink-0 cursor-pointer text-[13px] text-muted-foreground hover:text-foreground disabled:opacity-60">
          {busy ? "Hiding" : "Hide"}
        </button>
      </div>
      {/* Tiles are never under 11rem and never more than three across, so six go 3 by 2, then 2 by 3, and nothing is cut off. */}
      <ul aria-label="Setup checklist" className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(max(11rem,calc((100%_-_1rem)/3)),1fr))]">
        {items.map((item) => {
          const Icon = icons[item.key] ?? CircleDashed;
          const name = short[item.key] ?? item.label;
          return (
            <li key={item.key} className={cn("flex min-h-[4.5rem] min-w-0 items-center gap-3 rounded-xl px-3 py-2.5", item.done ? "bg-sage/10" : "bg-background/60 ring-1 ring-inset ring-border")}>
              <span aria-hidden className={cn("relative flex size-9 shrink-0 items-center justify-center rounded-lg", item.done ? "bg-sage/15 text-sage" : "bg-muted text-muted-foreground")}>
                <Icon className="size-4" strokeWidth={1.7} />
                {item.done ? (
                  <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-sage text-card ring-2 ring-card">
                    <Check className="size-2.5" strokeWidth={3} />
                  </span>
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="flex items-center gap-1 text-[13.5px] font-medium leading-tight">
                  <span aria-hidden className="whitespace-nowrap">{name}</span>
                  <span className="sr-only">
                    {item.label}
                    {item.done ? ", done" : ", not done yet"}
                  </span>
                  {why[item.key] ? (
                    <Tooltip>
                      <TooltipTrigger aria-label={`Why ${name} matters`} className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground">
                        <Info aria-hidden className="size-3" strokeWidth={1.8} />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">{why[item.key]}</TooltipContent>
                    </Tooltip>
                  ) : null}
                </span>
                {item.done ? (
                  <span className="inline-flex h-7 items-center text-[12.5px] font-medium text-sage">Done</span>
                ) : (
                  <Link href={item.href} aria-label={item.action} className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md bg-card px-2.5 text-[12.5px] font-medium text-foreground ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-9">
                    {verb[item.key] ?? item.action}
                    <ArrowRight aria-hidden className="size-3 text-muted-foreground" strokeWidth={2} />
                  </Link>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
