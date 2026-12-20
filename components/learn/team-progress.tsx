import Link from "next/link";
import { modulesFor } from "@/content/learn/modules";
import { Panel } from "@/components/ui/panel";
import { roleLabels, type StudioRole } from "@/lib/auth/permissions";
import { formatTimestamp } from "@/lib/format";
import { byStep, moduleProgress, overallProgress, type ProgressRecord } from "@/lib/learn/progress";

type Person = { id: string; name: string; role: StudioRole; records: ProgressRecord[] };

/** How far each person in the studio team has come in Learn, for studio admins on the Team page. */
export function TeamLearnProgress({ people }: { people: Person[] }) {
  return (
    <Panel flush id="training" className="rise scroll-mt-24 overflow-hidden" title="Training Progress" description="How far each person has come in Learn. Updated means a lesson they finished has changed since." data-guide="team.learning">
      <ul aria-label="Training progress" className="divide-y divide-border/70">
        {people.map((p) => {
          const mods = modulesFor(p.role).filter((m) => !m.pendingCapture);
          const records = byStep(p.records);
          const overall = overallProgress(mods, records);
          const updated = mods.filter((m) => moduleProgress(m, records).state === "updated").length;
          const last = p.records.reduce<Date | null>((d, r) => {
            const at = new Date(r.completedAt);
            return !d || at > d ? at : d;
          }, null);
          return (
            <li key={p.id} className="grid gap-x-6 gap-y-2 px-6 py-4 sm:px-8 md:grid-cols-[minmax(0,1.6fr)_minmax(0,2fr)_minmax(0,1fr)] md:items-center">
              <p className="min-w-0">
                <span className="block font-medium">{p.name}</span>
                <span className="block text-sm text-muted-foreground">{roleLabels[p.role]}</span>
              </p>
              <div className="flex items-center gap-3 text-sm">
                <div aria-hidden className="h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-foreground/10">
                  <div className="h-full rounded-full bg-clay" style={{ width: `${Math.round(overall.fraction * 100)}%` }} />
                </div>
                <span className="shrink-0 tabular-nums">
                  {overall.modulesDone} of {overall.modules} lessons
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                {updated ? <span className="font-medium text-clay">{updated} Updated</span> : last ? `Last on ${formatTimestamp(last)}` : "Not started"}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-border/70 px-6 py-4 text-sm text-muted-foreground sm:px-8">
        Lessons live in{" "}
        <Link href="/learn" className="underline underline-offset-4">
          Learn
        </Link>
        .
      </p>
    </Panel>
  );
}
