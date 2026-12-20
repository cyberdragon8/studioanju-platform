"use client";

import { AlertCircle, Bath, Bed, Check, ChevronDown, CircleDashed, Columns3, CookingPot, DoorOpen, LampDesk, LayoutTemplate, LoaderCircle, Sofa, Sparkles, Store, Tv, Utensils, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { proposeRoomSchemes } from "@/app/(app)/projects/scheme-actions";
import { quietAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import type { CatalogueCard } from "@/components/catalogue/product-grid";
import { QuickViewPanel } from "@/components/catalogue/quick-view";
import { POA_LABEL } from "@/lib/pricing/poa";
import type { Spot } from "@/lib/schemes/item-labels";
import type { RoomSchemeSummary } from "@/lib/schemes/queries";
import { ITEMS_SHOWN, type SchemeItem } from "@/lib/schemes/scheme-items";
import { leadTimeText, marginIsLow, percentText, schemeFlags, stockFlags, type SupplierMix, type SupplierMixRow } from "@/lib/schemes/supplier-mix";
import { supplierInitials, type SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";

export type SchemeRoom = { id: string; name: string; type: string | null; budgetCents: number | null };
/** What a room still needs before its schemes will be good, from the room's steps, such as inspiration. */
export type RoomNeed = { text: string; action: string; href: string } | null;

/**
 * Who supplies the schemes. mixes is by scheme id, chosen covers every chosen scheme. Costs and margins in them are
 * already taken out for people who may not see costs (showCosts false). logos is null until logos are set up.
 */
export type SchemeSuppliers = { mixes: Record<string, SupplierMix>; items: Record<string, SchemeItem[]>; chosen: SupplierMix; logos: Record<string, SupplierMark> | null; showCosts: boolean; marginFloorBps: number };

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

/** The client price against the room budget: "$21.3k of $29.8k" and how it sits, over a slim bar. */
function Budget({ low, high, budget }: { low: number; high: number; budget: number | null }) {
  const amount = low === high ? shortMoney(low) : `${shortMoney(low)} to ${shortMoney(high)}`;
  if (budget == null || budget <= 0) {
    return (
      <p className="text-[13px]">
        <span className="font-medium">{amount}</span> <span className="text-muted-foreground">, no room budget</span>
      </p>
    );
  }
  const width = (cents: number) => `${Math.min(cents / budget, 1) * 100}%`;
  const fit = fitText(low, high, budget);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0 truncate">
          <span className="font-medium">{amount}</span>
          <span className="text-muted-foreground"> of {shortMoney(budget)}</span>
        </span>
        <span className={cn("shrink-0 text-[12px] font-medium", toneText[fit.tone])}>{fit.text}</span>
      </div>
      <div aria-hidden className="relative h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
        {high > low ? <span className={cn("absolute inset-y-0 left-0 rounded-full opacity-35", toneFill[toneOf(high, budget)])} style={{ width: width(high) }} /> : null}
        <span className={cn("absolute inset-y-0 left-0 rounded-full", toneFill[toneOf(low, budget)])} style={{ width: width(low) }} />
      </div>
    </div>
  );
}

/** Where a room is up to, as small coloured words with an icon. */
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
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-[12px] font-medium", tone)}>
      <Icon aria-hidden className={cn("size-3.5", stage === "proposing" && "motion-safe:animate-spin")} strokeWidth={2.2} />
      {text}
    </span>
  );
}

const card = "flex h-full w-full flex-col overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07]";
const textLink = "font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground";
const tag = "inline-flex h-5 items-center rounded px-1.5 text-[11px] font-medium leading-none";

/**
 * A strip of pictures 180px high: a large one on the left and two small ones stacked on the right, 4px apart. A
 * room picture fills its space. Product cut-outs sit whole on a soft warm ground, their white blended away. On a
 * room picture, items its description places carry their number from the Items list, highlighted together.
 */
