"use client";

import { AlertCircle, Bath, Bed, Check, ChevronDown, CircleDashed, Columns3, CookingPot, DoorOpen, LampDesk, LayoutTemplate, LoaderCircle, Sofa, Sparkles, Store, Tv, Utensils, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { proposeRoomSchemes } from "@/app/(app)/projects/scheme-actions";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { Button } from "@/components/ui/button";
import type { RoomSchemeSummary } from "@/lib/schemes/queries";
import { leadTimeText, marginIsLow, percentText, schemeFlags, stockFlags, type SupplierMix, type SupplierMixRow } from "@/lib/schemes/supplier-mix";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";

export type SchemeRoom = { id: string; name: string; type: string | null; budgetCents: number | null };
/** What a room still needs before its schemes will be good, from the room's steps, such as inspiration. */
export type RoomNeed = { text: string; action: string; href: string } | null;

/**
 * Who supplies the schemes. mixes is by scheme id, chosen covers every chosen scheme. Costs and margins in them are
 * already taken out for people who may not see costs (showCosts false). logos is null until logos are set up.
 */
export type SchemeSuppliers = { mixes: Record<string, SupplierMix>; chosen: SupplierMix; logos: Record<string, SupplierMark> | null; showCosts: boolean; marginFloorBps: number };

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

// How a total sits against the room budget: well within, close to it (over 90%), or over.
type Tone = "sage" | "ochre" | "clay";
const toneOf = (cents: number, budget: number): Tone => (cents > budget ? "clay" : cents > budget * 0.9 ? "ochre" : "sage");
const toneText: Record<Tone, string> = { sage: "text-sage", ochre: "text-ochre", clay: "text-clay" };
const toneFill: Record<Tone, string> = { sage: "bg-sage", ochre: "bg-ochre", clay: "bg-clay" };

function fitText(low: number, high: number, budget: number): { text: string; tone: Tone } {
  if (low > budget) return { text: "Over Budget", tone: "clay" };
  if (high > budget) return { text: "Some Over Budget", tone: "ochre" };
  if (high > budget * 0.9) return { text: "Close to Budget", tone: "ochre" };
  return { text: "Within Budget", tone: "sage" };
}

/**
 * The client price against the room budget as a thin bar: solid to the lowest total, lighter on to the highest when
 * there are schemes to compare. Sage within budget, ochre close to it, clay over.
 */
function BudgetBar({ low, high, budget, label }: { low: number; high: number; budget: number | null; label: ReactNode }) {
  if (budget == null || budget <= 0) return <p className="text-sm">{label}</p>;
  const width = (cents: number) => `${Math.min(cents / budget, 1) * 100}%`;
  const fit = fitText(low, high, budget);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className={cn("inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium", toneText[fit.tone])}>
          {fit.tone === "sage" ? <Check aria-hidden className="size-3.5" strokeWidth={2.4} /> : null}
          {fit.text}
        </span>
      </div>
      <div aria-hidden className="relative h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]">
        {high > low ? <span className={cn("absolute inset-y-0 left-0 rounded-full opacity-35", toneFill[toneOf(high, budget)])} style={{ width: width(high) }} /> : null}
        <span className={cn("absolute inset-y-0 left-0 rounded-full", toneFill[toneOf(low, budget)])} style={{ width: width(low) }} />
      </div>
    </div>
  );
}

/** Where a room is up to, as coloured words with an icon. */
function Status({ stage, failed }: { stage: Stage; failed?: boolean }) {
  const [Icon, text, tone] =
    stage === "chosen"
      ? [Check, "Chosen", "text-sage"]
      : stage === "ready"
        ? [Columns3, "Ready to Choose", "text-ochre"]
        : stage === "proposing"
          ? [LoaderCircle, "Being Created", "text-muted-foreground"]
          : failed
            ? [AlertCircle, "Not Made", "text-clay"]
            : [CircleDashed, "Not Started", "text-muted-foreground"];
  return (
    <p className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium", tone)}>
      <Icon aria-hidden className={cn("size-3.5", stage === "proposing" && "motion-safe:animate-spin")} strokeWidth={2.2} />
      {text}
    </p>
  );
}

