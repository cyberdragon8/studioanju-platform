"use client";

import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { PRICE_PRESETS, presetFor, type PricePreset } from "@/lib/catalogue/facets";
import { cn } from "@/lib/utils";

// The Colour and Material pickers, and the Price Range picker, in the catalogue's More Filters. Each looks like a
// field: chosen values sit in it as chips with a cross, and the field opens a panel of choices with counts.

export type PickerOption = { key: string; label: string; swatch?: string; count?: number | null };
export type PickerGroup = { label: string; options: PickerOption[] };

const field =
  "flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-card py-1 pl-1.5 pr-1 text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30";
const chip = "inline-flex h-8 max-w-full items-center gap-1.5 rounded-md bg-muted pl-2.5 pr-1 text-[13px] text-foreground";
const panel = "w-[min(30rem,calc(100vw-1.5rem))] gap-0 p-0 shadow-[var(--shadow-lift)]";
const footerButton = "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted pointer-coarse:h-11";

const count = (n: number | null | undefined) => (n == null ? null : n.toLocaleString("en-AU"));

/** A small colour sample. White and cream get a fine edge so they show on white and on dark. */
export function Swatch({ colour, className }: { colour?: string; className?: string }) {
  if (!colour) return null;
  return <span aria-hidden className={cn("size-4 shrink-0 rounded-full ring-1 ring-inset ring-foreground/20", className)} style={{ background: colour }} />;
}

/**
 * A field that holds several chosen values, with a panel of grouped choices, a box to narrow them, and Add Custom
 * for anything not listed. `noun` is the singular, in Title Case: "Colour".
 */