function PictureStrip({ room, roomPicture, products, busy, labels = [], hover = null, onHover }: { room: SchemeRoom; roomPicture?: string | null; products: string[]; busy?: boolean; labels?: { id: string; number: number; spot: Spot }[]; hover?: string | null; onHover?: (id: string | null) => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [frame, setFrame] = useState<{ w: number; h: number; nw: number; nh: number } | null>(null);
  const measure = (img?: HTMLImageElement | null) => {
    const el = box.current;
    const picture = img ?? el?.querySelector("img");
    if (el && picture?.naturalWidth) setFrame({ w: el.clientWidth, h: el.clientHeight, nw: picture.naturalWidth, nh: picture.naturalHeight });
  };
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => measure());
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const hero = roomPicture ?? products[0] ?? null;
  const thumbs = (roomPicture ? products : products.slice(1)).slice(0, 2);
  if (!hero) {
    return (
      <div aria-hidden className={cn("flex h-[180px] shrink-0 items-center justify-center bg-muted/60", busy && "animate-pulse motion-reduce:animate-none")}>
        {busy ? null : <RoomIcon room={room} />}
      </div>
    );
  }
  const product = (src: string, padding: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- a supplier's product picture, our stored copy where there is one
    <img src={src} alt="" loading="lazy" className={cn("h-full w-full object-contain mix-blend-multiply", padding)} />
  );
  // Where a spot on the whole picture lands once it is cropped to fill the box. Spots cropped away are not shown.
  const place = (spot: Spot) => {
    if (!frame) return null;
    const scale = Math.max(frame.w / frame.nw, frame.h / frame.nh);
    const x = (frame.w - frame.nw * scale) / 2 + spot.x * frame.nw * scale;
    const y = (frame.h - frame.nh * scale) / 2 + spot.y * frame.nh * scale;
    return x < 10 || y < 10 || x > frame.w - 10 || y > frame.h - 10 ? null : { left: x, top: y };
  };
  return (
    <div className="grid h-[180px] shrink-0 grid-cols-3 grid-rows-2 gap-1">
      <span ref={box} className={cn("relative col-span-2 row-span-2 block min-h-0 overflow-hidden", roomPicture ? "bg-muted" : "bg-[#f6f4f0]")}>
        {roomPicture ? (
          // eslint-disable-next-line @next/next/no-img-element -- our own render of the room
          <img src={roomPicture} alt="" loading="lazy" onLoad={(e) => measure(e.currentTarget)} className="h-full w-full object-cover" />
        ) : (
          product(hero, "p-3")
        )}
        {roomPicture
          ? labels.map((l) => {
              const at = place(l.spot);
              if (!at) return null;
              return (
                <span
                  key={l.id}
                  aria-hidden
                  onMouseEnter={() => onHover?.(l.id)}
                  onMouseLeave={() => onHover?.(null)}
                  style={at}
                  className={cn(
                    "absolute inline-flex h-5 min-w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums shadow-sm ring-1 transition",
                    hover === l.id ? "z-10 scale-110 bg-foreground text-background ring-foreground" : "bg-white/95 text-[#1f1d1a] ring-black/10",
                  )}
                >
                  {l.number}
                </span>
              );
            })
          : null}
      </span>
      {[0, 1].map((i) => (
        <span key={i} aria-hidden className={cn("block min-h-0 overflow-hidden", thumbs[i] ? "bg-[#f6f4f0]" : "bg-muted/60")}>
          {thumbs[i] ? product(thumbs[i], "p-2") : null}
        </span>
      ))}
    </div>
  );
}

/**
 * A supplier's logo in a white circle with a fine ring, so any logo reads in light and dark. A supplier with no logo
 * shows its initials. Nothing until logos are set up.
 */
function Logo({ row, logos, size = 24 }: { row: Pick<SupplierMixRow, "supplierId" | "name">; logos: SchemeSuppliers["logos"]; size?: 16 | 20 | 24 | 28 }) {
  if (!logos) return null;
  const mark = logos[row.supplierId];
  const dims = size === 16 ? "size-4 text-[7px]" : size === 20 ? "size-5 text-[8px]" : size === 24 ? "size-6 text-[9px]" : "size-7 text-[10px]";
  if (!mark?.src) {
    return (
      <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-muted font-semibold text-muted-foreground ring-1 ring-foreground/10", dims)}>
        {supplierInitials(row.name)}
      </span>
    );
  }
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-foreground/10", dims)} style={{ backgroundColor: mark.background ?? "#ffffff" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small stored logo served by our own route */}
      <img src={mark.src} alt="" width={size} height={size} loading="lazy" decoding="async" className="size-full object-contain p-[3px]" />
    </span>
  );
}