const card = "flex h-full flex-col overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07]";
const outline = "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium ring-1 ring-inset ring-foreground/20 transition-colors hover:bg-muted";
const textLink = "font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground";

/**
 * The products as one large picture and three small ones, all on white, so the card shows what would be bought.
 * Missing small pictures keep their place, so every card lines up. With no pictures, the room's icon.
 */
function Mosaic({ pictures, room, busy }: { pictures: string[]; room: SchemeRoom; busy?: boolean }) {
  if (!pictures.length) {
    return (
      <div aria-hidden className={cn("flex aspect-[16/10] items-center justify-center bg-muted/60", busy && "animate-pulse motion-reduce:animate-none")}>
        {busy ? null : <RoomIcon room={room} />}
      </div>
    );
  }
  const [hero, ...rest] = pictures;
  return (
    <div aria-hidden className="grid aspect-[16/10] grid-cols-3 grid-rows-3 gap-px bg-border/60">
      <span className="col-span-2 row-span-3 block min-h-0 bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- a supplier's product picture, our stored copy where there is one */}
        <img src={hero} alt="" loading="lazy" className="h-full w-full object-contain p-3" />
      </span>
      {[0, 1, 2].map((i) =>
        rest[i] ? (
          <span key={i} className="block min-h-0 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- a supplier's product picture */}
            <img src={rest[i]} alt="" loading="lazy" className="h-full w-full object-contain p-1.5" />
          </span>
        ) : (
          <span key={i} className="block min-h-0 bg-muted/50" />
        ),
      )}
    </div>
  );
}

// One picture from each scheme in turn, so a room with three schemes shows all three.
const takeTurns = (lists: string[][], count: number) => {
  const out: string[] = [];
  for (let i = 0; out.length < count && lists.some((l) => l[i]); i++) for (const l of lists) if (l[i] && out.length < count) out.push(l[i]);
  return out;
};

/** A supplier's logo tile. Once logos are set up, a supplier with no logo shows its initials. */
function Logo({ row, logos, size = 20 }: { row: Pick<SupplierMixRow, "supplierId" | "name">; logos: SchemeSuppliers["logos"]; size?: 16 | 20 | 24 }) {
  if (!logos) return null;
  return <SupplierLogo name={row.name} mark={logos[row.supplierId] ?? { src: null, background: null }} size={size} />;
}

/** Up to four suppliers' logos, overlapping, then how many suppliers. */
function LogoStack({ rows, logos, size = 20 }: { rows: SupplierMixRow[]; logos: SchemeSuppliers["logos"]; size?: 16 | 20 }) {
  return (
    <span className="inline-flex items-center gap-2">
      {logos && rows.length ? (
        <span className="flex -space-x-1.5">
          {rows.slice(0, 4).map((r) => (
            <span key={r.supplierId} className="inline-flex rounded-[6px] ring-2 ring-card">
              <Logo row={r} logos={logos} size={size} />
            </span>
          ))}
        </span>
      ) : null}
      <span>{rows.length === 1 ? "1 supplier" : `${rows.length} suppliers`}</span>
    </span>
  );
}

/** "Cost $15.1k, Margin 29%", with the margin in clay when it is under the studio's figure. Nothing without costs. */
function CostLine({ cost, margin, floor, className }: { cost: number | null; margin: number | null; floor: number; className?: string }) {
  if (cost == null && margin == null) return null;
  return (
    <span className={className}>
      {cost != null ? `Cost ${shortMoney(cost)}` : null}
      {cost != null && margin != null ? ", " : null}
      {margin != null ? <span className={cn(marginIsLow(margin, floor) && "font-medium text-clay")}>Margin {percentText(margin)}</span> : null}
    </span>
  );
}

/**
 * Where a scheme's products come from: one line for each supplier with its logo, name, place, items, trade cost,
 * client price, margin, lead time and any stock problem in clay, then the totals.
 */