export function FacetPicker({
  id,
  noun,
  plural,
  values,
  onChange,
  groups,
  labelFor,
  swatchFor,
  layout,
  guide,
}: {
  id: string;
  noun: string;
  plural: string;
  values: string[];
  onChange: (values: string[]) => void;
  groups: PickerGroup[];
  labelFor: (value: string) => string;
  swatchFor?: (value: string) => string | undefined;
  layout: "swatches" | "chips";
  guide?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const chosen = useMemo(() => new Set(values.map((v) => v.toLowerCase())), [values]);
  const known = useMemo(() => new Set(groups.flatMap((g) => g.options.map((o) => o.key.toLowerCase()))), [groups]);
  // Values chosen that are not in the list, such as a custom colour, show first so they can be taken away here too.
  const custom = values.filter((v) => !known.has(v.toLowerCase()));
  const term = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const all: PickerGroup[] = [...(custom.length ? [{ label: "Your Values", options: custom.map((v) => ({ key: v, label: labelFor(v) })) }] : []), ...groups];
    return term ? all.map((g) => ({ ...g, options: g.options.filter((o) => o.label.toLowerCase().includes(term) || o.key.toLowerCase().includes(term)) })).filter((g) => g.options.length) : all;
  }, [custom, groups, term, labelFor]);
  const matches = shown.flatMap((g) => g.options);
  const exact = matches.some((o) => o.label.toLowerCase() === term || o.key.toLowerCase() === term);

  const toggle = (key: string) => onChange(chosen.has(key.toLowerCase()) ? values.filter((v) => v.toLowerCase() !== key.toLowerCase()) : [...values, key]);
  const addCustom = () => {
    const text = query.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!text) return;
    if (!chosen.has(text.toLowerCase())) onChange([...values, text]);
    setQuery("");
    input.current?.focus();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <div ref={anchor} className={field} data-guide={guide}>
        {values.map((v) => (
          <span key={v} className={chip}>
            <Swatch colour={swatchFor?.(v)} className="size-3.5" />
            <span className="truncate">{labelFor(v)}</span>
            <button
              type="button"
              aria-label={`Remove ${labelFor(v)}`}
              onClick={() => toggle(v)}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-foreground hover:text-background pointer-coarse:size-8"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
        ))}
        <PopoverTrigger
          id={id}
          className="inline-flex h-8 min-w-20 flex-1 items-center justify-between gap-2 rounded px-2 text-left text-muted-foreground outline-none transition-colors hover:text-foreground"
        >
          <span>{values.length ? `Add ${noun}` : "Any"}</span>
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </PopoverTrigger>
      </div>
      <PopoverContent anchor={anchor} align="start" sideOffset={6} initialFocus={input} className={panel}>
        <PopoverTitle className="sr-only">{`Choose ${plural}`}</PopoverTitle>
        <div className="relative border-b border-border/70 p-2">
          <Search aria-hidden className="pointer-events-none absolute left-5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (matches.length === 1 && term) {
                toggle(matches[0].key);
                setQuery("");
              } else if (term && !exact) addCustom();
            }}
            maxLength={40}
            autoComplete="off"
            aria-label={`Find a ${noun.toLowerCase()}, or type your own`}
            placeholder={`Find a ${noun.toLowerCase()}, or type your own`}
            className="h-10 w-full rounded-md bg-background pl-9 pr-3 text-sm outline-none ring-1 ring-inset ring-foreground/10 placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          />
        </div>
        <div className="max-h-[min(24rem,55vh)] overflow-y-auto overscroll-contain p-2">
          {shown.map((g) => (
            <div key={g.label} role="group" aria-label={g.label} className="mb-2 last:mb-0">
              {shown.length > 1 || g.label !== plural ? <p className="px-1.5 pb-1 pt-1 text-xs font-medium text-muted-foreground">{g.label}</p> : null}
              <div className={layout === "swatches" ? "grid grid-cols-1 gap-0.5 min-[420px]:grid-cols-2" : "flex flex-wrap gap-1.5 px-0.5"}>
                {g.options.map((o) => {
                  const on = chosen.has(o.key.toLowerCase());
                  const empty = o.count === 0 && !on;
                  return layout === "swatches" ? (
                    <button
                      key={o.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(o.key)}
                      className={cn("flex min-h-10 items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted pointer-coarse:min-h-11", on && "bg-muted ring-1 ring-inset ring-foreground/25", empty && "text-muted-foreground")}
                    >
                      <Swatch colour={o.swatch ?? swatchFor?.(o.key)} className="size-5" />
                      <span className="min-w-0 flex-1 truncate">{o.label}</span>
                      <span className="text-xs text-muted-foreground">{count(o.count)}</span>
                      <Check aria-hidden className={cn("size-4 shrink-0", on ? "opacity-100" : "opacity-0")} />
                    </button>
                  ) : (
                    <button
                      key={o.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(o.key)}
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm ring-1 ring-inset transition-colors pointer-coarse:h-11",
                        on ? "bg-foreground text-background ring-foreground" : "ring-foreground/15 hover:ring-foreground/35",
                        empty && "text-muted-foreground",
                      )}
                    >
                      {on ? <Check aria-hidden className="size-3.5" /> : null}
                      {o.label}
                      {o.count != null ? <span className={cn("text-xs", on ? "text-background/70" : "text-muted-foreground")}>{count(o.count)}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {!matches.length ? <p className="px-1.5 py-3 text-sm text-muted-foreground">{`No ${noun.toLowerCase()} in the list matches. Add it as your own below.`}</p> : null}
        </div>
        {term && !exact ? (
          <div className="border-t border-border/70 p-2">
            <button type="button" onClick={addCustom} className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted pointer-coarse:min-h-11">
              <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">
                {`Add Custom ${noun}: `}
                <span className="font-medium">{query.trim()}</span>
              </span>
            </button>
          </div>
        ) : null}
        <PickerFooter onClear={values.length ? () => onChange([]) : null} onDone={() => setOpen(false)}>
          {values.length ? `${values.length} chosen` : `Matches any ${noun.toLowerCase()} chosen`}
        </PickerFooter>
      </PopoverContent>
    </Popover>
  );
}

function PickerFooter({ onClear, onDone, children }: { onClear: (() => void) | null; onDone: () => void; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border/70 px-2 py-1.5">
      <span className="px-1.5 text-xs text-muted-foreground">{children}</span>
      <span className="flex items-center gap-1">
        {onClear ? (
          <button type="button" onClick={onClear} className={footerButton}>
            Clear
          </button>
        ) : null}
        <button type="button" onClick={onDone} className={cn(footerButton, "bg-foreground text-background hover:bg-foreground/85")}>
          Done
        </button>
      </span>
    </div>
  );
}

/**
 * Price Range: preset ranges as chips, Custom for typed From and To amounts, and Include Price on Application. The
 * field shows the range in a few words, such as "$1,000 to $2,500".
 */
export function PricePicker({
  id,
  minId,
  maxId,
  minCents,
  maxCents,
  summary,
  typedMin,
  typedMax,
  onTypeMin,
  onTypeMax,
  onPreset,
  includePoa,
  onIncludePoa,
  guide,
}: {
  id: string;
  minId: string;
  maxId: string;
  minCents: number | null;
  maxCents: number | null;
  summary: string | null;
  typedMin: string;
  typedMax: string;
  onTypeMin: (text: string) => void;
  onTypeMax: (text: string) => void;
  /** A preset chosen, or null to clear the range. */
  onPreset: (preset: PricePreset | null) => void;
  includePoa: boolean;
  onIncludePoa: (on: boolean) => void;
  guide?: string;
}) {
  const [open, setOpen] = useState(false);
  const preset = presetFor(minCents, maxCents);
  const [customChosen, setCustomChosen] = useState(false);
  const custom = customChosen || (!preset && (minCents != null || maxCents != null));
  const set = summary != null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={cn(field, "pl-0")} data-guide={guide}>
        <PopoverTrigger id={id} className="inline-flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded px-2.5 text-left outline-none">
          <span className={cn("truncate", set ? "text-foreground" : "text-muted-foreground")}>
            {summary ?? "Any"}
            {set && includePoa ? <span className="text-muted-foreground">, with Price on Application</span> : null}
          </span>
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        </PopoverTrigger>
        {set ? (
          <button
            type="button"
            aria-label="Clear the price range"
            onClick={() => {
              setCustomChosen(false);
              onPreset(null);
            }}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-10"
          >
            <X aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
      <PopoverContent align="start" sideOffset={6} className={panel}>
        <PopoverTitle className="px-3.5 pb-1 pt-3 text-sm font-medium">Price Range (AUD)</PopoverTitle>
        <div className="flex flex-wrap gap-1.5 px-3 pb-3 pt-1.5" role="group" aria-label="Price ranges">
          {PRICE_PRESETS.map((p) => {
            const on = !customChosen && preset?.key === p.key;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setCustomChosen(false);
                  onPreset(on ? null : p);
                }}
                className={cn("inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm ring-1 ring-inset transition-colors pointer-coarse:h-11", on ? "bg-foreground text-background ring-foreground" : "ring-foreground/15 hover:ring-foreground/35")}
              >
                {on ? <Check aria-hidden className="size-3.5" /> : null}
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={custom}
            aria-controls={`${id}-custom`}
            onClick={() => setCustomChosen(!custom)}
            className={cn("inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm ring-1 ring-inset transition-colors pointer-coarse:h-11", custom ? "bg-foreground text-background ring-foreground" : "ring-foreground/15 hover:ring-foreground/35")}
          >
            {custom ? <Check aria-hidden className="size-3.5" /> : null}
            Custom
          </button>
        </div>
        <div id={`${id}-custom`} hidden={!custom} className="border-t border-border/70 px-3 py-3">
          <div className="grid grid-cols-2 gap-2">
            <label htmlFor={minId} className="sr-only">
              Lowest Price
            </label>
            <Input id={minId} value={typedMin} onChange={(e) => onTypeMin(e.target.value)} inputMode="decimal" placeholder="From" maxLength={12} autoComplete="off" className="bg-card" />
            <label htmlFor={maxId} className="sr-only">
              Highest Price
            </label>
            <Input id={maxId} value={typedMax} onChange={(e) => onTypeMax(e.target.value)} inputMode="decimal" placeholder="To" maxLength={12} autoComplete="off" className="bg-card" />
          </div>
        </div>
        <label className="flex min-h-11 items-start gap-2.5 border-t border-border/70 px-3.5 py-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={includePoa} onChange={(e) => onIncludePoa(e.target.checked)} />
          <span>
            Include Price on Application
            <span className="block text-xs text-muted-foreground">A price range leaves out products with no price from the supplier, unless this is ticked.</span>
          </span>
        </label>
        <PickerFooter
          onClear={set || includePoa ? () => {
            setCustomChosen(false);
            onPreset(null);
          } : null}
          onDone={() => setOpen(false)}
        >
          Retail price, as shown on each card
        </PickerFooter>
      </PopoverContent>
    </Popover>
  );
}
