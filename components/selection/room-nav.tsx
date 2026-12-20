"use client";

import { ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatMoney } from "@/lib/pricing/money";
import { budgetMeter, type BudgetTone } from "@/lib/selection/grid-columns";
import { cn } from "@/lib/utils";
import { IconButton } from "./bits";
import { OPEN_ROOM_EVENT } from "./use-collapsed";

export type NavRoom = { id: string; name: string; spentCents: number; budgetCents: number | null; items: number; chosen: number };

const isOver = (room: NavRoom) => room.budgetCents != null && room.spentCents > room.budgetCents;
const figures = (room: NavRoom) => (room.budgetCents == null ? `${formatMoney(room.spentCents)} selected` : `${formatMoney(room.spentCents)} of ${formatMoney(room.budgetCents)}`);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** Opens a room if it is folded, then scrolls the page to it, leaving it clear of the bars that stay at the top. */
export function goToRoom(roomId: string) {
  window.dispatchEvent(new CustomEvent(OPEN_ROOM_EVENT, { detail: roomId }));
  // Wait a frame so an opened room has its full height before the page moves.
  requestAnimationFrame(() => {
    const el = document.getElementById(`room-${roomId}`);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  });
}

/** The room whose section is at the top of the screen, followed as the page scrolls. */
export function useActiveRoom(roomIds: string[]): string | null {
  const [active, setActive] = useState<string | null>(roomIds[0] ?? null);
  const key = roomIds.join(",");
  useEffect(() => {
    const ids = key ? key.split(",") : [];
    let frame = 0;
    const measure = () => {
      frame = 0;
      // The line just under the bars that stay at the top. The last room whose top has passed it is the current one.
      const first = ids[0] ? document.getElementById(`room-${ids[0]}`) : null;
      const line = first ? parseFloat(getComputedStyle(first).scrollMarginTop) + 24 : 200;
      let current = ids[0] ?? null;
      for (const id of ids) {
        const el = document.getElementById(`room-${id}`);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      // At the very bottom the last rooms can never reach the line, so the last one visible counts.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && ids.length) {
        const last = document.getElementById(`room-${ids[ids.length - 1]}`);
        if (last && last.getBoundingClientRect().top < window.innerHeight) current = ids[ids.length - 1];
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key]);
  return active && roomIds.includes(active) ? active : (roomIds[0] ?? null);
}

const RAIL_KEY = "studio:schedule-rail";
const railListeners = new Set<() => void>();
const subscribeRail = (fn: () => void) => {
  railListeners.add(fn);
  return () => railListeners.delete(fn);
};
const readRail = () => {
  try {
    return window.localStorage.getItem(RAIL_KEY) === "icons";
  } catch {
    return false;
  }
};

/** Whether the room rail is folded down to small tiles. Remembered on this device. */
export function useRailCollapsed(): [boolean, (next: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribeRail, readRail, () => false);
  const set = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(RAIL_KEY, next ? "icons" : "full");
    } catch {
      // Private browsing can refuse storage. The rail still folds for this visit.
    }
    railListeners.forEach((fn) => fn());
  }, []);
  return [collapsed, set];
}

export const meterFill: Record<BudgetTone, string> = { sage: "bg-sage", ochre: "bg-ochre", clay: "bg-clay" };
export const meterText: Record<BudgetTone, string> = { sage: "text-sage", ochre: "text-ochre", clay: "text-clay" };

function Meter({ room, className }: { room: NavRoom; className?: string }) {
  const meter = budgetMeter(room.spentCents, room.budgetCents);
  return (
    <span aria-hidden className={cn("block h-[3px] overflow-hidden rounded-full bg-foreground/10", className)}>
      {meter.share != null && meter.tone ? <span className={cn("block h-full rounded-full transition-[width] duration-300", meterFill[meter.tone])} style={{ width: `${meter.share}%` }} /> : null}
    </span>
  );
}

