import { MousePointerClick } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A simple drawing of part of a screen, to show where something is. The drawing itself is hidden from screen
 * readers because its buttons are not real. The caption, which is required, says in words what it shows.
 */
export function UiMock({ caption, title, children }: { caption: string; title?: string; children: ReactNode }) {
  return (
    <figure className="!my-8">
      <div aria-hidden className="select-none overflow-hidden rounded-2xl bg-background p-4 ring-1 ring-foreground/[0.08] sm:p-5">
        {title ? <div className="mb-4 font-heading text-[1.35rem] leading-tight text-foreground">{title}</div> : null}
        <div className="flex flex-col gap-3">{children}</div>
      </div>
      <figcaption className="mt-2.5 px-1 text-sm leading-snug text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

/** Lays mock pieces side by side, wrapping on narrow screens. */
export function MockRow({ children, end }: { children: ReactNode; end?: boolean }) {
  return <div className={cn("flex flex-wrap items-center gap-2", end && "justify-end")}>{children}</div>;
}

/** Marks the thing to click, with a terracotta ring and a pointer. An optional word sits beside it. */
function Highlight({ on, label, children }: { on?: boolean | string; label?: string; children: ReactNode }) {
  if (!on) return <>{children}</>;
  const text = typeof on === "string" ? on : label;
  return (
    <span className="relative inline-flex items-center gap-1.5">
      <span className="rounded-md ring-2 ring-brand ring-offset-2 ring-offset-background">{children}</span>
      <MousePointerClick className="size-4 text-brand" strokeWidth={1.8} />
      {text ? <span className="text-xs font-semibold text-brand">{text}</span> : null}
    </span>
  );
}

export function MockButton({ children, variant = "outline", highlight }: { children: ReactNode; variant?: "primary" | "outline" | "text"; highlight?: boolean | string }) {
  const styles = {
    primary: "bg-foreground text-background",
    outline: "bg-card text-foreground ring-1 ring-input",
    text: "text-foreground underline decoration-brand underline-offset-4",
  };
  return (
    <Highlight on={highlight}>
      <span className={cn("inline-flex h-8 items-center whitespace-nowrap rounded-md px-3.5 text-[13px] font-medium", styles[variant])}>{children}</span>
    </Highlight>
  );
}

/** A label and value like the figure tiles at the top of a project. */
export function MockTile({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-xl bg-card p-3 ring-1 ring-foreground/[0.06]", highlight && "ring-2 ring-brand")}>
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-heading text-[1.3rem] leading-none text-foreground">{value}</div>
    </div>
  );
}

export function MockTiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{children}</div>;
}

/** The stage bar from the top of a project page. */
export function MockStages({ stages, current }: { stages: string[]; current: number }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
      {stages.map((s, i) => (
        <div key={s} className="min-w-0">
          <div className={cn("h-1.5 rounded-full", i <= current ? "bg-foreground" : "bg-muted")} />
          <div className={cn("mt-1.5 truncate text-[11px]", i === current ? "font-semibold text-foreground" : "text-muted-foreground")}>{s}</div>
        </div>
      ))}
    </div>
  );
}

/** A card with an optional picture area, a title and a few short lines, like a scheme or a product. */
export function MockCard({ title, lines = [], image, highlight, children }: { title: string; lines?: string[]; image?: boolean; highlight?: boolean; children?: ReactNode }) {
  return (
    <div className={cn("min-w-0 flex-1 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.06]", highlight && "ring-2 ring-brand")}>
      {image ? <div className="h-16 bg-linear-to-br from-muted to-brand/15 sm:h-20" /> : null}
      <div className="p-3">
        <div className="font-heading text-[1.05rem] leading-tight text-foreground">{title}</div>
        {lines.map((line) => (
          <div key={line} className="mt-1 truncate text-xs text-muted-foreground">
            {line}
          </div>
        ))}
        {children ? <div className="mt-2.5 flex flex-wrap gap-1.5">{children}</div> : null}
      </div>
    </div>
  );
}

/** A form field drawn as a label over a box. */
export function MockField({ label, value, highlight }: { label: string; value?: string; highlight?: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="text-xs font-medium text-foreground/80">{label}</div>
      <div className={cn("mt-1 flex h-8 items-center truncate rounded-md bg-card px-2.5 text-[13px] text-muted-foreground ring-1 ring-input", highlight && "ring-2 ring-brand")}>{value ?? ""}</div>
    </div>
  );
}

/** Several mock cards side by side. */
export function MockCards({ children }: { children: ReactNode }) {
  return <div className="grid gap-2 sm:grid-cols-3">{children}</div>;
}
