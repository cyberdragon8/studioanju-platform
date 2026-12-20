import { X } from "lucide-react";
import Link from "next/link";
import { roomSizeText } from "@/lib/catalogue/room-fit";
import type { RoomContext } from "@/lib/catalogue/room-context";
import { formatMoney } from "@/lib/pricing/money";

/**
 * A slim line above the results when the catalogue is searching for a room: the room and project, its size, the
 * budget left and its style. Show Only What Fits leaves out what is too big or over budget. The cross searches the
 * whole catalogue again, without the room.
 */
export function RoomContextBar({ context, fitsOnly, clearHref, fitsHref }: { context: RoomContext; fitsOnly: boolean; clearHref: string; fitsHref: string }) {
  const size = roomSizeText(context.size);
  const budget = context.budget;
  const parts = [
    size,
    budget ? (budget.remainingCents >= 0 ? `Budget left ${formatMoney(budget.remainingCents)}` : null) : null,
    context.styleName,
  ].filter((p): p is string => Boolean(p));
  return (
    <div role="note" data-guide="catalogue.room-context" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-card px-4 py-2 ring-1 ring-foreground/[0.08]">
      <p className="min-w-0 flex-1 truncate text-[14px] leading-6">
        <span className="font-medium">
          Finding for {context.roomName}, {context.projectName}
        </span>
        {parts.map((p) => (
          <span key={p} className="text-muted-foreground">
            <span aria-hidden className="px-1.5">
              ·
            </span>
            {p}
          </span>
        ))}
        {budget && budget.remainingCents < 0 ? (
          <span className="text-clay">
            <span aria-hidden className="px-1.5 text-muted-foreground">
              ·
            </span>
            Room over budget by {formatMoney(-budget.remainingCents)}
          </span>
        ) : null}
      </p>
      <div className="flex items-center gap-2">
        <Link
          href={fitsHref}
          role="switch"
          aria-checked={fitsOnly}
          data-guide="catalogue.fits-only"
          className="inline-flex h-8 items-center rounded-md px-3 text-[13px] ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-checked:bg-foreground aria-checked:text-background aria-checked:ring-foreground pointer-coarse:h-11"
        >
          Show Only What Fits
        </Link>
        <Link href={clearHref} aria-label="Stop finding for this room" title="Stop finding for this room" className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11">
          <X aria-hidden className="size-4" />
        </Link>
      </div>
    </div>
  );
}
