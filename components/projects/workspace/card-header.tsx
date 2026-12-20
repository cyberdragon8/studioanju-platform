import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The surface every card on a project page sits on: white, a hairline edge, rounded corners and soft depth. */
export const cardSurface = "rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";

/**
 * The one header for a card on a project page: an icon tile, the title in the heading face at the size of a panel
 * title in the project workspace, a quiet count, and the card's actions (such as Edit) on the right.
 */
export function CardHeader({ id, icon: Icon, title, count, action, status, className }: { id?: string; icon: LucideIcon; title: string; count?: string | null; action?: ReactNode; status?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex min-h-9 items-center gap-3", className)}>
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70 ring-1 ring-inset ring-foreground/[0.06]">
        <Icon className="size-4" strokeWidth={1.8} />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <h2 id={id} className="text-[1.25rem] leading-tight">
          {title}
        </h2>
        {count ? <span className="text-[13px] text-muted-foreground">{count}</span> : null}
      </div>
      {status || action ? (
        <div className="flex shrink-0 items-center gap-2">
          {status}
          {action}
        </div>
      ) : null}
    </div>
  );
}

/** "1 item" or "8 items". */
export const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
