"use client";

import { Box, Camera, FileImage, Images, Map as MapIcon, PenLine, RefreshCw, type LucideIcon } from "lucide-react";
import type { RenderStart } from "@/lib/renders/studio";
import { cn } from "@/lib/utils";

// Small shared pieces of the render studio. Colours come from the theme, so light and dark both read well.

export const chip = (on: boolean) =>
  cn(
    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    on ? "bg-foreground font-medium text-background" : "bg-card text-foreground/75 ring-1 ring-inset ring-border hover:text-foreground hover:ring-foreground/30",
  );

export const fieldLabel = "text-[13px] font-semibold text-foreground";
export const hint = "text-[13px] text-muted-foreground";

export const startIcons: Record<RenderStart, LucideIcon> = {
  site: Camera,
  photo: Camera,
  view: Box,
  plan: MapIcon,
  inspiration: Images,
  render: RefreshCw,
  none: PenLine,
};

/** A picture from one of the studio's own routes, with a blurred preview while it loads. */
export function Picture({ src, srcSet, sizes, alt, blur, className, loading = "lazy" }: { src: string; srcSet?: string | null; sizes?: string; alt: string; blur?: string | null; className?: string; loading?: "lazy" | "eager" }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes and signed links
    <img
      src={src}
      srcSet={srcSet ?? undefined}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding="async"
      className={cn("bg-muted object-cover", className)}
      style={blur ? { backgroundImage: `url(${blur})`, backgroundSize: "cover" } : undefined}
    />
  );
}

/** A plain square for a picture that is not there. */
export function NoPicture({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("flex items-center justify-center bg-muted text-muted-foreground", className)} aria-hidden>
      <FileImage className="size-5" strokeWidth={1.6} />
      <span className="sr-only">{label}</span>
    </span>
  );
}
