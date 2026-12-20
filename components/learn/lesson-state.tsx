import { CircleCheck, CircleDashed, Circle, Clock, RefreshCw, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

// How far through a lesson or an area someone is, as coloured words with a small icon. Never a coloured dot.

export type LessonState = "new" | "started" | "done" | "updated" | "soon";

export const lessonStateMeta: Record<LessonState, { label: string; icon: LucideIcon; className: string }> = {
  new: { label: "Not Started", icon: Circle, className: "text-muted-foreground" },
  started: { label: "In Progress", icon: CircleDashed, className: "text-foreground" },
  done: { label: "Done", icon: CircleCheck, className: "text-[var(--success)]" },
  updated: { label: "Updated", icon: RefreshCw, className: "text-clay" },
  soon: { label: "Coming Soon", icon: Clock, className: "text-muted-foreground" },
};

export function LessonStateLabel({ state, label, className }: { state: LessonState; label?: string; className?: string }) {
  const meta = lessonStateMeta[state];
  const Icon = meta.icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium", meta.className, className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2.25} />
      {label ?? meta.label}
    </span>
  );
}

/** A thin bar that fills as steps are done. */
export function LessonBar({ fraction, className }: { fraction: number; className?: string }) {
  return (
    <div aria-hidden className={cn("h-1 overflow-hidden rounded-full bg-foreground/10", className)}>
      <div className={cn("h-full rounded-full", fraction >= 1 ? "bg-[var(--success)]" : "bg-clay")} style={{ width: `${Math.round(fraction * 100)}%` }} />
    </div>
  );
}

/** A soft square with a lesson's or an area's icon in it. */
export function IconTile({ children, tone = "neutral", size = "md" }: { children: React.ReactNode; tone?: "neutral" | "brand"; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center ring-1 ring-inset",
        size === "lg" ? "size-14 rounded-2xl [&_svg]:size-6" : "size-10 rounded-xl [&_svg]:size-[18px]",
        tone === "brand" ? "bg-clay/10 text-clay ring-clay/20" : "bg-muted text-foreground/75 ring-foreground/[0.06]",
      )}
    >
      {children}
    </span>
  );
}