function MixDetail({ mix, suppliers, id }: { mix: SupplierMix; suppliers: SchemeSuppliers; id: string }) {
  const { logos, showCosts, marginFloorBps: floor } = suppliers;
  return (
    <div id={id} className="mt-2 grid gap-2 rounded-lg bg-muted/50 p-3">
      <p className="text-[12px] font-medium text-muted-foreground">Where It Comes From</p>
      <ul className="grid gap-2.5">
        {mix.rows.map((r) => {
          const flags = stockFlags(r);
          const facts = [r.location, r.items === 1 ? "1 item" : `${r.items} items`, r.leadTimeDays != null ? `${leadTimeText(r.leadTimeDays)} lead time` : null].filter(Boolean).join(", ");
          return (
            <li key={r.supplierId} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 text-[13px]">
              <span className="pt-0.5">
                <Logo row={r} logos={logos} size={16} />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block text-[12px] text-muted-foreground">{facts}</span>
                {showCosts ? <CostLine cost={r.costCents} margin={r.marginBps} floor={floor} className="block text-[12px] text-muted-foreground" /> : null}
                {flags.length ? <span className="block text-[12px] font-medium text-clay">{flags.join(", ")}</span> : null}
              </span>
              <span className="font-medium">{shortMoney(r.sellCents)}</span>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-border/70 pt-2 text-[12px] text-muted-foreground">
        {showCosts && mix.totals.costCents != null ? `Cost ${shortMoney(mix.totals.costCents)}, ` : ""}Client {shortMoney(mix.totals.sellCents)}
        {showCosts && mix.totals.marginBps != null ? (
          <>
            , <span className={cn(marginIsLow(mix.totals.marginBps, floor) && "font-medium text-clay")}>Margin {percentText(mix.totals.marginBps)}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** The suppliers' logos as a button that opens Where It Comes From below it. */
function SupplierMixToggle({ mix, suppliers, label }: { mix: SupplierMix | undefined; suppliers: SchemeSuppliers; label: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!mix?.rows.length) return null;
  const problems = mix.rows.reduce((n, r) => n + r.outOfStock + r.discontinued, 0);
  return (
    <div data-guide="schemes.supplier-mix">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="-mx-1 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-1 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11"
      >
        <LogoStack rows={mix.rows} logos={suppliers.logos} />
        {problems ? <span className="font-medium text-clay">, {problems === 1 ? "1 stock problem" : `${problems} stock problems`}</span> : null}
        <ChevronDown aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-180")} strokeWidth={2} />
        <span className="sr-only"> for {label}</span>
      </button>
      {open ? <MixDetail mix={mix} suppliers={suppliers} id={id} /> : null}
    </div>
  );
}

function RoomCard({ base, room, summary, need, suppliers }: { base: string; room: SchemeRoom; summary?: RoomSchemeSummary; need: RoomNeed; suppliers: SchemeSuppliers }) {
  const href = `${base}/rooms/${room.id}/schemes`;
  const stage = stageOf(summary);
  const name = (
    <Link href={href} className="block truncate text-[15px] font-semibold underline-offset-4 hover:underline">
      {room.name}
    </Link>
  );

  if (stage === "ready" && summary) {
    const schemes = summary.schemes.slice(0, 3);
    const prices = schemes.map((s) => s.againstBudgetCents);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const flags = schemeFlags(
      schemes.map((s) => ({ id: s.id, sellCents: s.sellCents, costCents: suppliers.mixes[s.id]?.totals.costCents ?? null, marginBps: suppliers.mixes[s.id]?.totals.marginBps ?? null })),
      suppliers.showCosts,
    );
    return (
      <article className={card}>
        <Mosaic pictures={takeTurns(schemes.map((s) => s.pictures), 4)} room={room} />
        <div className="flex flex-1 flex-col gap-1 p-4">
          <Status stage="ready" />
          {name}
          <p className="text-[13px] text-muted-foreground">
            {summary.ready === 1 ? "1 Scheme to Review" : `${summary.ready} Schemes to Compare`}
            {room.budgetCents != null ? `, budget ${shortMoney(room.budgetCents)}` : ""}
          </p>
          {room.budgetCents != null ? (
            <div className="mt-1">
              <BudgetBar low={low} high={high} budget={room.budgetCents} label={<span className="text-muted-foreground">{low === high ? shortMoney(low) : `${shortMoney(low)} to ${shortMoney(high)}`}</span>} />
            </div>
          ) : null}
          <ul aria-label={`${room.name} schemes`} className="mt-2 grid gap-3 border-t border-border/70 pt-3">
            {schemes.map((s) => {
              const mix = suppliers.mixes[s.id];
              const over = room.budgetCents != null && s.againstBudgetCents > room.budgetCents;
              const schemeFlagsText = flags[s.id]?.join(", ");
              return (
                <li key={s.id} className="grid gap-0.5">
                  <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
                    <Link href={`${base}/schemes/${s.id}`} className="min-w-0 truncate font-medium underline-offset-4 hover:underline">
                      {s.name}
                    </Link>
                    <span className={cn("shrink-0 font-medium", over ? "text-clay" : "text-foreground")}>{shortMoney(s.againstBudgetCents)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-[12px] text-muted-foreground">
                      {suppliers.showCosts ? <CostLine cost={mix?.totals.costCents ?? null} margin={mix?.totals.marginBps ?? null} floor={suppliers.marginFloorBps} /> : null}
                      {schemeFlagsText ? (
                        <>
                          {suppliers.showCosts && (mix?.totals.costCents != null || mix?.totals.marginBps != null) ? <span aria-hidden> · </span> : null}
                          <span className="font-medium text-sage">{schemeFlagsText}</span>
                        </>
                      ) : null}
                    </p>
                    <Link href={`${href}?view=compare`} className="inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-[12.5px] font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted pointer-coarse:h-10">
                      Compare<span className="sr-only"> {s.name} with the other {room.name} schemes</span>
                    </Link>
                  </div>
                  <SupplierMixToggle mix={mix} suppliers={suppliers} label={s.name} />
                </li>
              );
            })}
          </ul>
        </div>
      </article>
    );
  }

  if (stage === "chosen" && summary?.chosen) {
    const pictures = summary.schemes.find((s) => s.id === summary.chosen?.id)?.pictures ?? summary.schemes[0]?.pictures ?? [];
    const spent = summary.chosen.againstBudgetCents;
    const mix = suppliers.mixes[summary.chosen.id];
    return (
      <article className={card}>
        <Mosaic pictures={pictures} room={room} />
        <div className="flex flex-1 flex-col gap-1 p-4">
          <Status stage="chosen" />
          {name}
          <p className="truncate text-[13px] text-muted-foreground">{summary.chosen.name}</p>
          <div className="mt-1">
            <BudgetBar
              low={spent}
              high={spent}
              budget={room.budgetCents}
              label={
                <>
                  <span className="font-medium">{shortMoney(spent)}</span>
                  {room.budgetCents != null ? <span className="text-muted-foreground"> of {shortMoney(room.budgetCents)}</span> : null}
                </>
              }
            />
          </div>
          {suppliers.showCosts ? <CostLine cost={mix?.totals.costCents ?? null} margin={mix?.totals.marginBps ?? null} floor={suppliers.marginFloorBps} className="text-[12px] text-muted-foreground" /> : null}
          <div className="mt-1">
            <SupplierMixToggle mix={mix} suppliers={suppliers} label={`the ${room.name}`} />
          </div>
          <div className="mt-auto pt-3">
            <Link href={href} className={cn("text-sm", textLink)}>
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
        <Mosaic pictures={[]} room={room} busy />
        <div className="flex flex-1 flex-col gap-1 p-4">
          <Status stage="proposing" />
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

  const failed = summary?.state === "failed";
  return (
    <article className={cn(card, "bg-card/70")}>
      <Mosaic pictures={[]} room={room} />
      <div className="flex flex-1 flex-col gap-1 p-4">
        <Status stage="none" failed={failed} />
        {name}
        {failed ? (
          <p className="text-[13px] text-clay">The last try was not made.</p>
        ) : need ? (
          <p className="text-[13px] text-muted-foreground">
            {need.text}.{" "}
            <Link href={need.href} className={cn("text-foreground", textLink)}>
              {need.action}
            </Link>
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">Ready for schemes.</p>
        )}
        <div className="mt-auto pt-3">
          <Link href={href} className={cn(outline, "w-full")}>
            {failed ? "Try Again" : "Create Schemes"}
            <span className="sr-only"> for the {room.name}</span>
          </Link>
        </div>
      </div>
    </article>
  );
}

/**
 * Every supplier across the chosen schemes: where they are, how many items, cost, client price, margin and lead
 * time, with a link to each supplier and to start a request with them on Orders. Costs only for people who see them.
 */
function SupplierTable({ base, suppliers }: { base: string; suppliers: SchemeSuppliers }) {
  const { chosen: mix, logos, showCosts, marginFloorBps: floor } = suppliers;
  if (!mix.rows.length) {
    return <p className="text-sm text-muted-foreground">No scheme is chosen yet. Choose a scheme for a room and its suppliers show here.</p>;
  }
  const head = "px-3 py-2 text-left text-[12px] font-medium text-muted-foreground";
  const num = "px-3 py-2.5 text-right";
  return (
    <div data-guide="schemes.supplier-table" className="overflow-x-auto rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07]">
      <table className="w-full min-w-[44rem] text-[13.5px]">
        <caption className="sr-only">Suppliers across the chosen schemes</caption>
        <thead className="border-b border-border/70">
          <tr>
            <th scope="col" className={head}>
              Supplier
            </th>
            <th scope="col" className={head}>
              Location
            </th>
            <th scope="col" className={cn(head, "text-right")}>
              Items
            </th>
            {showCosts ? (
              <th scope="col" className={cn(head, "text-right")}>
                Cost
              </th>
            ) : null}
            <th scope="col" className={cn(head, "text-right")}>
              Client
            </th>
            {showCosts ? (
              <th scope="col" className={cn(head, "text-right")}>
                Margin
              </th>
            ) : null}
            <th scope="col" className={head}>
              Lead Time
            </th>
            {showCosts ? (
              <th scope="col" className={head}>
                <span className="sr-only">Order</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {mix.rows.map((r) => {
            const flags = stockFlags(r);
            return (
              <tr key={r.supplierId}>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <Logo row={r} logos={logos} size={24} />
                    <span className="min-w-0">
                      <Link href={`/suppliers/${r.supplierId}`} className="block truncate font-medium underline-offset-4 hover:underline">
                        {r.name}
                      </Link>
                      {flags.length ? <span className="block text-[12px] font-medium text-clay">{flags.join(", ")}</span> : null}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">{r.location ?? ""}</td>
                <td className={num}>{r.items}</td>
                {showCosts ? <td className={num}>{r.costCents != null ? shortMoney(r.costCents) : "Not known"}</td> : null}
                <td className={cn(num, "font-medium")}>{shortMoney(r.sellCents)}</td>
                {showCosts ? <td className={cn(num, marginIsLow(r.marginBps, floor) && "font-medium text-clay")}>{r.marginBps != null ? percentText(r.marginBps) : "Not known"}</td> : null}
                <td className="px-3 py-2.5 text-muted-foreground">{r.leadTimeDays != null ? leadTimeText(r.leadTimeDays) : "Not set"}</td>
                {showCosts ? (
                  <td className="px-3 py-2.5 text-right">
                    <Link href={`${base}/orders#supplier-${r.supplierId}`} className={cn("whitespace-nowrap text-[13px]", textLink)}>
                      Start a Request<span className="sr-only"> with {r.name}</span>
                    </Link>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-border/70 text-muted-foreground">
          <tr>
            <th scope="row" colSpan={2} className="px-3 py-2.5 text-left text-[12.5px] font-medium">
              {mix.rows.length === 1 ? "1 supplier" : `${mix.rows.length} suppliers`}
            </th>
            <td className={num}>{mix.totals.items}</td>
            {showCosts ? <td className={num}>{mix.totals.costCents != null ? shortMoney(mix.totals.costCents) : ""}</td> : null}
            <td className={cn(num, "font-medium text-foreground")}>{shortMoney(mix.totals.sellCents)}</td>
            {showCosts ? <td className={cn(num, marginIsLow(mix.totals.marginBps, floor) && "font-medium text-clay")}>{mix.totals.marginBps != null ? percentText(mix.totals.marginBps) : ""}</td> : null}
            <td colSpan={showCosts ? 2 : 1} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Where every room is up to with its schemes, as a grid of room cards: rooms ready to choose first, then chosen,
 * then being created, then not started. Figures and one action to create schemes for every room still without
 * them sit above, with chips to show one kind of room at a time and a switch to list the chosen schemes' suppliers.
 */
export function RoomSchemeList({ base, projectId, rooms, summaries, needs = {}, projectBudgetCents, suppliers }: { base: string; projectId: string; rooms: SchemeRoom[]; summaries: Record<string, RoomSchemeSummary>; needs?: Record<string, RoomNeed>; projectBudgetCents: number | null; suppliers: SchemeSuppliers }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [bySupplier, setBySupplier] = useState(false);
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
  const { totals } = suppliers.chosen;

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
  const chip = (on: boolean) => cn("inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-10", on ? "bg-foreground font-medium text-background" : "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground");

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl data-guide="schemes.overview-stats" className={cn("grid flex-1 grid-cols-1 gap-2.5 min-[480px]:grid-cols-3", suppliers.showCosts ? "lg:max-w-5xl lg:grid-cols-5" : "sm:max-w-2xl")}>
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
          {suppliers.showCosts ? (
            <>
              <div className={tile}>
                <dt className="text-[12.5px] text-muted-foreground">Total Cost of Chosen</dt>
                <dd className="mt-0.5 text-lg font-medium">{totals.costCents != null ? shortMoney(totals.costCents) : "Not Yet"}</dd>
              </div>
              <div className={tile}>
                <dt className="text-[12.5px] text-muted-foreground">Overall Margin</dt>
                <dd className={cn("mt-0.5 text-lg font-medium", marginIsLow(totals.marginBps, suppliers.marginFloorBps) && "text-clay")}>
                  {totals.marginBps != null ? percentText(totals.marginBps) : "Not Yet"}
                  {totals.marginBps != null ? <span className="text-sm font-normal text-muted-foreground"> before GST</span> : null}
                </dd>
              </div>
            </>
          ) : null}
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        {bySupplier ? (
          <h2 className="font-sans text-[15px] font-semibold tracking-normal">Suppliers Across the Chosen Schemes</h2>
        ) : (
          <div role="group" aria-label="Show rooms" className="flex flex-wrap gap-1.5">
            {filters.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={chip(filter === f.key)}>
                {f.label}
                <span className={filter === f.key ? "text-background/75" : "text-muted-foreground"}>{count(f.key)}</span>
              </button>
            ))}
          </div>
        )}
        <button type="button" role="switch" aria-checked={bySupplier} onClick={() => setBySupplier((v) => !v)} data-guide="schemes.group-by-supplier" className={chip(bySupplier)}>
          <Store aria-hidden className="size-4" strokeWidth={1.7} />
          Group by Supplier
        </button>
      </div>

      {bySupplier ? (
        <SupplierTable base={base} suppliers={suppliers} />
      ) : shown.length ? (
        <ul aria-label="Room schemes" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {shown.map((r) => (
            <li key={r.id}>
              <RoomCard base={base} room={r} summary={summaries[r.id]} need={needs[r.id] ?? null} suppliers={suppliers} />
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
