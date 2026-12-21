import type { CSSProperties } from "react";
import { sourceHue, sourceInitials } from "@/lib/trends/source-mark";
import { cn } from "@/lib/utils";

const sizes = {
  20: "size-5 rounded-[5px] text-[9px]",
  24: "size-6 rounded-md text-[10px]",
  32: "size-8 rounded-lg text-[11px]",
} as const;

/**
 * A source's mark: its initials on a tinted square. Drawn from the name alone, so no picture is ever loaded from the
 * publisher's site. The tile is the same size everywhere it is used, so rows line up.
 */
export function SourceMark({ name, size = 24, className }: { name: string; size?: keyof typeof sizes; className?: string }) {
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
