import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { accentSoft, accentText, type Accent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

type Icon = ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;

/**
 * The standard surface for a block of a page: white, rounded, softly lifted, with an optional serif
 * heading, a short line under it and an action on the right.
 */
export function Panel({
  title,
  description,
  action,
  eyebrow,
  children,
  className,
  bodyClassName,
  actionClassName,
  flush,
  id,
  as: Tag = "section",
  "data-guide": guide,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  eyebrow?: string;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Extra classes for the box holding the action, for example to give it its own full row on a phone. */
  actionClassName?: string;
  /** Let lists and tables run to the panel's edges. */
  flush?: boolean;
  id?: string;
  as?: "section" | "div";
  /** A stable name the Learn lessons use to point at this block. */
  "data-guide"?: string;
}) {
  const hasHead = title || description || action || eyebrow;
  return (
    <Tag id={id} data-slot="panel" data-guide={guide} className={cn("panel rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]", className)}>
      {hasHead ? (
        <header data-slot="panel-head" data-flush={flush ? "" : undefined} className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-6 pt-6 sm:px-8 sm:pt-7", flush ? "pb-5" : "pb-0")}>
          <div className="min-w-0 max-w-2xl">
            {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
            {title ? <h2 data-slot="panel-title" className="text-[1.75rem] leading-tight">{title}</h2> : null}
            {description ? <div data-slot="panel-description" className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{description}</div> : null}
          </div>
          {action ? <div className={cn("flex flex-wrap items-center gap-3 text-sm", actionClassName)}>{action}</div> : null}
        </header>
      ) : null}
      {children != null ? <div data-slot="panel-body" data-flush={flush ? "" : undefined} data-bare={hasHead ? undefined : ""} className={cn(flush ? "border-t border-border/70" : "px-6 pb-6 pt-5 sm:px-8 sm:pb-8", !hasHead && !flush && "pt-6 sm:pt-7", bodyClassName)}>{children}</div> : null}
    </Tag>
  );
}

/** Rows inside a flush panel, divided by hairlines. */
export function PanelList({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <ul aria-label={label} className={cn("divide-y divide-border/70", className)}>
      {children}
    </ul>
  );
}

export function PanelRow({ children, className, id, "data-guide": guide }: { children: ReactNode; className?: string; id?: string; "data-guide"?: string }) {
  return <li id={id} data-slot="panel-row" data-guide={guide} className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-4 sm:px-8", className)}>{children}</li>;
}

/** What a block shows when it has nothing in it yet, with the next step. */
export function EmptyState({ icon: IconC, title, children, action, className }: { icon?: Icon; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div data-slot="empty-state" className={cn("flex flex-col items-start gap-3 rounded-2xl border border-dashed border-foreground/15 bg-background/60 px-6 py-8 sm:px-8", className)}>
      {IconC ? (
        <span data-slot="empty-icon" className="flex size-11 items-center justify-center rounded-full bg-card text-brand shadow-[var(--shadow-soft)]">
          <IconC aria-hidden className="size-5" strokeWidth={1.6} />
        </span>
      ) : null}
      <div>
        <p data-slot="empty-title" className="font-heading text-2xl leading-tight">{title}</p>
        {children ? <div data-slot="empty-text" className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">{children}</div> : null}
      </div>
      {action ? <div className="mt-1 flex flex-wrap items-center gap-3">{action}</div> : null}
    </div>
  );
}

/** A large tappable card that opens part of a project or the studio. */
export function ToolCard({ href, icon: IconC, title, description, meta, tone = "clay" }: { href: string; icon: Icon; title: string; description: string; meta?: ReactNode; tone?: Accent }) {
  return (
    <Link
      href={href}
      className="card-link group grid h-full grid-cols-[2.75rem_minmax(0,1fr)] content-start gap-x-4 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:flex sm:flex-col sm:p-6"
    >
      <span className={cn("row-span-3 flex size-11 items-center justify-center rounded-full transition-colors", accentSoft[tone], "group-hover:bg-foreground group-hover:text-background")}>
        <IconC aria-hidden className="size-5" strokeWidth={1.6} />
      </span>
      <span className="font-heading text-[1.45rem] leading-tight sm:mt-5 sm:text-[1.6rem]">{title}</span>
      <span className="mt-1 text-sm leading-relaxed text-muted-foreground sm:mt-1.5">{description}</span>
      {meta ? (
        <span className={cn("mt-auto pt-3 text-sm font-medium sm:pt-5", accentText[tone])}>
          {meta} <span aria-hidden>&rarr;</span>
        </span>
      ) : null}
    </Link>
  );
}

/** One figure with its label, for rows of key numbers. */
export function Stat({ label, value, sub, tone, help }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "warn" | "good"; help?: ReactNode }) {
  return (
    <div data-slot="stat" className="flex flex-col bg-card p-4 sm:p-6">
      <dt className="mb-auto flex items-center gap-1.5 text-sm text-muted-foreground">
        {label} {help}
      </dt>
      <dd data-slot="stat-value" className={cn("mt-1.5 font-heading text-[1.7rem] leading-none sm:text-[2rem]", tone === "warn" && "text-destructive", tone === "good" && "text-[var(--success)]")}>{value}</dd>
      {sub ? <p className="mt-2 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/** Rows of Stat tiles joined into one rounded panel. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <dl data-slot="stat-grid" className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 lg:grid-cols-3", className)}>{children}</dl>;
}

/** A plain word label for a state. Text only, never a coloured dot. */
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "brand" | "ink" | "warn" | "good" | Accent | "teal" }) {
  const tones = {
    neutral: "bg-muted text-foreground/75",
    brand: "bg-brand/10 text-brand",
    ink: "bg-foreground text-background",
    warn: "bg-destructive/10 text-destructive",
    good: "bg-[var(--success)]/12 text-[var(--success)]",
    ...accentSoft,
    teal: "bg-teal/12 text-teal",
  };
  return <span data-slot="pill" data-tone={tone} className={cn("inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone])}>{children}</span>;
}

/**
 * Classes for a table inside a flush panel that turns each row into a stacked card on a phone. Put stackTable on
 * the table, stackHead on the thead, stackBody on the tbody, a grid on each row, stackCell on each cell, and
 * stackCaption with a data-label on cells whose meaning needs the column name shown above the value.
 */
export const stackTable = "max-sm:block max-sm:min-w-0";
export const stackHead = "max-sm:sr-only";
export const stackBody = "max-sm:block max-sm:divide-y max-sm:divide-border/70";
export const stackRow = "max-sm:grid max-sm:items-end max-sm:gap-x-4 max-sm:gap-y-3 max-sm:px-6 max-sm:py-4";
export const stackCell = "max-sm:p-0! max-sm:border-0!";
export const stackCaption = `${stackCell} max-sm:before:mb-1 max-sm:before:block max-sm:before:text-[0.68rem] max-sm:before:font-semibold max-sm:before:tracking-[0.12em] max-sm:before:text-muted-foreground max-sm:before:uppercase max-sm:before:content-[attr(data-label)]`;

/** Shared looks for destructive buttons: an outlined red first step and a solid red confirm. */
export const dangerOutline =
  "inline-flex h-10 items-center gap-2 rounded-md px-5 text-sm font-medium text-destructive ring-1 ring-inset ring-destructive/40 transition-colors hover:bg-destructive/10 pointer-coarse:h-11";
export const dangerSolid =
  "inline-flex h-10 items-center gap-2 rounded-md bg-destructive px-5 text-sm font-medium text-white shadow-[0_8px_20px_-10px_rgb(163_38_28/0.6)] transition-opacity hover:opacity-90 disabled:opacity-50 pointer-coarse:h-11 dark:text-[#1c1a18]";
export const quietButton =
  "inline-flex h-10 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11";

/**
 * The place for actions that cannot be undone, set apart in red so nobody wanders into them.
 */
export function DangerZone({ title = "Danger Zone", description, children, className }: { title?: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("rounded-2xl bg-destructive/[0.04] p-6 ring-1 ring-destructive/30 sm:p-7", className)}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[18px]">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
        </span>
        <div className="min-w-0">
          <h2 className="font-heading text-[1.5rem] leading-tight text-destructive">{title}</h2>
          {description ? <div className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</div> : null}
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}
