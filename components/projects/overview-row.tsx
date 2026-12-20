import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The Overview's row in the project menu: "Next Step:" with the step's title and its button on the left, and the
 * Activity button on the right. Drawn on the server with the page, so it is never blank.
 */
export function OverviewMenuRow({ step, activity }: { step: { title: string; action: string; href: string } | null; activity: ReactNode }) {
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
      {step ? (
        <>
          <p className="min-w-0 text-[15px]">
            <span className="text-muted-foreground">Next Step: </span>
            <span className="font-medium text-foreground">{step.title}</span>
          </p>
          <Link href={step.href} scroll={false} data-guide="project.menu-next" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-foreground px-3.5 text-[14px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-10">
            {step.action}
            <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
          </Link>
        </>
      ) : (
        <p className="inline-flex items-center gap-1.5 text-[15px] text-muted-foreground">
          Next Step:
          <span className="inline-flex items-center gap-1 font-medium text-sage">
            <Check aria-hidden className="size-4" strokeWidth={2.4} />
            You Are Up to Date
          </span>
        </p>
      )}
      <div className="ml-auto">{activity}</div>
    </div>
  );
}
