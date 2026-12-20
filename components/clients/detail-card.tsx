import { KeyRound, Palette, Presentation, ScrollText, ShoppingCart, Wrench, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { phaseFor, phaseLabel, type Phase } from "@/lib/projects/steps";
import { accentText, phaseAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

// The pieces the Clients list's open row and the client page share: one card style with a 14px heading and an
// optional one line intro, small outlined buttons, quiet icon buttons and a project's step as coloured text.
// No hooks, so server pages use them too.

/** A small outlined button look, for links and buttons alike: the shared project workspace style. */
export const smallButton = (className?: string) => cn(smallAction, className);

/** The same size, filled, for the one main action in a header, such as New Project. */
export const smallPrimaryButton = (className?: string) => cn(smallPrimary, className);

/** A quiet square icon button, such as Copy or Call. */
export const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11";

export function DetailCard({ title, intro, action, children, className, id }: { title: string; intro?: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} aria-label={title} className={cn("flex h-full min-w-0 scroll-mt-24 flex-col rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06] sm:p-5", className)}>
      <header className="mb-3 flex min-h-8 items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-sans text-sm font-medium text-foreground">{title}</h2>
          {intro ? <p className="mt-0.5 truncate text-[13px] text-muted-foreground" title={intro}>{intro}</p> : null}
        </div>
        {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
      </header>
      <div className="flex min-w-0 flex-1 flex-col text-sm">{children}</div>
    </section>
  );
}

// One icon for each of the six steps, so a project's step reads as a status and not as a link.
const phaseIcons: Record<Phase, LucideIcon> = {
  brief: ScrollText,
  design: Palette,
  presentation: Presentation,
  ordering: ShoppingCart,
  installation: Wrench,
  handover: KeyRound,
};

/** A project's step as coloured text with its icon, such as Design. Arrived moves Ordering on to Installation. */
export function StageText({ stage, arrived = false, className }: { stage: string; arrived?: boolean; className?: string }) {
  const phase = phaseFor(stage, arrived);
  const Icon = phaseIcons[phase];
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 font-medium", accentText[phaseAccent[phase] ?? "slate"], className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
      <span className="truncate">{phaseLabel(phase)}</span>
    </span>
  );
}
