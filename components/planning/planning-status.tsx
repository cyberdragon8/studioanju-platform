import { CalendarRange } from "lucide-react";
import Link from "next/link";
import { quietAction } from "@/components/projects/workspace/ui";
import { formatDate } from "@/lib/format";
import { projectPlanningOnce } from "@/lib/planning/server";
import { accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { brisbaneDate } from "@/lib/weekly/week";
import { safeError } from "@/lib/log/safe-error";

const installWords = { milestone: "Installation", event: "Install day", target: "Target completion" } as const;

/**
 * The project's schedule in one slim line under the stage bar: On Track or At Risk with the main reason, the
 * installation day and the next deadlines. Quiet text, with the one accent colour kept for At Risk. With no
 * installation day there is no line: that problem is listed in Needs Attention in the rail. A problem reading it
 * never stops the overview from showing.
 */
export async function PlanningStatus({ studioId, projectId, className }: { studioId: string; projectId: string; className?: string }) {
  const today = brisbaneDate(new Date());
  const plan = await projectPlanningOnce(studioId, projectId, today).catch((error) => {
    console.error("Project schedule status failed", safeError(error));
    return null;
  });
  if (!plan || plan.status.state === "no_date") return null;
  const { status, install } = plan;
  return (
    <section aria-label="Schedule" data-guide="planning.status" className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-sm", className)}>
      <p data-guide="planning.at-risk" className="min-w-0 leading-relaxed">
        <span className={cn("font-semibold", status.state === "at_risk" ? accentText.clay : "text-foreground")}>{status.label}</span>
        {status.reason ? <span className="text-foreground/85">. {status.reason}.</span> : null}
        {install ? (
          <span className="text-muted-foreground">
            {" "}
            {installWords[install.source]} {formatDate(install.date)}.
          </span>
        ) : null}
        {status.next.length ? (
          <span className="text-muted-foreground">
            {" "}
            Next: {status.next.map((d) => `${formatDate(d.date)} ${d.label}`).join(", ")}.
          </span>
        ) : null}
      </p>
      <Link href={`/projects/${projectId}/timeline`} className={quietAction}>
        <CalendarRange aria-hidden />
        Open Timeline
      </Link>
    </section>
  );
}
