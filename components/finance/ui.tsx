import Link from "next/link";
import type { ReactNode } from "react";
import { dollarsAndCents, wholeDollars } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

// The section pattern pieces Finance was built from now live in components/section, shared with other pages.
export { EmptyNote, Explain as HowWorkedOut } from "@/components/section/explain";
export { BigFigure, ChangeLine } from "@/components/section/headline-figures";

// The shared look of Finance, Cash Flow and a project's Money page, so the three read as one family. Headings are
// the serif. Every figure, label and table cell is the body face, with lining figures of equal width so columns
// line up. Labels are small, muted and in Title Case. Nothing here uses a monospace face.

/** Classes for any figure: equal width lining numerals in the body face. */
export const figures = "tabular-nums lining-nums";
/** A number cell or heading: right aligned, never wrapped. */
export const num = `text-right whitespace-nowrap ${figures}`;

/** An amount of money. Negative amounts carry a minus sign and the warning colour. */
export function Amount({ cents, exact, className, plain }: { cents: number; exact?: boolean; className?: string; plain?: boolean }) {
  return <span className={cn(figures, cents < 0 && !plain && "text-destructive", className)}>{exact ? dollarsAndCents(cents) : wholeDollars(cents)}</span>;
}

/** A grid of headline figures joined by hairlines into one panel. Two across on a phone, so tiles wrap two by two. */
export function FigureGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 print:shadow-none", className)}>{children}</dl>;
}

/**
 * One headline figure: a small label, the figure, and up to two short captions. Every tile in a grid has the same
 * parts in the same order, so labels and figures sit on the same lines across a row whatever the captions say.
 */
export function FigureTile({ label, value, sub, change, tone, help, compact }: { label: ReactNode; value: ReactNode; sub?: ReactNode; change?: { text: string; direction: "up" | "down" | "flat" | "none" } | null; tone?: "warn" | "good"; help?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col bg-card", compact ? "px-4 py-3.5 sm:px-5" : "px-4 py-4 sm:px-5 sm:py-5")}>
      <dt className="flex min-h-6 items-center gap-1 text-xs font-medium text-muted-foreground">
        {label} {help}
      </dt>
      <dd className={cn("mt-1 font-sans font-semibold leading-tight", figures, compact ? "text-lg" : "text-[1.375rem]", tone === "warn" && "text-destructive", tone === "good" && "text-[var(--success)]")}>{value}</dd>
      {sub ? <p className="mt-1 text-xs leading-snug text-muted-foreground">{sub}</p> : null}
      {change && change.direction !== "none" ? (
        <p className={cn("mt-auto pt-1.5 text-xs leading-snug text-muted-foreground", figures)}>
          <span aria-hidden className="mr-1 font-medium text-foreground">
            {change.direction === "up" ? "↑" : change.direction === "down" ? "↓" : "→"}
          </span>
          {change.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Classes for a table inside a flush panel. Headings are small, muted Title Case and stay in view while the table
 * scrolls. Rows are divided by hairlines at a comfortable height. Number columns share one width, so columns that
 * mean the same thing line up from one table to the next. The first column stays put when a table scrolls sideways.
 */
export const finTable = cn(
  "w-full text-sm",
  "[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-[1] [&_thead_th]:bg-card [&_thead_th]:py-2.5 [&_thead_th]:text-xs [&_thead_th]:font-medium [&_thead_th]:tracking-normal [&_thead_th]:normal-case [&_thead_th]:text-muted-foreground",
  "[&_tbody_td]:py-3 [&_tbody_th]:px-4 [&_tbody_th]:py-3 [&_tbody_th]:text-left [&_tbody_th]:font-normal [&_tbody_th]:align-middle [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0",
  "[&_tbody_tr:hover]:bg-background/40",
  "[&_tr>*:first-child]:sticky [&_tr>*:first-child]:left-0 [&_tr>*:first-child]:z-[1] [&_tr>*:first-child]:bg-card [&_thead_tr>*:first-child]:z-[2]",
  "print:[&_tr>*]:static",
);
/** The totals row at the foot of a table: ruled above and bold. */
export const totalsRow = "border-t-2 border-foreground/25 font-semibold [&>*]:px-4 [&>*]:py-3 [&>*:first-child]:pl-6 sm:[&>*:first-child]:pl-8 [&>*:last-child]:pr-6 sm:[&>*:last-child]:pr-8 [&>th]:text-left";
/** Width of every money column, and of the first, naming column. */
export const moneyCol = "w-[6.25rem]";
export const nameCol = "min-w-[12rem]";

/** A table that scrolls inside its card: sideways on a narrow screen, and up and down once it is long. */
export function TableScroll({ children, tall, label }: { children: ReactNode; tall?: boolean; label: string }) {
  return (
    <div role="group" aria-label={label} tabIndex={0} className={cn("overflow-auto overscroll-x-contain focus-visible:outline-offset-[-2px] print:max-h-none print:overflow-visible", tall && "max-h-[34rem]")}>
      {children}
    </div>
  );
}

/** A quiet button for the top of a page or a panel: one height everywhere, 44px on touch screens. */
export const actionButton = "inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-card hover:ring-foreground/35 pointer-coarse:h-11 print:hidden";

/** The link under a table that has been cut short, and the way back. */
export function ShowAll({ href, less, shown, total, noun }: { href: string; less: string; shown: number; total: number; noun: string }) {
  if (total <= shown && !less) return null;
  const all = total <= shown;
  return (
    <p className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-6 py-3 text-sm text-muted-foreground sm:px-8 print:hidden">
      <span className={figures}>{all ? `All ${total} ${noun} are showing.` : `Showing ${shown} of ${total} ${noun}.`}</span>
      <Link href={all ? less : href} scroll={false} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 pointer-fine:min-h-0">
        {all ? "Show Fewer" : "Show All"}
      </Link>
    </p>
  );
}

export type SectionLink = { href: string; label: string; page?: boolean };

/** The sections of a long page, as one row of links. On a wide screen it stays at the top while the page scrolls. */
export function SectionNav({ label, items }: { label: string; items: SectionLink[] }) {
  return (
    <nav aria-label={label} className="-mx-1 mt-4 overflow-x-auto px-1 py-2 lg:sticky lg:top-0 lg:z-20 lg:bg-background/90 lg:backdrop-blur print:hidden">
      <ul className="flex w-max items-center gap-1.5 text-sm">
        {items.map((item) => (
          <li key={item.href}>
            <a href={item.href} rel="noreferrer noopener" className={cn("inline-flex h-9 items-center rounded-md px-3.5 whitespace-nowrap transition-colors hover:bg-card hover:ring-1 hover:ring-foreground/10 pointer-coarse:h-11", item.page ? "font-medium underline underline-offset-4" : "text-muted-foreground hover:text-foreground")}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A small heading inside a table or list that groups its rows, in the body face. */
export const groupHeading = "bg-background/60 px-6 py-2 font-sans text-xs font-semibold tracking-normal text-muted-foreground sm:px-8";
