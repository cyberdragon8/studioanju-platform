import { Activity, ArrowRight, CalendarClock, Check, ChevronRight, Images, ListChecks, Mail, PlayCircle, Presentation, Receipt, Ruler, ShoppingCart, Sofa, Truck, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { type OverviewStep, type Phase, type WaitingRow } from "@/lib/projects/overview";
import type { RoomJourney } from "@/lib/projects/room-journey";
import { cn } from "@/lib/utils";
import { StageSteps } from "./stage-steps";

// The parts of a project's front page, read top to bottom: stage and key numbers, what to do next, setup, then the
// rooms, the brief and the activity, with a slim rail of the weekly summary, team, dates and links beside them.
// Each is its own block, so the page is a plain list of sections and new ones slot in without touching the others.

export const card = "rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";

/** One section of the overview, by name, so another branch can add its own between the others. */
export type OverviewSection = { key: string; node: ReactNode };

/** A section of the main column: a small heading, an optional link on the right, then its content. */
export function OverviewBlock({ title, icon: Icon, action, children, className, id }: { title: string; icon?: LucideIcon; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const headingId = `${id ?? title.toLowerCase().replace(/[^a-z]+/g, "-")}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("rise min-w-0", className)}>
      <div className="mb-2.5 flex min-h-8 items-center justify-between gap-3">
        <h2 id={headingId} className="flex items-center gap-2 text-[1.15rem] leading-tight">
          {Icon ? <Icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} /> : null}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The six steps of a project, with the current one filled and earlier ones ticked. Click a step to move the project there. */
export function StageBar({ phase, projectId }: { phase: Phase; projectId: string }) {
  return (
    <section aria-label="Project stage" data-guide="project.stage-bar" className="rise">
      <StageSteps key={phase} projectId={projectId} phase={phase} />
    </section>
  );
}

export type KeyNumber = { label: string; icon: LucideIcon; value: string; note?: ReactNode; tone?: "warn"; bar?: { share: number; over: boolean }; action?: ReactNode };

/** The few figures that matter at a glance, as a row of equal tiles. */
export function KeyNumbers({ numbers }: { numbers: KeyNumber[] }) {
  return (
    <section aria-label="Key Numbers" className="rise">
      <dl className={cn("grid grid-cols-2 gap-3", numbers.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        {numbers.map((n) => (
          <div key={n.label} className={cn(card, "flex min-w-0 flex-col px-4 py-3.5")}>
            <dt className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <n.icon aria-hidden className="size-3.5" strokeWidth={1.8} />
              {n.label}
            </dt>
            <dd className={cn("mt-0.5 text-[1.2rem] font-medium leading-tight", n.tone === "warn" && "text-clay")}>{n.value}</dd>
            {n.bar ? (
              <dd aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full rounded-full", n.bar.over ? "bg-clay" : "bg-foreground")} style={{ width: `${n.bar.share}%` }} />
              </dd>
            ) : null}
            {n.note ? <dd className="mt-1 text-[12.5px] text-muted-foreground">{n.note}</dd> : null}
            {n.action ? <dd className="mt-auto pt-2">{n.action}</dd> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

// A picture for each kind of next step.
const stepIcons: Record<string, LucideIcon> = {
  rooms: Ruler,
  sizes: Ruler,
  budget: Wallet,
  inspiration: Images,
  schemes: Sofa,
  selections: ListChecks,
  presentation: Presentation,
  approvals: Mail,
  order: ShoppingCart,
  dates: Truck,
  install: CalendarClock,
  invoice: Receipt,
  handover: Check,
};

/**
 * The one thing to do next: an icon for the step, its title and a line about it, one big button, and Show Me How
 * under it. When nothing is waiting on the studio, a quiet line inside the card says so instead of a separate card.
 */
export function NextStepPanel({ step, allClear }: { step: OverviewStep | null; allClear?: boolean }) {
  const Icon = (step && stepIcons[step.key]) ?? Check;
  return (
    <section aria-label="Next step" data-guide="project.next-step" className={cn(card, "rise flex h-full flex-col gap-4 p-5 sm:p-6")}>
      <div className="flex items-start gap-4">
        <span aria-hidden className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", step ? "bg-brand/12 text-brand" : "bg-sage/12 text-sage")}>
          <Icon className="size-6" strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-muted-foreground">Next Step</p>
          <h2 className="mt-0.5 text-[1.4rem] leading-tight sm:text-[1.55rem]">{step ? step.title : "You Are Up to Date"}</h2>
          <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{step ? step.text : "Nothing needs doing at this stage right now."}</p>
        </div>
      </div>
      {step ? (
        <div className="grid justify-items-start gap-1.5 pl-16">
          <Link href={step.href} className="inline-flex h-12 items-center gap-2 rounded-lg bg-foreground px-6 text-[15px] font-medium text-background transition-opacity hover:opacity-90">
            {step.action}
            <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
          </Link>
          <Link href={`/learn/${step.learn}`} className="inline-flex min-h-11 items-center gap-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-0">
            <PlayCircle aria-hidden className="size-3.5" strokeWidth={1.8} />
            Show Me How
          </Link>
        </div>
      ) : null}
      {allClear ? (
        <p data-guide="project.waiting" className="mt-auto inline-flex items-center gap-1.5 border-t border-border/70 pt-3 text-sm font-medium text-sage">
          <Check aria-hidden className="size-4" strokeWidth={2.4} />
          Nothing waiting on you
        </p>
      ) : null}
    </section>
  );
}

/** What is waiting on the studio, one row each, each going to where it can be dealt with. Shown only when not empty. */
export function WaitingPanel({ rows }: { rows: WaitingRow[] }) {
  if (!rows.length) return null;
  return (
    <section aria-labelledby="waiting-heading" data-guide="project.waiting" className={cn(card, "rise h-full p-4 sm:p-5")}>
      <h2 id="waiting-heading" className="flex items-center gap-2 text-[1.15rem] leading-tight">
        <Activity aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
        Waiting on You
        <span className="font-sans text-[13px] text-clay">{rows.reduce((n, r) => n + r.count, 0)} to deal with</span>
      </h2>
      <ul className="-mx-2 mt-2 grid">
        {rows.map((row) => (
          <li key={row.key}>
            <Link href={row.href} className="group flex min-h-12 items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">{row.label}</span>
                <span className="block text-[12.5px] text-muted-foreground">{row.detail}</span>
              </span>
              <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-foreground/80 group-hover:text-foreground">
                {row.action}
                <ChevronRight aria-hidden className="size-4" strokeWidth={1.8} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type RoomGlance = { journey: RoomJourney; spend: string; share: number | null; over: boolean };

/** A small card for each room: how far it has come from inspiration to a render, and its spend against its budget. */
export function RoomsGlance({ rooms, roomsHref }: { rooms: RoomGlance[]; roomsHref: string }) {
  if (!rooms.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No rooms yet.{" "}
        <Link href={roomsHref} className="font-medium text-foreground underline underline-offset-4">
          Add Rooms
        </Link>
      </p>
    );
  }
  return (
    <ul aria-label="Rooms at a glance" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rooms.map(({ journey, spend, share, over }) => {
        const done = journey.steps.filter((s) => s.done).length;
        return (
          <li key={journey.roomId} className={cn(card, "flex min-w-0 flex-col gap-2 p-3.5")}>
            <p className="truncate text-[14.5px] font-semibold">{journey.roomName}</p>
            <ol aria-label={`Steps for the ${journey.roomName}`} className="grid grid-cols-4 gap-1">
              {journey.steps.map((s) => (
                <li key={s.key} className="min-w-0">
                  <span aria-hidden className={cn("block h-1.5 rounded-full", s.done ? "bg-sage" : journey.next?.key === s.key ? "bg-foreground/35" : "bg-muted")} />
                  <span className={cn("mt-1 block truncate text-[11.5px]", s.done ? "text-foreground" : "text-muted-foreground")}>
                    {s.label}
                    <span className="sr-only">{s.done ? ", done" : ", not done yet"}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className={cn("text-[12.5px]", over ? "font-medium text-clay" : "text-muted-foreground")}>{spend}</p>
            {share != null ? (
              <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full rounded-full", over ? "bg-clay" : "bg-foreground/70")} style={{ width: `${share}%` }} />
              </span>
            ) : null}
            <div className="mt-auto pt-1">
              {journey.next ? (
                <Link href={journey.next.href} className="inline-flex items-center gap-1 text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                  {journey.next.action}
                  <ChevronRight aria-hidden className="size-3.5" strokeWidth={1.8} />
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 text-[13px] font-medium text-sage">
                  <Check aria-hidden className="size-3.5" strokeWidth={2.4} />
                  {done === 4 ? "All Four Steps Done" : "Up to Date"}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A compact card in the right rail: a small title, an optional link, then a short list or line. */
export function RailCard({ title, icon: Icon, action, children, id }: { title: string; icon?: LucideIcon; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className={cn(card, "rise p-4")}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[1.05rem] leading-tight">
          {Icon ? <Icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} /> : null}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Label and value rows for the rail, such as Key Dates. A value left out shows Not Set with a link to set it. */
export function RailFacts({ rows }: { rows: { label: string; value: string | null; setHref?: string; note?: string }[] }) {
  return (
    <dl className="grid gap-2 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className="min-w-0 text-right">
            {r.value ? (
              <>
                <span className="font-medium">{r.value}</span>
                {r.note ? <span className="block text-[12px] text-muted-foreground">{r.note}</span> : null}
              </>
            ) : (
              <span className="text-muted-foreground">
                Not Set
                {r.setHref ? (
                  <>
                    {" "}
                    <Link href={r.setHref} className="font-medium text-foreground underline underline-offset-4">
                      Set
                    </Link>
                  </>
                ) : null}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
