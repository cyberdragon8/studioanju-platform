"use client";

import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import { sourceHue, sourceInitials } from "@/lib/trends/source-mark";
import { cn } from "@/lib/utils";

/** Each source's stored logo address, by its name in lower case (lib/trends/source-logo.ts, loadSourceLogos). */
const SourceLogoContext = createContext<Record<string, string>>({});

/** Gives every mark inside it the studio's stored source logos. A source with none shows its initials. */
export function SourceLogos({ logos, children }: { logos: Record<string, string>; children: ReactNode }) {
  return <SourceLogoContext.Provider value={logos}>{children}</SourceLogoContext.Provider>;
}

const sizes = {
  20: "size-5 rounded-[5px] text-[9px]",
  24: "size-6 rounded-md text-[10px]",
  32: "size-8 rounded-lg text-[11px]",
} as const;

/**
 * A source's mark: its stored logo on a white tile, or its initials on a tinted square when it has none (or the logo
 * cannot be shown). The logo is served from our own storage, so no picture is ever loaded from the publisher's site.
 * The tile is the same size everywhere it is used, so rows line up.
 */
export function SourceMark({ name, size = 24, className }: { name: string; size?: keyof typeof sizes; className?: string }) {
  const src = useContext(SourceLogoContext)[name.trim().toLowerCase()];
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) {
    return (
      <span aria-hidden className={cn("inline-flex shrink-0 overflow-hidden border border-black/10 bg-white select-none", sizes[size], className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small stored logo served by our own route */}
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} className="size-full object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      style={{ "--mark-h": sourceHue(name) } as CSSProperties}
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-sans leading-none font-semibold tracking-normal ring-1 ring-inset ring-foreground/[0.08] select-none",
        "bg-[oklch(0.94_0.03_var(--mark-h))] text-[oklch(0.42_0.07_var(--mark-h))] dark:bg-[oklch(0.33_0.035_var(--mark-h))] dark:text-[oklch(0.88_0.05_var(--mark-h))]",
        sizes[size],
        className,
      )}
    >
      {sourceInitials(name)}
    </span>
  );
}

/** A theme's sources as a short, tight row of marks. Shows at most four; the line beside it gives the count. */
export function SourceStack({ names, max = 4, className }: { names: string[]; max?: number; className?: string }) {
  if (!names.length) return null;
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center gap-0.5", className)}>
      {names.slice(0, max).map((name) => (
        <SourceMark key={name} name={name} size={20} />
      ))}
    </span>
  );
}
