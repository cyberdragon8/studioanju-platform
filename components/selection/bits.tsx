"use client";

import type { ComponentProps, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { itemIconKey, type IconSource } from "@/lib/selection/item-icons";
import { cn } from "@/lib/utils";
import { ItemIcon } from "./item-icon";

/** A small square button that shows only an icon, with its name as a tooltip and for screen readers. */
export function IconButton({ label, children, className, ...props }: { label: string; children?: ReactNode } & Omit<ComponentProps<"button">, "children">) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 aria-expanded:bg-muted aria-expanded:text-foreground pointer-coarse:size-11 [&_svg]:size-4",
              className,
            )}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A plain text action: weight and an underline on hover, never a pill. */
export const textAction =
  "inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-foreground underline-offset-4 outline-none transition-colors hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:text-muted-foreground disabled:no-underline pointer-coarse:min-h-11";

export const quietLink = "text-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:text-muted-foreground disabled:no-underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

/** A compact outlined button for the one action a row or group offers. */
export const smallButton =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md bg-card px-2.5 text-[13px] font-medium whitespace-nowrap text-foreground ring-1 ring-foreground/15 ring-inset outline-none transition-[background-color,box-shadow,opacity] hover:bg-foreground/[0.04] hover:ring-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:px-3.5 [&_svg]:size-3.5 [&_svg]:text-muted-foreground";

/** A product picture, or a neutral tile with a drawing of the kind of item when there is none. */
export function Thumb({ src, item, className }: { src: string | null; item?: IconSource; className?: string }) {
  if (src)
    // eslint-disable-next-line @next/next/no-img-element -- supplier's own product image
    return <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className={cn("size-10 shrink-0 rounded-lg bg-muted object-cover ring-1 ring-foreground/[0.06]", className)} />;
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.04] text-foreground/55 ring-1 ring-foreground/[0.06] ring-inset", className)}>
      <ItemIcon kind={item ? itemIconKey(item) : "item"} className="size-[50%] max-h-8 max-w-8" />
    </span>
  );
}

/** Nothing to show in a figure: one small, quiet dot rather than a dash, read out as none. */
export function NoFigure() {
  return (
    <>
      <span aria-hidden className="inline-block size-[3px] rounded-full bg-muted-foreground/40 align-middle" />
      <span className="sr-only">None</span>
    </>
  );
}
