import Link from "next/link";
import { formatDate } from "@/lib/format";
import { projectPlanning } from "@/lib/planning/server";
import { accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { brisbaneDate } from "@/lib/weekly/week";

const installWords = { milestone: "Installation", event: "Install day", target: "Target completion" } as const;

/**
 * The project's schedule in a line: On Track or At Risk with the main reason, and the next three deadlines. Quiet
 * text, with the one accent colour kept for At Risk. A problem reading it never stops the overview from showing.
 */
export async function PlanningStatus({ studioId, projectId, className }: { studioId: string; projectId: string; className?: string }) {
  const today = brisbaneDate(new Date());
  const plan = await projectPlanning(studioId, projectId, today).catch((error) => {
    console.error("Project schedule status failed", error instanceof Error ? error.message : error);
    return null;
  });
  if (!plan) return null;
  const { status, install } = plan;
  const base = `/projects/${projectId}`;
  return (
    <section aria-label="Schedule" data-guide="planning.status" className={cn("rise grid gap-2 rounded-2xl bg-card px-6 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8", className)}>
      <p data-guide="planning.at-risk" className="text-[15px] leading-relaxed">
        <span className={cn("font-semibold", status.state === "at_risk" ? accentText.clay : "text-foreground")}>{status.label}</span>
        {status.reason ? <span className="text-foreground/85">. {status.reason}.</span> : null}
        {install ? (
          <span className="text-muted-foreground">
            {" "}
            {installWords[install.source]} {formatDate(install.date)}.
          </span>
        ) : null}
      </p>
      {status.next.length ? (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
          <span className="text-muted-foreground">Next Deadlines</span>
          <ol aria-label="Next deadlines" className="flex flex-wrap gap-x-6 gap-y-1">
            {status.next.map((d) => (
              <li key={d.key}>
                <span className="font-medium">{formatDate(d.date)}</span> <span className="text-foreground/80">{d.label}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <p className="flex flex-wrap gap-x-5 text-sm">
        <Link href={`${base}/tasks?view=timeline`} className="inline-flex min-h-11 items-center underline underline-offset-4 pointer-fine:min-h-0">
          Open the Timeline
        </Link>
        {plan.orderBys.length ? (
          <Link href={`${base}/tasks#order-by`} className="inline-flex min-h-11 items-center underline underline-offset-4 pointer-fine:min-h-0">
            Order By Dates
          </Link>
        ) : null}
      </p>
    </section>
  );
}
