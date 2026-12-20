import { ArrowRight, Camera, Check, Images, ListChecks, Sofa, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { RoomJourney } from "@/lib/projects/room-journey";
import { cn } from "@/lib/utils";

const stepIcons: Record<string, LucideIcon> = { inspiration: Images, schemes: Sofa, choose: ListChecks, render: Camera };

/**
 * One room's way from ideas to a render, as four equal chips: Inspiration, Schemes, Choose and Render. Every chip
 * opens that step for the room, done or not. Done steps are sage with a tick, the next one is clay with a small
 * Next marker, and later ones are quiet. `big` adds one large button for the next step under the chips, for a page
 * that cannot go on until it is done (such as Renders for a room with nothing chosen).
 */
export function RoomJourneyStrip({ journey, big, showName = true, className }: { journey: RoomJourney; big?: boolean; showName?: boolean; className?: string }) {
  return (
    <div data-guide="project.room-journey" className={cn("grid gap-3", className)}>
      <div className={cn("grid items-center gap-x-4 gap-y-2", showName && "sm:grid-cols-[11rem_minmax(0,1fr)]")}>
        {showName ? <p className="truncate text-sm font-semibold">{journey.roomName}</p> : null}
        <ol aria-label={`Steps for the ${journey.roomName}`} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:max-w-xl">
          {journey.steps.map((step) => {
            const isNext = journey.next?.key === step.key;
            const Icon = stepIcons[step.key] ?? Check;
            return (
              <li key={step.key} className="min-w-0">
                <Link
                  href={step.pageHref}
                  aria-current={isNext ? "step" : undefined}
                  className={cn(
                    "flex h-9 min-w-0 items-center gap-1.5 rounded-lg px-2 text-[12.5px] transition-colors pointer-coarse:h-10",
                    step.done && "bg-sage/12 text-foreground hover:bg-sage/20",
                    isNext && "bg-clay/10 font-semibold text-foreground ring-1 ring-inset ring-clay/40 hover:bg-clay/15",
                    !step.done && !isNext && "text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground",
                  )}
                >
                  {step.done ? <Check aria-hidden className="size-3.5 shrink-0 text-sage" strokeWidth={2.6} /> : <Icon aria-hidden className={cn("size-3.5 shrink-0", isNext ? "text-clay" : "")} strokeWidth={1.8} />}
                  <span className="whitespace-nowrap">{step.label}</span>
                  {isNext ? <span className="ml-auto shrink-0 text-[11px] font-medium text-clay max-[420px]:hidden">Next</span> : null}
                  <span className="sr-only">{step.done ? ", done" : isNext ? ", next" : ", still to come"}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
      {big && journey.next ? (
        <div>
          <Link href={journey.next.href} className="inline-flex h-12 items-center gap-2 rounded-lg bg-foreground px-6 text-[15px] font-medium text-background transition-opacity hover:opacity-90">
            Next: {journey.next.action}
            <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
