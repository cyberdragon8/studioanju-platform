import { Activity, ArrowRight, CalendarClock, Camera, Check, ChevronRight, Images, ListChecks, Mail, Pencil, PlayCircle, Plus, Presentation, Receipt, House, Ruler, ShoppingCart, Sofa, Truck, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { type OverviewStep, type Phase, type WaitingRow } from "@/lib/projects/overview";
import { formatMoney } from "@/lib/pricing/money";
import type { RoomJourney } from "@/lib/projects/room-journey";
import { cn } from "@/lib/utils";
import { StageSteps } from "./stage-steps";
import { quietAction, smallAction } from "./workspace/ui";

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

/**
 * The six steps of a project under the name Project Stage, with the current one filled and earlier ones ticked.
 * Change at the right end, or a click on a step, moves the project there after a quick check.
 */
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
  const options = step?.more?.length ? step.more : null;
  return (
    <section aria-label="Next step" data-guide="project.next-step" className={cn(card, "rise flex h-full flex-col p-5 sm:p-6")}>
      <div className="flex items-start gap-4">
        <span aria-hidden className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", step ? "bg-brand/12 text-brand" : "bg-sage/12 text-sage")}>
          <Icon className="size-5" strokeWidth={1.7} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Next Step</p>
          <h2 className="mt-1 text-[1.4rem] leading-tight sm:text-[1.55rem]">{step ? step.title : "You Are Up to Date"}</h2>
          <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-muted-foreground">{step ? step.text : "Nothing needs doing at this stage right now."}</p>
        </div>
        {step ? (
          <Link href={`/learn/${step.learn}`} className={cn(smallAction, "shrink-0 max-sm:hidden")}>
            <PlayCircle aria-hidden />
            Show Me How
          </Link>
        ) : null}
      </div>
      {step ? (
        options ? (
          <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
            <Link href={step.href} className="group flex min-h-[3.75rem] items-center gap-3 rounded-xl bg-foreground px-4 py-2.5 text-background transition-opacity hover:opacity-90">
              <Pencil aria-hidden className="size-4 shrink-0 opacity-80" strokeWidth={1.8} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium leading-5">{step.action}</span>
                {step.actionHint ? <span className="block truncate text-[12px] leading-4 opacity-70">{step.actionHint}</span> : null}
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" strokeWidth={1.8} />
            </Link>
            {options.map((m) => {
              const MoreIcon = m.icon === "plan" ? Ruler : House;
              return (
                <Link key={m.href + m.label} href={m.href} className="group flex min-h-[3.75rem] items-center gap-3 rounded-xl bg-card px-4 py-2.5 ring-1 ring-foreground/[0.1] transition-colors hover:bg-muted/60 hover:ring-foreground/20">
                  <MoreIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium leading-5">{m.label}</span>
                    <span className="block truncate text-[12px] leading-4 text-muted-foreground">{m.hint}</span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" strokeWidth={1.8} />
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2 pl-15">
            <Link href={step.href} className="inline-flex h-10 items-center gap-2 rounded-lg bg-foreground px-5 text-[14px] font-medium text-background transition-opacity hover:opacity-90">
              {step.action}
              <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
            </Link>
          </div>
        )
      ) : null}
      {step ? (
        <Link href={`/learn/${step.learn}`} className={cn(smallAction, "mt-3 self-start sm:hidden")}>
          <PlayCircle aria-hidden />
          Show Me How
        </Link>
      ) : null}
      {allClear ? (
        <p data-guide="project.waiting" className="mt-5 inline-flex items-center gap-1.5 border-t border-border/70 pt-3 text-[13px] text-sage">
          <Check aria-hidden className="size-4" strokeWidth={2.2} />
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

export type RoomCard = { journey: RoomJourney; spend: { selectedCents: number; budgetCents: number } | null };
export type RoomGlance = { total: number; rooms: RoomCard[] };

// A picture for each room step's button.
const roomStepIcons: Record<string, LucideIcon> = { inspiration: Images, schemes: Sofa, choose: ListChecks, render: Camera };

// A part of a room card that is also a link: a calm tint on hover and a ring for the keyboard.
const cardLink = "rounded-md outline-none transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * One card for each room: its name, its four steps as short bars with their names under them, its spend against its
 * budget, and one small button for its next step pinned to the bottom, so cards in a row line up. The name opens the
 * room on Rooms, each step opens that step for the room, and the spend opens the room's line on Budget.
 */
export function RoomsGlance({ rooms, roomsHref, budgetHref }: { rooms: RoomGlance; roomsHref: string; budgetHref: string }) {
  if (!rooms.total) {
    return (
      <div className={cn(card, "flex flex-wrap items-center justify-between gap-3 p-4")}>
        <p className="text-sm text-muted-foreground">No rooms yet.</p>
        <Link href={roomsHref} className={smallAction}>
          <Plus aria-hidden />
          Add Rooms
        </Link>
      </div>
    );
  }
  return (
    <ul aria-label="Rooms at a glance" data-guide="overview.rooms" className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))]">
      {rooms.rooms.map(({ journey, spend }) => {
        const next = journey.next;
        const NextIcon = next ? roomStepIcons[next.key] ?? ArrowRight : Check;
        const over = spend ? spend.selectedCents > spend.budgetCents : false;
        const share = spend && spend.budgetCents > 0 ? Math.min(100, Math.round((spend.selectedCents / spend.budgetCents) * 100)) : over ? 100 : 0;
        return (
          <li key={journey.roomId} className={cn(card, "flex min-w-0 flex-col gap-3 p-4")}>
            <p className="text-[15px] font-semibold leading-snug">
              <Link href={`${roomsHref}?room=${journey.roomId}`} aria-label={`Open the ${journey.roomName} on Rooms`} className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/60">
                {journey.roomName}
              </Link>
            </p>
            <ol aria-label={`Steps for the ${journey.roomName}`} className="grid grid-cols-4 gap-1.5">
              {journey.steps.map((st) => (
                <li key={st.key} className="min-w-0">
                  <Link
                    href={st.pageHref}
                    aria-label={`${st.label} for ${journey.roomName}, ${st.done ? "done" : "still to do"}`}
                    className={cn(cardLink, "-mx-0.5 -my-1 grid gap-1 px-0.5 py-1")}
                  >
                    <span aria-hidden className={cn("block h-1.5 rounded-full", st.done ? "bg-sage" : next?.key === st.key ? "bg-foreground/35" : "bg-muted")} />
                    <span className={cn("text-[11px] leading-tight", st.done ? "text-foreground" : "text-muted-foreground")}>{st.label}</span>
                  </Link>
                </li>
              ))}
            </ol>
            {spend ? (
              <Link
                href={`${budgetHref}#room-${journey.roomId}`}
                aria-label={`Budget for ${journey.roomName}, ${formatMoney(spend.selectedCents)} of ${formatMoney(spend.budgetCents)}${over ? ", over budget" : ""}`}
                className={cn(cardLink, "-mx-1.5 -my-1 grid gap-1 px-1.5 py-1")}
              >
                <span className={cn("text-[13px]", over ? "font-medium text-destructive" : "text-muted-foreground")}>
                  <span className={over ? undefined : "font-medium text-foreground"}>{formatMoney(spend.selectedCents)}</span> of {formatMoney(spend.budgetCents)}
                </span>
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full rounded-full", over ? "bg-destructive" : "bg-foreground")} style={{ width: `${share}%` }} />
                </span>
              </Link>
            ) : null}
            <div className="mt-auto pt-1">
              {next ? (
                <Link href={next.href} className={smallAction}>
                  <NextIcon aria-hidden />
                  {next.short}
                  <span className="sr-only">{` for the ${journey.roomName}`}</span>
                </Link>
              ) : (
                <span className="inline-flex h-8 items-center gap-1.5 text-[13px] font-medium text-sage">
                  <NextIcon aria-hidden className="size-3.5" strokeWidth={2.4} />
                  All Done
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

/**
 * Label and value rows for the rail, such as Key Dates. A value left out shows a small outlined button to set it,
 * such as Set Date; a value that is set has a small pencil button to change it.
 */
export function RailFacts({ rows }: { rows: { label: string; value: string | null; setHref?: string; setLabel?: string; note?: string }[] }) {
  return (
    <dl className="grid gap-1.5 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex min-h-8 items-center justify-between gap-3">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className="flex min-w-0 items-center justify-end gap-1 text-right">
            {r.value ? (
              <>
                <span className="min-w-0">
                  <span className="font-medium">{r.value}</span>
                  {r.note ? <span className="block text-[12px] text-muted-foreground">{r.note}</span> : null}
                </span>
                {r.setHref ? (
                  <Link href={r.setHref} title={`Change ${r.label}`} aria-label={`Change ${r.label}`} className={cn(quietAction, "-mr-1.5 w-8 px-0")}>
                    <Pencil aria-hidden />
                  </Link>
                ) : null}
              </>
            ) : r.setHref ? (
              <Link href={r.setHref} className={smallAction} aria-label={`${r.setLabel ?? "Set"}: ${r.label}`}>
                <Plus aria-hidden />
                {r.setLabel ?? "Set"}
              </Link>
            ) : (
              <span className="text-muted-foreground">Not Set</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