/** One small figure with its label above, for the costs row. */
function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-[13.5px] font-medium tabular-nums", tone)}>{value}</dd>
    </div>
  );
}

/** Cost, Margin and Client for a chosen scheme, in one compact row. Only for people who can see costs. */
function CostsRow({ mix, floor }: { mix: SupplierMix | undefined; floor: number }) {
  if (!mix) return null;
  const { costCents, marginBps, sellCents } = mix.totals;
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/45 px-3 py-2">
      <Figure label="Cost" value={costCents != null ? shortMoney(costCents) : "Not known"} />
      <Figure label="Margin" value={marginBps != null ? percentText(marginBps) : "Not known"} tone={marginIsLow(marginBps, floor) ? "text-clay" : undefined} />
      <Figure label="Client" value={shortMoney(sellCents)} />
    </dl>
  );
}

/** The supplier lines of one mix: logo, name, place, items, lead time, cost and margin, stock problems, price. */
function MixRows({ mix, suppliers }: { mix: SupplierMix; suppliers: SchemeSuppliers }) {
  const { logos, showCosts, marginFloorBps: floor } = suppliers;
  return (
    <ul className="grid gap-2">
      {mix.rows.map((r) => {
        const flags = stockFlags(r);
        const facts = [r.location, r.items === 1 ? "1 item" : `${r.items} items`, r.leadTimeDays != null ? `${leadTimeText(r.leadTimeDays)} lead time` : null].filter(Boolean).join(", ");
        return (
          <li key={r.supplierId} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 text-[13px]">
            <Logo row={r} logos={logos} size={20} />
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.name}</span>
              <span className="block text-[12px] text-muted-foreground">{facts}</span>
              {showCosts && (r.costCents != null || r.marginBps != null) ? (
                <span className="block text-[12px] text-muted-foreground">
                  {r.costCents != null ? `Cost ${shortMoney(r.costCents)}` : ""}
                  {r.costCents != null && r.marginBps != null ? ", " : ""}
                  {r.marginBps != null ? <span className={cn(marginIsLow(r.marginBps, floor) && "font-medium text-clay")}>Margin {percentText(r.marginBps)}</span> : null}
                </span>
              ) : null}
              {flags.length ? <span className="block text-[12px] font-medium text-clay">{flags.join(", ")}</span> : null}
            </span>
            <span className="font-medium tabular-nums">{shortMoney(r.sellCents)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The suppliers row pinned to the foot of a card: up to five logos, how many suppliers and a clay chip for stock
 * problems, with a chevron that opens Where It Comes From in place. A room with schemes to compare lists each
 * scheme's suppliers under its name.
 */
function SuppliersRow({ parts, suppliers, label }: { parts: { name: string | null; mix: SupplierMix }[]; suppliers: SchemeSuppliers; label: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const unique = new Map<string, SupplierMixRow>();
  for (const p of parts) for (const r of p.mix.rows) if (!unique.has(r.supplierId)) unique.set(r.supplierId, r);
  const rows = [...unique.values()];
  if (!rows.length) return null;
  const problems = parts.reduce((n, p) => n + p.mix.rows.reduce((m, r) => m + r.outOfStock + r.discontinued, 0), 0);
  return (
    <div data-guide="schemes.supplier-mix" className="border-t border-border/70 pt-3">
      <div className="flex items-center gap-2">
        {suppliers.logos ? (
          <span className="flex shrink-0 -space-x-1.5">
            {rows.slice(0, 5).map((r) => (
              <Logo key={r.supplierId} row={r} logos={suppliers.logos} size={24} />
            ))}
          </span>
        ) : null}
        <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{rows.length === 1 ? "1 supplier" : `${rows.length} suppliers`}</span>
        {problems ? <span className={cn(tag, "shrink-0 bg-clay/12 text-clay")}>{problems === 1 ? "1 Stock Problem" : `${problems} Stock Problems`}</span> : null}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          title="Where It Comes From"
          className="ml-auto flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-10"
        >
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} strokeWidth={2} />
          <span className="sr-only">Where it comes from, {label}</span>
        </button>
      </div>
      {open ? (
        <div id={id} className="mt-3 grid gap-3 rounded-lg bg-muted/45 p-3">
          <p className="text-[12px] font-medium text-muted-foreground">Where It Comes From</p>
          {parts.map((p, i) => (
            <div key={p.name ?? i} className="grid gap-2">
              {p.name ? <p className="text-[12px] font-semibold">{p.name}</p> : null}
              <MixRows mix={p.mix} suppliers={suppliers} />
              <p className="border-t border-border/70 pt-2 text-[12px] text-muted-foreground">
                {suppliers.showCosts && p.mix.totals.costCents != null ? `Cost ${shortMoney(p.mix.totals.costCents)}, ` : ""}Client {shortMoney(p.mix.totals.sellCents)}
                {suppliers.showCosts && p.mix.totals.marginBps != null ? (
                  <>
                    , <span className={cn(marginIsLow(p.mix.totals.marginBps, suppliers.marginFloorBps) && "font-medium text-clay")}>Margin {percentText(p.mix.totals.marginBps)}</span>
                  </>
                ) : null}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every product in a scheme, one 36px row each: picture, name, supplier with its logo, how many, the client price
 * and, for the studio, cost and margin under it. Stock problems in clay. The first five show, then Show All. A row
 * opens the product's quick view, and resting on it lights its number on the room picture.
 */
function ItemsList({ items, suppliers, numbered, hover, onHover, onOpen }: { items: SchemeItem[]; suppliers: SchemeSuppliers; numbered: boolean; hover: string | null; onHover: (id: string | null) => void; onOpen: (item: SchemeItem) => void }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, ITEMS_SHOWN);
  return (
    <div data-guide="schemes.items" className="grid gap-1">
      <p className="text-[12px] font-medium text-muted-foreground">Items</p>
      <ul className="-mx-1.5 grid">
        {shown.map((item, index) => {
          const stock = item.discontinued ? "Discontinued" : item.outOfStock ? "Out of stock" : null;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item)}
                onMouseEnter={() => onHover(item.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(item.id)}
                onBlur={() => onHover(null)}
                className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-muted/70 pointer-coarse:min-h-11", hover === item.id && "bg-muted/70")}
              >
                <span aria-hidden className="block size-8 shrink-0 overflow-hidden rounded-[5px] bg-[#f6f4f0]">
                  {item.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the product's small stored copy
                    <img src={item.thumb} alt="" loading="lazy" className="size-full object-contain p-0.5 mix-blend-multiply" />
                  ) : null}
                </span>
                {numbered ? <span className={cn("inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums", hover === item.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground")}>{index + 1}</span> : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-tight">{item.name}</span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11.5px] leading-tight text-muted-foreground">
                    <Logo row={{ supplierId: item.supplierId, name: item.supplierName }} logos={suppliers.logos} size={16} />
                    <span className="truncate">{item.supplierName}</span>
                    {item.quantity > 1 ? <span className="shrink-0">, Qty {item.quantity}</span> : null}
                    {stock ? <span className="shrink-0 font-medium text-clay">, {stock}</span> : null}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cn("block text-[13px] leading-tight tabular-nums", item.sellCents == null ? "text-[11.5px] text-muted-foreground" : "font-medium")}>{item.sellCents == null ? POA_LABEL : shortMoney(item.sellCents)}</span>
                  {suppliers.showCosts && (item.costCents != null || item.marginBps != null) ? (
                    <span className="mt-0.5 block text-[11px] leading-tight text-muted-foreground tabular-nums">
                      {item.costCents != null ? shortMoney(item.costCents) : ""}
                      {item.costCents != null && item.marginBps != null ? ", " : ""}
                      {item.marginBps != null ? <span className={cn(marginIsLow(item.marginBps, suppliers.marginFloorBps) && "font-medium text-clay")}>{percentText(item.marginBps)}</span> : null}
                    </span>
                  ) : null}
                </span>
                <span className="sr-only">, open quick view</span>
              </button>
            </li>
          );
        })}
      </ul>
      {items.length > ITEMS_SHOWN ? (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="justify-self-start rounded-md text-[12.5px] font-medium text-foreground/80 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
          {all ? "Show Fewer" : `Show All ${items.length} Items`}
        </button>
      ) : null}
    </div>
  );
}

/** The numbers to put on a room picture: each placed item, numbered as in the Items list. */
const labelsFor = (items: SchemeItem[]) => items.flatMap((item, index) => (item.spot ? [{ id: item.id, number: index + 1, spot: item.spot }] : []));

/** The top of a card's body: the room's name on the left and its status on the right. */
function CardHead({ href, room, stage, failed }: { href: string; room: SchemeRoom; stage: Stage; failed?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <Link href={href} className="min-w-0 truncate text-[15px] font-semibold underline-offset-4 hover:underline">
        {room.name}
      </Link>
      <Status stage={stage} failed={failed} />
    </div>
  );
}

function RoomCard({ base, room, summary, need, suppliers, onOpen }: { base: string; room: SchemeRoom; summary?: RoomSchemeSummary; need: RoomNeed; suppliers: SchemeSuppliers; onOpen: (item: SchemeItem) => void }) {
  const href = `${base}/rooms/${room.id}/schemes`;
  const stage = stageOf(summary);
  const body = "flex flex-1 flex-col gap-3 p-4";
  // The item a pointer rests on, lit in the list and on the picture, and the scheme whose items show.
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  if (stage === "ready" && summary) {
    const schemes = summary.schemes.slice(0, 3);
    const active = schemes.find((s) => s.id === picked) ?? schemes[0];
    const items = suppliers.items[active.id] ?? [];
    const labels = active.roomPicture ? labelsFor(items) : [];
    const prices = schemes.map((s) => s.againstBudgetCents);
    const flags = schemeFlags(
      schemes.map((s) => ({ id: s.id, sellCents: s.sellCents, costCents: suppliers.mixes[s.id]?.totals.costCents ?? null, marginBps: suppliers.mixes[s.id]?.totals.marginBps ?? null })),
      suppliers.showCosts,
    );
    return (
      <article className={card}>
        <PictureStrip room={room} roomPicture={active.roomPicture} products={active.pictures} labels={labels} hover={hover} onHover={setHover} />
        <div className={body}>
          <div className="grid gap-0.5">
            <CardHead href={href} room={room} stage="ready" />
            <p className="text-[13px] text-muted-foreground">{summary.ready === 1 ? "1 Scheme to Review" : `${summary.ready} Schemes to Compare`}</p>
          </div>
          <Budget low={Math.min(...prices)} high={Math.max(...prices)} budget={room.budgetCents} />
          <div role="tablist" aria-label={`${room.name} schemes`} className="-my-1 divide-y divide-border/60">
            {schemes.map((s) => {
              const mix = suppliers.mixes[s.id];
              const over = room.budgetCents != null && s.againstBudgetCents > room.budgetCents;
              const cost = suppliers.showCosts ? mix?.totals.costCents : null;
              const margin = suppliers.showCosts ? mix?.totals.marginBps : null;
              const on = s.id === active.id;
              return (
                <div key={s.id} className="relative flex min-h-10 items-center gap-2 py-1.5">
                  {on ? <span aria-hidden className="absolute inset-y-1.5 -left-4 w-0.5 rounded-full bg-foreground" /> : null}
                  <button type="button" role="tab" aria-selected={on} onClick={() => setPicked(s.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left">
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[13px] leading-tight", on ? "font-semibold" : "font-medium text-foreground/80")}>{s.name}</span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] leading-tight text-muted-foreground">
                        {cost != null ? <span className="tabular-nums">Cost {shortMoney(cost)}</span> : null}
                        {margin != null ? <span className={cn("tabular-nums", marginIsLow(margin, suppliers.marginFloorBps) && "font-medium text-clay")}>{percentText(margin)}</span> : null}
                        {flags[s.id]?.map((f) => (
                          <span key={f} className={cn(tag, "h-4 bg-sage/12 px-1 text-[10.5px] text-sage")}>
                            {f}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className={cn("shrink-0 text-[13px] font-medium tabular-nums", over ? "text-clay" : "text-foreground")}>{shortMoney(s.againstBudgetCents)}</span>
                  </button>
                  <Link href={`${href}?view=compare`} className={quietAction}>
                    Compare<span className="sr-only"> {s.name} with the other {room.name} schemes</span>
                  </Link>
                </div>
              );
            })}
          </div>
          <div role="tabpanel" aria-label={`${active.name} items`}>
            <ItemsList key={active.id} items={items} suppliers={suppliers} numbered={labels.length > 0} hover={hover} onHover={setHover} onOpen={onOpen} />
          </div>
          <div className="mt-auto">
            <SuppliersRow parts={schemes.flatMap((s) => (suppliers.mixes[s.id] ? [{ name: s.name, mix: suppliers.mixes[s.id] }] : []))} suppliers={suppliers} label={room.name} />
          </div>
        </div>
      </article>
    );
  }

  if (stage === "chosen" && summary?.chosen) {
    const scheme = summary.schemes.find((s) => s.id === summary.chosen?.id) ?? summary.schemes[0];
    const spent = summary.chosen.againstBudgetCents;
    const mix = suppliers.mixes[summary.chosen.id];
    const items = suppliers.items[summary.chosen.id] ?? [];
    const labels = scheme?.roomPicture ? labelsFor(items) : [];
    return (
      <article className={card}>
        <PictureStrip room={room} roomPicture={scheme?.roomPicture} products={scheme?.pictures ?? []} labels={labels} hover={hover} onHover={setHover} />
        <div className={body}>
          <div className="grid gap-0.5">
            <CardHead href={href} room={room} stage="chosen" />
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate text-muted-foreground">{summary.chosen.name}</span>
              <Link href={href} className={cn("shrink-0 text-[12.5px]", textLink)}>
                Change<span className="sr-only"> the {room.name} scheme</span>
              </Link>
            </div>
          </div>
          <Budget low={spent} high={spent} budget={room.budgetCents} />
          {suppliers.showCosts ? <CostsRow mix={mix} floor={suppliers.marginFloorBps} /> : null}
          <ItemsList items={items} suppliers={suppliers} numbered={labels.length > 0} hover={hover} onHover={setHover} onOpen={onOpen} />
          <div className="mt-auto">{mix ? <SuppliersRow parts={[{ name: null, mix }]} suppliers={suppliers} label={room.name} /> : null}</div>
        </div>
      </article>
    );
  }

  if (stage === "proposing") {
    return (
      <article className={card} aria-busy>
        <PictureStrip room={room} products={[]} busy />
        <div className={body}>
          <div className="grid gap-0.5">
            <CardHead href={href} room={room} stage="proposing" />
            <p role="status" className="text-[13px] text-muted-foreground">
              Creating, about a few minutes
            </p>
          </div>
          <div className="mt-auto">
            <Link href={href} className={cn(smallAction, "w-full")}>
              View Progress
            </Link>
          </div>
        </div>
      </article>
    );
  }

  const failed = summary?.state === "failed";
  return (
    <article className={card}>
      <PictureStrip room={room} products={[]} />
      <div className={body}>
        <div className="grid gap-0.5">
          <CardHead href={href} room={room} stage="none" failed={failed} />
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
        </div>
        <div className="mt-auto">
          <Link href={href} className={cn(smallAction, "w-full")}>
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
  // The product whose quick view is open, from a row in a card's Items list.
  const [viewing, setViewing] = useState<CatalogueCard | null>(null);
  const openItem = (item: SchemeItem) => setViewing(quickViewCard(item, suppliers));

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

  // One card of figures, each a short label over a value and a small muted note. Cost and margin only for people who see costs.
  const figures: { label: string; value: string; sub?: string; tone?: string }[] = [
    { label: "With Schemes", value: String(withSchemes), sub: `of ${rooms.length} rooms` },
    { label: "Chosen", value: String(chosen.length), sub: `of ${rooms.length} rooms` },
    { label: "Client Total", value: shortMoney(chosenTotal), sub: projectBudgetCents != null ? `of ${shortMoney(projectBudgetCents)}` : "chosen", tone: over ? "text-clay" : undefined },
    ...(suppliers.showCosts
      ? [
          { label: "Cost", value: totals.costCents != null ? shortMoney(totals.costCents) : "Not Yet", sub: totals.costCents != null ? "chosen, inc GST" : undefined },
          { label: "Margin", value: totals.marginBps != null ? percentText(totals.marginBps) : "Not Yet", sub: totals.marginBps != null ? "before GST" : undefined, tone: marginIsLow(totals.marginBps, suppliers.marginFloorBps) ? "text-clay" : undefined },
        ]
      : []),
  ];
  const chip = (on: boolean) => cn("inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-10", on ? "bg-foreground font-medium text-background" : "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground");

  return (
    <div className="grid gap-4">
      <dl data-guide="schemes.overview-stats" className={cn("grid grid-cols-2 gap-y-3 rounded-xl bg-card py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07] sm:gap-y-0 sm:divide-x sm:divide-border/70", figures.length === 5 ? "sm:grid-cols-5" : "sm:grid-cols-3")}>
        {figures.map((f) => (
          <div key={f.label} className="min-w-0 px-5">
            <dt className="truncate whitespace-nowrap text-[12px] text-muted-foreground">{f.label}</dt>
            <dd className="mt-1 flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
              <span className={cn("text-lg font-medium leading-none tabular-nums", f.tone)}>{f.value}</span>
              {f.sub ? <span className="truncate text-[12px] text-muted-foreground">{f.sub}</span> : null}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {bySupplier ? (
          <h2 className="font-sans text-[15px] font-semibold tracking-normal">Suppliers Across the Chosen Schemes</h2>
        ) : (
          <div role="group" aria-label="Show rooms" className="flex flex-wrap items-center gap-1.5">
            {filters.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={chip(filter === f.key)}>
                {f.label}
                <span className={filter === f.key ? "text-background/75" : "text-muted-foreground"}>{count(f.key)}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" role="switch" aria-checked={bySupplier} onClick={() => setBySupplier((v) => !v)} data-guide="schemes.group-by-supplier" className={chip(bySupplier)}>
            <Store aria-hidden className="size-4" strokeWidth={1.7} />
            Group by Supplier
          </button>
          {remaining.length ? (
            progress ? (
              <p role="status" className="inline-flex h-9 items-center text-[13px] text-muted-foreground">
                Starting {progress.done} of {progress.total}
              </p>
            ) : (
              <div className="relative">
                <button type="button" aria-expanded={confirming} onClick={() => setConfirming((v) => !v)} className={cn(smallPrimary, "h-9 pointer-coarse:h-10")}>
                  <Sparkles aria-hidden strokeWidth={1.8} />
                  {withSchemes ? "Create Schemes for Remaining Rooms" : "Create Schemes for All Rooms"}
                </button>
                {confirming ? (
                  <div role="group" aria-label="Confirm creating schemes" className="absolute right-0 top-full z-20 mt-2 grid w-80 gap-2 rounded-xl bg-card p-3 text-sm shadow-[var(--shadow-soft)] ring-1 ring-foreground/10">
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
                ) : null}
              </div>
            )
          ) : null}
        </div>
      </div>

      {bySupplier ? (
        <SupplierTable base={base} suppliers={suppliers} />
      ) : shown.length ? (
        <ul aria-label="Room schemes" className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => (
            <li key={r.id} className="flex">
              <RoomCard base={base} room={r} summary={summaries[r.id]} need={needs[r.id] ?? null} suppliers={suppliers} onOpen={openItem} />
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
      <QuickViewPanel card={viewing} canAddToRoom={false} onClose={() => setViewing(null)} />
    </div>
  );
}

/** What the quick view needs to open on an item: its product, picture and supplier. The rest it loads itself. */
function quickViewCard(item: SchemeItem, suppliers: SchemeSuppliers): CatalogueCard {
  const mark = suppliers.logos ? (suppliers.logos[item.supplierId] ?? { src: null, background: null }) : null;
  return {
    id: item.productId,
    name: item.name,
    image: item.thumb,
    detail: item.supplierName,
    supplier: mark ? { name: item.supplierName, mark } : null,
    size: null,
    price: item.sellCents == null ? POA_LABEL : shortMoney(item.sellCents),
    cost: null,
    margin: null,
    marginLow: false,
    added: "",
    updated: null,
    datesTitle: "",
    isNew: false,
    favourite: false,
    productType: item.productType,
  };
}
