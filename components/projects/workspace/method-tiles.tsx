"use client";

import type { LucideIcon } from "lucide-react";
import { useId, useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

export type MethodTile<T extends string> = { id: T; title: string; line: string; icon: LucideIcon };

/**
 * A choice of how to add something, such as From a Link or Upload Photos, as a row of picture tiles: an icon, a
 * title and one short line each. The chosen tile is highlighted and its form shows below. Arrow keys move between
 * the tiles, the same as tabs.
 */
export function MethodTiles<T extends string>({ label, tiles, value, onChange, className }: { label: string; tiles: MethodTile<T>[]; value: T; onChange: (id: T) => void; className?: string }) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>;
    if (!(e.key in keys) && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const at = tiles.findIndex((t) => t.id === value);
    const next = e.key === "Home" ? 0 : e.key === "End" ? tiles.length - 1 : (at + keys[e.key] + tiles.length) % tiles.length;
    onChange(tiles[next].id);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      data-guide="project.method-tiles"
      onKeyDown={onKey}
      className={cn("grid gap-2.5", tiles.length >= 5 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : tiles.length === 4 ? "grid-cols-2 lg:grid-cols-4" : tiles.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2", className)}
    >
      {tiles.map((t) => {
        const on = t.id === value;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-labelledby={`${id}-${t.id}-title`}
            aria-describedby={`${id}-${t.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cn(
              "group flex min-h-24 cursor-pointer flex-col items-start gap-2 rounded-xl p-3.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              on ? "bg-card shadow-[var(--shadow-soft)] ring-2 ring-foreground" : "bg-card/60 ring-1 ring-foreground/12 hover:bg-card hover:ring-foreground/30",
            )}
          >
            <span aria-hidden className={cn("flex size-9 items-center justify-center rounded-lg transition-colors", on ? "bg-foreground text-background" : "bg-muted text-foreground/75 group-hover:text-foreground")}>
              <Icon className="size-[18px]" strokeWidth={1.7} />
            </span>
            <span className="grid gap-0.5">
              {/* The title is the tile's name; the line under it describes it. */}
              <span id={`${id}-${t.id}-title`} className="text-[14px] font-semibold leading-tight text-foreground">
                {t.title}
              </span>
              <span id={`${id}-${t.id}`} className="text-[12.5px] leading-snug text-muted-foreground">
                {t.line}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