/** The list of rooms down the left on a wide screen, each with its selected total against its budget. */
export function RoomRail({ rooms, active, collapsed, onCollapsed, label = "Rooms" }: { rooms: NavRoom[]; active: string | null; collapsed: boolean; onCollapsed: (next: boolean) => void; label?: string }) {
  const list = useRef<HTMLUListElement>(null);
  // Keep the current room in view inside the rail when the rail itself has to scroll.
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>("[aria-current='true']");
    if (!box || !el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTo({ top: Math.max(0, top - box.clientHeight / 2) });
  }, [active]);

  return (
    <nav aria-label={label} className={cn("flex min-h-0 flex-col", collapsed ? "w-11" : "w-[11rem]")}>
      <div className={cn("mb-1.5 flex h-8 items-center", collapsed ? "justify-center" : "justify-between pl-2.5")}>
        {collapsed ? null : <p className="text-xs font-medium text-muted-foreground">{label}</p>}
        <IconButton label={collapsed ? "Show Names" : "Collapse to Icons"} aria-expanded={!collapsed} onClick={() => onCollapsed(!collapsed)}>
          {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
        </IconButton>
      </div>
      <ul ref={list} className="relative grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin]">
        {rooms.map((room) => {
          const current = room.id === active;
          const link = (
            <a
              href={`#room-${room.id}`}
              aria-current={current ? "true" : undefined}
              aria-label={collapsed ? `${room.name}, ${figures(room)}` : undefined}
              onClick={(e) => {
                e.preventDefault();
                goToRoom(room.id);
              }}
              className={cn(
                "relative block rounded-lg outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                collapsed ? "px-1 py-1.5 pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:flex-col pointer-coarse:justify-center" : "px-2.5 py-1.5",
                current ? "bg-card text-foreground shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.09] before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-foreground" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )}
            >
              {collapsed ? (
                <>
                  <span className={cn("block text-center text-xs font-semibold tracking-wide", current && "text-foreground")}>{initials(room.name)}</span>
                  <Meter room={room} className="mt-1.5" />
                </>
              ) : (
                <>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn("min-w-0 text-sm leading-snug [overflow-wrap:anywhere]", current ? "font-semibold text-foreground" : "font-medium text-foreground/85")}>{room.name}</span>
                    {room.items ? (
                      <span className={cn("shrink-0 text-xs tabular-nums", room.chosen === room.items ? "text-[var(--success)]" : "text-muted-foreground")}>
                        {room.chosen} of {room.items}
                        <span className="sr-only"> chosen</span>
                      </span>
                    ) : null}
                  </span>
                  <span className={cn("mt-0.5 block truncate text-xs tabular-nums", isOver(room) ? "font-medium text-clay" : "text-muted-foreground")}>{room.items === 0 && room.budgetCents == null ? "Nothing listed yet" : figures(room)}</span>
                  <Meter room={room} className="mt-1" />
                </>
              )}
            </a>
          );
          return (
            <li key={room.id}>
              {collapsed ? (
                <Tooltip>
                  <TooltipTrigger render={link} />
                  <TooltipContent side="right">
                    {room.name}, {figures(room)}, {room.chosen} of {room.items} chosen
                  </TooltipContent>
                </Tooltip>
              ) : (
                link
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** On a phone, the rooms as one list to jump between, with how far the current one is along. */
export function RoomPicker({ rooms, active, jumpLabel = "Jump to Room" }: { rooms: NavRoom[]; active: string | null; jumpLabel?: string }) {
  const room = rooms.find((r) => r.id === active) ?? rooms[0];
  return (
    <div className="flex items-center gap-3">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">{jumpLabel}</span>
        <select
          value={active ?? ""}
          onChange={(e) => goToRoom(e.target.value)}
          className="h-11 w-full cursor-pointer truncate rounded-lg border border-input bg-card py-0 pr-8 pl-3 text-sm font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
              {r.items ? `, ${r.chosen} of ${r.items} chosen` : ""}
            </option>
          ))}
        </select>
      </label>
      {room ? (
        <span className="grid w-28 shrink-0 gap-1 text-right">
          <span className={cn("truncate text-xs tabular-nums", isOver(room) ? "font-medium text-clay" : "text-muted-foreground")}>{figures(room)}</span>
          <Meter room={room} />
        </span>
      ) : null}
    </div>
  );
}

/** Rooms in one row that scrolls sideways, for tablets and phones, with a Jump to Room list beside it. */
export function RoomStrip({ rooms, active, label = "Rooms", jumpLabel = "Jump to Room" }: { rooms: NavRoom[]; active: string | null; label?: string; jumpLabel?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const left = box.scrollLeft > 2;
    const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, [measure, rooms.length]);

  // Keep the current room in view in the strip, without moving the page.
  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>("[aria-current='true']");
    if (!box || !el) return;
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    if (left < box.scrollLeft + 24 || right > box.scrollLeft + box.clientWidth - 24) box.scrollTo({ left: Math.max(0, left - (box.clientWidth - el.offsetWidth) / 2), behavior: "smooth" });
  }, [active]);

  const nudge = (direction: 1 | -1) => scroller.current?.scrollBy({ left: direction * scroller.current.clientWidth * 0.7, behavior: "smooth" });
  // The edges fade out where more rooms are hidden, so it is plain the row scrolls.
  const mask = edges.left && edges.right ? "linear-gradient(to right, transparent, #000 2.5rem, #000 calc(100% - 2.5rem), transparent)" : edges.left ? "linear-gradient(to right, transparent, #000 2.5rem)" : edges.right ? "linear-gradient(to right, #000 calc(100% - 2.5rem), transparent)" : undefined;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <label className="relative shrink-0">
        <span className="sr-only">{jumpLabel}</span>
        <select
          value={active ?? ""}
          onChange={(e) => goToRoom(e.target.value)}
          className="h-9 max-w-[9.5rem] cursor-pointer truncate rounded-md border border-input bg-card py-0 pr-7 pl-2.5 text-sm font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11 sm:max-w-[12rem]"
        >
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
      </label>
      <IconButton label={`Earlier ${label}`} disabled={!edges.left} onClick={() => nudge(-1)} className="max-sm:hidden">
        <ChevronLeft aria-hidden />
      </IconButton>
      <nav aria-label={label} className="min-w-0 flex-1">
        <div ref={scroller} data-scroll-x className="overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ maskImage: mask, WebkitMaskImage: mask }}>
          <ul className="flex w-max items-stretch gap-1">
            {rooms.map((room) => {
              const current = room.id === active;
              return (
                <li key={room.id}>
                  <a
                    href={`#room-${room.id}`}
                    aria-current={current ? "true" : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      goToRoom(room.id);
                    }}
                    className={cn(
                      "relative flex h-9 items-center rounded-md px-2.5 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11",
                      current ? "bg-foreground/[0.07] font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {room.name}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
      <IconButton label={`Later ${label}`} disabled={!edges.right} onClick={() => nudge(1)} className="max-sm:hidden">
        <ChevronRight aria-hidden />
      </IconButton>
    </div>
  );
}
