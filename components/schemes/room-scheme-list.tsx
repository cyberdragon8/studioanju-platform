"use client";

import { Bath, Bed, Check, CookingPot, DoorOpen, LampDesk, LayoutTemplate, Sofa, Sparkles, Tv, Utensils, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { proposeRoomSchemes } from "@/app/(app)/projects/scheme-actions";
import { Button } from "@/components/ui/button";
import type { RoomSchemeSummary } from "@/lib/schemes/queries";
import { cn } from "@/lib/utils";

export type SchemeRoom = { id: string; name: string; type: string | null; budgetCents: number | null };
/** What a room still needs before its schemes will be good, from the room's steps, such as inspiration. */
export type RoomNeed = { text: string; action: string; href: string } | null;

type Stage = "ready" | "chosen" | "proposing" | "none";
const stageOf = (s: RoomSchemeSummary | undefined): Stage => (s?.state === "ready" ? "ready" : s?.state === "chosen" ? "chosen" : s?.state === "proposing" ? "proposing" : "none");
const order: Stage[] = ["ready", "chosen", "proposing", "none"];
const filters = [
  { key: "all", label: "All" },
  { key: "ready", label: "Ready to Choose" },
  { key: "chosen", label: "Chosen" },
  { key: "none", label: "Not Started" },
] as const;
type Filter = (typeof filters)[number]["key"];

/** Whole dollars, and thousands as "$13.4k", for the overview. Never cents. */
export function shortMoney(cents: number) {
  const dollars = Math.round(cents / 100);
  if (Math.abs(dollars) < 1000) return `$${dollars.toLocaleString("en-AU")}`;
  const k = dollars / 1000;
  return `$${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
}

// A picture for each kind of room, matched on its type or its name.
const roomIcons: [RegExp, LucideIcon][] = [
  [/bed|nursery/, Bed],
  [/kitchen|butler|pantry/, CookingPot],
  [/dining/, Utensils],
  [/bath|ensuite|powder|laundry/, Bath],
  [/office|study/, LampDesk],
  [/entry|hall|foyer/, DoorOpen],
  [/media|theatre|rumpus/, Tv],
  [/living|lounge|family|sitting/, Sofa],
];

function RoomIcon({ room }: { room: SchemeRoom }) {
  const text = `${room.type ?? ""} ${room.name}`.toLowerCase();
  const index = roomIcons.findIndex(([pattern]) => pattern.test(text));
  const props = { className: "size-9 text-foreground/35", strokeWidth: 1.4, "aria-hidden": true } as const;
  if (index < 0) return <LayoutTemplate {...props} />;
  const [, Shape] = roomIcons[index];
  return <Shape {...props} />;
}

function Fit({ low, high, budget }: { low: number; high: number; budget: number | null }) {
  if (budget == null) return null;
  const within = high <= budget;
  const over = low > budget;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[12.5px] font-medium", within ? "text-sage" : over ? "text-clay" : "text-muted-foreground")}>
      {within ? <Check aria-hidden className="size-3.5" strokeWidth={2.4} /> : null}
      {within ? "Within Budget" : over ? "Over Budget" : "Some Within Budget"}
    </span>
  );
}

const card = "flex h-full flex-col overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07]";
const primary = "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90";
const outline = "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium ring-1 ring-inset ring-foreground/20 transition-colors hover:bg-muted";

/** Up to four of a scheme's products, each on white, so the tile shows what would actually be bought. */
function Products({ pictures, className }: { pictures: string[]; className?: string }) {
  if (!pictures.length) return null;
  return (
    <span className={cn("grid h-full w-full gap-px bg-border/60", pictures.length > 1 ? "grid-cols-2" : "grid-cols-1", className)}>
      {pictures.map((src, i) => (
        <span key={`${src}-${i}`} className="block min-h-0 bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a supplier's product picture */}
          <img src={src} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
        </span>
      ))}
    </span>
  );
}

function RoomCard({ base, room, summary, need }: { base: string; room: SchemeRoom; summary?: RoomSchemeSummary; need: RoomNeed }) {
  const href = `${base}/rooms/${room.id}/schemes`;
  const stage = stageOf(summary);
  const name = (
    <Link href={href} className="block truncate text-[15px] font-semibold underline-offset-4 hover:underline">
      {room.name}
    </Link>
  );

  if (stage === "ready" && summary) {
    const prices = summary.schemes.map((s) => s.againstBudgetCents);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    return (
      <article className={card}>
        <div aria-hidden className="grid grid-cols-3 gap-0.5 bg-muted">
          {summary.schemes.slice(0, 3).map((s) => (
            <span key={s.id} className="block aspect-[4/5] bg-white">
              <Products pictures={s.pictures} />
            </span>
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-1 p-4">
          {name}
          <p className="text-[13px] text-muted-foreground">
            {summary.ready === 1 ? "1 Scheme to Review" : `${summary.ready} Schemes to Compare`}
            {room.budgetCents != null ? `, budget ${shortMoney(room.budgetCents)}` : ""}
          </p>
          <ul aria-label={`${room.name} schemes`} className="mt-1.5 grid gap-1 border-t border-border/70 pt-2 text-[13px]">
            {summary.schemes.slice(0, 3).map((s) => {
              const over = room.budgetCents != null && s.againstBudgetCents > room.budgetCents;
              return (
                <li key={s.id} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{s.name}</span>
                  <span className={cn("shrink-0 font-medium", over ? "text-clay" : "text-foreground")}>{shortMoney(s.againstBudgetCents)}</span>
                </li>
              );
            })}
          </ul>
          <Fit low={low} high={high} budget={room.budgetCents} />
          <div className="mt-auto pt-3">
            <Link href={`${href}?view=compare`} className={cn(primary, "w-full")}>
              Compare and Choose
            </Link>
          </div>
        </div>
      </article>
    );
  }

  if (stage === "chosen" && summary?.chosen) {
    const pictures = summary.schemes.find((s) => s.id === summary.chosen?.id)?.pictures ?? summary.schemes[0]?.pictures ?? [];
    const spent = summary.chosen.againstBudgetCents;
    return (
      <article className={card}>
        <div className="relative aspect-[16/10] bg-muted">
          <Products pictures={pictures} />
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-card/95 px-2 py-1 text-[12px] font-semibold text-sage shadow-sm">
            <Check aria-hidden className="size-3.5" strokeWidth={2.6} />
            Chosen
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-1 p-4">
          {name}
          <p className="truncate text-[13px] text-muted-foreground">{summary.chosen.name}</p>
          <p className="text-sm">
            <span className="font-medium">{shortMoney(spent)}</span>
            {room.budgetCents != null ? <span className="text-muted-foreground"> of {shortMoney(room.budgetCents)}</span> : null}
          </p>
          <Fit low={spent} high={spent} budget={room.budgetCents} />
          <div className="mt-auto pt-3">
            <Link href={href} className="text-sm font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
              Change<span className="sr-only"> the {room.name} scheme</span>
            </Link>
          </div>
        </div>
      </article>
    );
  }

  if (stage === "proposing") {
    return (
      <article className={card} aria-busy>
        <div aria-hidden className="aspect-[16/10] animate-pulse bg-muted motion-reduce:animate-none" />
        <div className="flex flex-1 flex-col gap-1 p-4">
          {name}
          <p role="status" className="text-[13px] text-muted-foreground">
            Creating, about a few minutes
          </p>
          <div className="mt-auto pt-3">
            <Link href={href} className={cn(outline, "w-full")}>
              View Progress
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className={cn(card, "bg-card/70")}>
      <div aria-hidden className="flex aspect-[16/10] items-center justify-center bg-muted/60">
        <RoomIcon room={room} />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        {name}
        {summary?.state === "failed" ? (
          <p className="text-[13px] text-clay">The last try was not made.</p>
        ) : need ? (
          <p className="text-[13px] text-muted-foreground">
            {need.text}.{" "}
            <Link href={need.href} className="font-medium text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
              {need.action}
            </Link>
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">Ready for schemes.</p>
        )}
        <div className="mt-auto pt-3">
          <Link href={href} className={cn(outline, "w-full")}>
            {summary?.state === "failed" ? "Try Again" : "Create Schemes"}
            <span className="sr-only"> for the {room.name}</span>
          </Link>
        </div>
      </div>
    </article>
  );
}

/**
 * Where every room is up to with its schemes, as a grid of room cards: rooms ready to choose first, then chosen,
 * then being created, then not started. Figures and one action to create schemes for every room still without
 * them sit above, with chips to show one kind of room at a time.
 */
export function RoomSchemeList({ base, projectId, rooms, summaries, needs = {}, projectBudgetCents }: { base: string; projectId: string; rooms: SchemeRoom[]; summaries: Record<string, RoomSchemeSummary>; needs?: Record<string, RoomNeed>; projectBudgetCents: number | null }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const stage = (r: SchemeRoom) => stageOf(summaries[r.id]);
  const sorted = [...rooms].sort((a, b) => order.indexOf(stage(a)) - order.indexOf(stage(b)));
  const count = (key: Filter) => (key === "all" ? rooms.length : rooms.filter((r) => stage(r) === key).length);
  const shown = filter === "all" ? sorted : sorted.filter((r) => stage(r) === filter);
  const withSchemes = rooms.filter((r) => stage(r) !== "none").length;
  const chosen = rooms.filter((r) => stage(r) === "chosen");
  const chosenTotal = chosen.reduce((sum, r) => sum + (summaries[r.id]?.chosen?.againstBudgetCents ?? 0), 0);
  const remaining = rooms.filter((r) => stage(r) === "none");
  const over = projectBudgetCents != null && chosenTotal > projectBudgetCents;

  // Schemes are started one room after another, each with the same action as the room's own page.
  const createAll = async () => {
    setConfirming(false);
    setProgress({ done: 0, total: remaining.length });
    let failed = 0;
    for (const [i, r] of remaining.entries()) {
      const result = await proposeRoomSchemes(projectId, r.id, { steer: "" }).catch(() => null);
      if (!result?.ok) failed += 1;
      setProgress({ done: i + 1, total: remaining.length });
    }
    setProgress(null);
    if (failed) toast.error(`${failed === 1 ? "1 room" : `${failed} rooms`} could not be started. Try those from the room.`);
    else toast.success("Creating schemes. Each room takes a few minutes.");
    router.refresh();
  };

  const tile = "rounded-xl bg-background/60 px-4 py-3 ring-1 ring-foreground/[0.07]";

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="grid flex-1 grid-cols-1 gap-2.5 min-[480px]:grid-cols-3 sm:max-w-2xl">
          <div className={tile}>
            <dt className="text-[12.5px] text-muted-foreground">Rooms With Schemes</dt>
            <dd className="mt-0.5 text-lg font-medium">
              {withSchemes} of {rooms.length}
            </dd>
          </div>
          <div className={tile}>
            <dt className="text-[12.5px] text-muted-foreground">Chosen</dt>
            <dd className="mt-0.5 text-lg font-medium">
              {chosen.length} of {rooms.length}
            </dd>
          </div>
          <div className={tile}>
            <dt className="text-[12.5px] text-muted-foreground">Total of Chosen</dt>
            <dd className={cn("mt-0.5 text-lg font-medium", over && "text-clay")}>
              {shortMoney(chosenTotal)}
              {projectBudgetCents != null ? <span className="text-sm font-normal text-muted-foreground"> of {shortMoney(projectBudgetCents)}</span> : null}
            </dd>
          </div>
        </dl>
        {remaining.length ? (
          <div className="grid justify-items-end gap-2">
            {progress ? (
              <p role="status" className="text-sm text-muted-foreground">
                Starting {progress.done} of {progress.total}
              </p>
            ) : confirming ? (
              <div role="group" aria-label="Confirm creating schemes" className="grid max-w-sm gap-2 rounded-xl bg-card p-3 text-sm shadow-[var(--shadow-soft)] ring-1 ring-foreground/10">
                <p>Create three schemes for {remaining.length === 1 ? "1 room" : `${remaining.length} rooms`}? They are made in the background, a few minutes for each room.</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" onClick={createAll}>
                    Create {remaining.length === 1 ? "1 Room" : `${remaining.length} Rooms`}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" onClick={() => setConfirming(true)}>
                <Sparkles aria-hidden className="size-4" strokeWidth={1.7} />
                {withSchemes ? "Create Schemes for Remaining Rooms" : "Create Schemes for All Rooms"}
              </Button>
            )}
          </div>
        ) : null}
      </div>

      <div role="group" aria-label="Show rooms" className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn("inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-10", filter === f.key ? "bg-foreground font-medium text-background" : "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground")}
          >
            {f.label}
            <span className={filter === f.key ? "text-background/75" : "text-muted-foreground"}>{count(f.key)}</span>
          </button>
        ))}
      </div>

      {shown.length ? (
        <ul aria-label="Room schemes" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {shown.map((r) => (
            <li key={r.id}>
              <RoomCard base={base} room={r} summary={summaries[r.id]} need={needs[r.id] ?? null} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No rooms here.{" "}
          <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => setFilter("all")}>
            Show All Rooms
          </button>
        </p>
      )}
    </div>
  );
}
