import Link from "next/link";
import { cn } from "@/lib/utils";
import { phaseFor, phaseLabel } from "@/lib/projects/steps";
import { accentSolid, phaseAccent } from "@/lib/ui/accents";
import { formatMoney } from "@/lib/pricing/money";

export type ProjectCardData = { id: string; name: string; clientName: string | null; stage: string; budgetCents: number | null; rooms: number; cover: string | null; updated?: string; /** Everything on order has arrived, so a project in Ordering shows as Installation. */ arrived?: boolean };

/** A project as a picture card: its latest render or inspiration image, the stage, and the key facts. */
export function ProjectCard({ p }: { p: ProjectCardData }) {
  const phase = phaseFor(p.stage, p.arrived);
  return (
    <Link href={`/projects/${p.id}`} className="card-link group block h-full overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="relative aspect-[4/3] bg-muted">
        {p.cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
          <img src={p.cover} alt="" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
        ) : (
          <div className="flex h-full items-end bg-[linear-gradient(135deg,#ebe7df,#d9d2c5)] p-6 dark:bg-[linear-gradient(135deg,#2a2724,#1f1d1b)]">
            <span className="font-heading text-6xl italic text-foreground/25">{p.name.slice(0, 1)}</span>
          </div>
        )}
        <span className={cn("absolute left-4 top-4 rounded-md px-3 py-1 text-xs font-medium shadow-sm", accentSolid[phaseAccent[phase] ?? "slate"])}>{phaseLabel(phase)}</span>
      </div>
      <div className="p-5">
        <p className="font-heading text-2xl leading-tight">{p.name}</p>
        <p className="mt-1 text-sm text-muted-foreground">{[p.clientName ?? "No client yet", `${p.rooms} ${p.rooms === 1 ? "room" : "rooms"}`, p.budgetCents != null ? `${formatMoney(p.budgetCents)} budget` : null].filter(Boolean).join(", ")}</p>
        {p.updated ? <p className="mt-3 text-xs text-muted-foreground">Updated {p.updated}</p> : null}
      </div>
    </Link>
  );
}
