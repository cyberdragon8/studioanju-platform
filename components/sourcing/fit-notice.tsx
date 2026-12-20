import Link from "next/link";
import { Pill } from "@/components/ui/panel";
import { projectSchedule } from "@/lib/projects/workspace";
import { summariseFit } from "@/lib/sourcing/fit";
import { loadFitChecker } from "@/lib/sourcing/queries";

/**
 * A warning for the studio when selected products are tight or will not fit through an opening on the way in.
 * Shown where selections are about to be put in front of a client. Never rendered on the client's side.
 */
export async function FitNotice({ studioId, projectId }: { studioId: string; projectId: string }) {
  const [schedule, checker] = await Promise.all([projectSchedule(studioId, projectId), loadFitChecker(studioId, projectId)]);
  if (!checker.recorded) return null;
  const rows = schedule.rooms.flatMap((room) =>
    room.slots.flatMap((slot) => {
      const chosen = slot.options.find((o) => o.selected);
      return chosen ? [{ name: chosen.productName, room: room.name, result: checker.check(room.id, chosen) }] : [];
    }),
  );
  const summary = summariseFit(rows.map((r) => r.result));
  if (!summary.willNotFit && !summary.tight) return null;
  const flagged = rows.filter((r) => r.result.status === "will_not_fit" || r.result.status === "tight");
  return (
    <section aria-label="Fit check warning" className="rise mt-6 rounded-2xl bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-destructive/25 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base">Check These Will Fit Before Presenting</h2>
        {summary.willNotFit ? <Pill tone="warn">{summary.willNotFit} Will Not Fit</Pill> : null}
        {summary.tight ? <Pill tone="ochre">{summary.tight} Tight</Pill> : null}
      </div>
      <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
        {flagged.slice(0, 6).map((r, i) => (
          <li key={i}>
            <span className="font-medium text-foreground">{r.name}</span> in {r.room}: {r.result.status === "will_not_fit" ? "will not fit through" : "tight at"} {r.result.limiting?.label}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        Only your studio sees this.{" "}
        <Link href={`/projects/${projectId}/fit`} className="underline underline-offset-4">
          Open Fit Check
        </Link>
      </p>
    </section>
  );
}
