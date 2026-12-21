"use client";

import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import { sourceHue, sourceInitials } from "@/lib/trends/source-mark";
import { cn } from "@/lib/utils";

/** The studio's stored source logos by source id, and each source's id by its name in lower case (lib/trends/source-logo.ts). */
type SourceLogoIndex = { logos: Record<string, string>; ids: Record<string, string> };

const SourceLogoContext = createContext<SourceLogoIndex>({ logos: {}, ids: {} });

/** Gives every mark inside it the studio's stored source logos. A source with none shows its initials. */
export function SourceLogos({ logos, children }: { logos: SourceLogoIndex; children: ReactNode }) {
  return <SourceLogoContext.Provider value={logos}>{children}</SourceLogoContext.Provider>;
}

/** A source's stored logo address: by its id, or by its name when the id is not known. */
function useSourceLogo(sourceId: string | null | undefined, name: string): string | undefined {
  const { logos, ids } = useContext(SourceLogoContext);
  return (sourceId ? logos[sourceId] : undefined) ?? logos[ids[name.trim().toLowerCase()] ?? ""];
}

const sizes = {
  20: { box: "size-5 text-[9px]", square: "rounded-[5px]", pad: "p-px" },
  24: { box: "size-6 text-[10px]", square: "rounded-md", pad: "p-0.5" },
  28: { box: "size-7 text-[10px]", square: "rounded-lg", pad: "p-0.5" },
  32: { box: "size-8 text-[11px]", square: "rounded-lg", pad: "p-0.5" },
  36: { box: "size-9 text-xs", square: "rounded-[10px]", pad: "p-1" },
} as const;

/**
 * A source's mark: its stored logo on a white tile, or its initials on a tinted tile when it has none (or the logo
 * cannot be shown). The logo is served from our own storage, so no picture is ever loaded from the publisher's site.
 * Pass the source's id wherever it is known; the name is the fallback. Round marks are for the overlapping stack.
 */
export function SourceMark({ sourceId, name, size = 24, round = false, className }: { sourceId?: string | null; name: string; size?: keyof typeof sizes; round?: boolean; className?: string }) {
  const src = useSourceLogo(sourceId, name);
  const [failed, setFailed] = useState<string | null>(null);
  const shape = cn(sizes[size].box, round ? "rounded-full" : sizes[size].square);
  if (src && failed !== src) {
    return (
      <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-inset ring-black/10 select-none", shape, sizes[size].pad, className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small stored logo served by our own route */}
        <img src={src} alt="" width={size} height={size} decoding="async" draggable={false} onError={() => setFailed(src)} className={cn("size-full object-contain", round && "rounded-full")} />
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
        shape,
        className,
      )}
    >
      {sourceInitials(name)}
    </span>
  );
}

/** A theme's sources as overlapping round marks, at most five, each with a ring in the card's colour between them. */
export function SourceStack({ sources, max = 5, className }: { sources: { name: string; sourceId?: string | null }[]; max?: number; className?: string }) {
  if (!sources.length) return null;
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center", className)}>
      {sources.slice(0, max).map((s, i) => (
        <span key={s.sourceId ?? s.name} className={cn("relative inline-flex rounded-full ring-2 ring-card", i > 0 && "-ml-1.5")} style={{ zIndex: max - i }}>
          <SourceMark sourceId={s.sourceId} name={s.name} size={28} round />
        </span>
      ))}
    </span>
  );
}
