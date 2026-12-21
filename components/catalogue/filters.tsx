"use client";

import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { catalogueSuggestions } from "@/app/(app)/catalogue/search-actions";
import { Autocomplete } from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLOUR_FAMILIES, colourFamily, formatList, MATERIAL_GROUPS, OTHER_MATERIALS, parseList, presetParams, priceFromParams, priceSummary, titleCase, valueLabel, type FacetCounts, type FacetKind } from "@/lib/catalogue/facets";
import { ADDED, addedLabel, cm, COST_SORTS, isAddedKey, isShape, isSortKey, parseCmField, shapeLabel, SHAPES, SORTS, type SortKey } from "@/lib/catalogue/search-query";
import { readSuggestion } from "@/lib/catalogue/suggestions";
import type { Suggestion } from "@/lib/search/suggest";
import { cn } from "@/lib/utils";
import { rememberView, useCatalogueBrowser } from "./browser";
import { useContextAdd, type RoomTarget } from "./context-add";
import { FacetPicker, PricePicker, Swatch, type PickerGroup } from "./facet-picker";
import type { PieceTarget, SlotTarget } from "./product-grid";
import { renderCatalogueSuggestion } from "./suggestion-row";

/** The room the catalogue is searching for, as the suggestions need it: sizes, budget left and pricing. */
export type SuggestRoom = {
  size: { lengthMm: number | null; widthMm: number | null; heightMm: number | null };
  budget: { remainingCents: number; includesGst: boolean; quantity: number } | null;
  policy: { policy: "retail" | "markup" | "discount"; adjustBps: number };
};

const control = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";
const small = "text-xs font-medium text-muted-foreground";
// Words search a moment after typing stops. Number fields wait a little longer, so "1500" is not searched as "1", "15"...
const WORDS_DELAY_MS = 150;
const NUMBER_DELAY_MS = 300;

const SIZE_FIELDS = [
  { dim: "Width (Length)", short: "Width", min: "wmin", max: "wmax" },
  { dim: "Depth", short: "Depth", min: "dmin", max: "dmax" },
  { dim: "Height", short: "Height", min: "hmin", max: "hmax" },
] as const;

const TYPED = ["q", "min", "max", "wmin", "wmax", "dmin", "dmax", "hmin", "hmax"] as const;
type TypedKey = (typeof TYPED)[number];
type Typed = Record<TypedKey, string>;
type Key = TypedKey | "supplier" | "type" | "status" | "shape" | "added" | "updated" | "colour" | "material" | "poa";
const WORDS: TypedKey[] = ["q"];

const number = (value: string) => value.replace(/[^\d.]/g, "");
const clean = (t: Typed): Typed => Object.fromEntries(TYPED.map((k) => [k, WORDS.includes(k) ? t[k].trim() : number(t[k])])) as Typed;

const swatchFor = (value: string) => colourFamily(value)?.swatch;
const colourLabel = (value: string) => valueLabel("colour", value);
const materialLabel = (value: string) => valueLabel("material", value);

/**
 * The catalogue's toolbar. Search with suggestions and the sort order on top, then supplier, type, what to show and
 * shape, then More Filters for colour, material, price and size. Results update as you type, a moment after you stop.
 * Enter or the Search button applies straight away. Active filters show below as chips that can each be removed.
 */
export function CatalogueFilters({
  suppliers,
  types,
  sort: sortInUse,
  canSeeCosts,
  room = null,
  forSlot = null,
  forPiece = null,
  forRoom = null,
  facets = null,
}: {
  suppliers: { id: string; name: string }[];
  types: { key: string; name: string }[];
  /** The order the results are in now, which is the remembered one when the address does not name one. */
  sort: SortKey;
  canSeeCosts: boolean;
  /** Searching for a room: each suggested product says whether it fits, and A adds the highlighted one to the room. */
  room?: SuggestRoom | null;
  forSlot?: SlotTarget | null;
  forPiece?: PieceTarget | null;
  forRoom?: RoomTarget | null;
  /** How many products each colour and material would show with the other filters, counted on the server. */
  facets?: Promise<FacetCounts> | null;
}) {
  const router = useRouter();
  const { apply, applySoon, cancel, value } = useCatalogueBrowser();
  const baseId = useId();
  const id = (key: string) => `${baseId}-${key}`;
  const [typed, setTyped] = useState<Typed>(() => Object.fromEntries(TYPED.map((k) => [k, value(k)])) as Typed);
  const [showMore, setShowMore] = useState<boolean | null>(null);
  const roomKey = room ? JSON.stringify(room) : "";
  // The room is compared by its contents, so a new render does not fetch the suggestions again.
  const loadAll = useCallback((query: string) => catalogueSuggestions(query, undefined, roomKey ? (JSON.parse(roomKey) as SuggestRoom) : null), [roomKey]);
  const contextAdd = useContextAdd(forSlot, forPiece, forRoom);
  // The counts arrive after the page, so the pickers open straight away and fill in their numbers.
  const [loaded, setCounts] = useState<FacetCounts | null>(null);
  useEffect(() => {
    let live = true;
    // A promise from the server arrives in the browser as React's own thenable, whose then() returns nothing, so it is
    // wrapped in a real promise before chaining (chaining .catch straight onto it crashed the catalogue).
    if (facets) Promise.resolve(facets).then((c) => { if (live) setCounts(c); }, () => undefined);
    return () => {
      live = false;
    };
  }, [facets]);

  // Typing updates the address and the results a moment after the last key. Unchanged values are not sent again.
  const type = (field: TypedKey, text: string) => {
    const next = { ...typed, [field]: text };
    setTyped(next);
    applySoon(forSearch(clean(next)), WORDS.includes(field) ? WORDS_DELAY_MS : NUMBER_DELAY_MS);
  };

  // Starting a search from no words goes back to Best Match, since any other order hides the closest results.
  const forSearch = <T extends Record<string, string>>(changes: T): Record<string, string> => (changes.q && !value("q") ? { ...changes, sort: "" } : changes);

  // A choice from a list, a chip or the Search button applies straight away.
  const now = (changes: Record<string, string>) => apply(changes);

  // Choosing a suggestion applies it as a filter, searches for a brand, or opens a product.
  const pick = (s: Suggestion) => {
    const chosen = readSuggestion(s.id);
    if (!chosen) return;
    if (chosen.kind === "product") {
      cancel();
      return router.push(`/catalogue/${chosen.value}`);
    }
    if (chosen.kind === "all") return now(forSearch(clean(typed)));
    if (chosen.kind === "brand") {
      setTyped((t) => ({ ...t, q: chosen.value }));
      return now(forSearch({ q: chosen.value }));
    }
    const key = chosen.kind;
    setTyped((t) => ({ ...t, q: "" }));
    // A colour or material from the suggestions joins any already chosen.
    now({ q: "", [key]: key === "colour" || key === "material" ? formatList([...parseList(value(key)), chosen.value]) : chosen.value });
  };

  // Read through the browser, so a control and its chip show a new choice before the results have loaded.
  const supplier = value("supplier");
  const productType = value("type");
  const status = value("status");
  const shapeParam = value("shape");
  const shape = isShape(shapeParam) ? shapeParam : null;
  const chosenSort = value("sort");
  const sort = isSortKey(chosenSort) ? chosenSort : sortInUse;
  const addedParam = value("added");
  const added = isAddedKey(addedParam) ? addedParam : null;
  const updated = value("updated") === "7d";
  const { minCents, maxCents } = priceFromParams(value("min"), value("max"));
  const includePoa = value("poa") === "1";
  const colours = parseList(value("colour"));
  const materials = parseList(value("material"));
  const price = priceSummary(minCents, maxCents);
  const setList = (kind: FacetKind, values: string[]) => now({ [kind]: formatList(values) });

  const colourGroups = useMemo<PickerGroup[]>(() => [{ label: "Colours", options: COLOUR_FAMILIES.map((c) => ({ key: c.key, label: c.label, swatch: c.swatch, count: loaded ? (loaded.colour[c.key] ?? 0) : null })) }], [loaded]);
  const materialGroups = useMemo<PickerGroup[]>(
    () => [
      ...MATERIAL_GROUPS.map((g) => ({ label: g.label, options: g.options.map((o) => ({ key: o.key, label: o.label, count: loaded ? (loaded.material[o.key] ?? 0) : null })) })),
      ...(loaded?.otherMaterials.length ? [{ label: OTHER_MATERIALS, options: loaded.otherMaterials.map((m) => ({ key: m.value, label: titleCase(m.value), count: m.count })) }] : []),
    ],
    [loaded],
  );

  // A chip clears its keys, or for one of several colours or materials, sets the list without it.
  type Chip = { label: string; keys: Key[]; swatch?: string; remove?: Record<string, string> };
  const sizeChip = (f: (typeof SIZE_FIELDS)[number]): Chip | null => {
    const lo = parseCmField(value(f.min));
    const hi = parseCmField(value(f.max));
    if (lo == null && hi == null) return null;
    const text = lo != null && hi != null ? `${cm(lo)} to ${cm(hi)} cm` : lo != null ? `from ${cm(lo)} cm` : `up to ${cm(hi!)} cm`;
    return { label: `${f.short}: ${text}`, keys: [f.min, f.max] };
  };

  const chips: Chip[] = [
    supplier ? { label: `Supplier: ${suppliers.find((s) => s.id === supplier)?.name ?? "Unknown"}`, keys: ["supplier"] } : null,
    productType ? { label: `Type: ${types.find((t) => t.key === productType)?.name ?? productType}`, keys: ["type"] } : null,
    shape ? { label: `Shape: ${shapeLabel(shape)}`, keys: ["shape"] } : null,
    ...colours.map((c): Chip => ({ label: `Colour: ${colourLabel(c)}`, keys: ["colour"], swatch: swatchFor(c), remove: { colour: formatList(colours.filter((x) => x !== c)) } })),
    ...materials.map((m): Chip => ({ label: `Material: ${materialLabel(m)}`, keys: ["material"], remove: { material: formatList(materials.filter((x) => x !== m)) } })),
    price ? { label: `Price: ${price}${includePoa ? ", with Price on Application" : ""}`, keys: ["min", "max", "poa"] } : null,
    ...SIZE_FIELDS.map(sizeChip),
    added ? { label: `Added: ${addedLabel(added)}`, keys: ["added"] } : null,
    updated ? { label: "Updated in the Last 7 Days", keys: ["updated"] } : null,
    status === "discontinued" ? { label: "Discontinued", keys: ["status"] } : null,
  ].filter((c): c is Chip => c !== null);

  const removeChip = (chip: Chip) => (chip.remove ? now(chip.remove) : clearKeys(chip.keys));

  const clearKeys = (keys: Key[]) => {
    const cleared = Object.fromEntries(keys.map((k) => [k, ""]));
    setTyped((t) => ({ ...t, ...Object.fromEntries(keys.filter((k) => k in t).map((k) => [k, ""])) }));
    now(cleared);
  };

  // More Filters opens by itself when one of its filters is in use, and can still be opened or closed by hand.
  const moreGroups = [["added"], ["updated"], ["colour"], ["material"], ["min", "max"], ...SIZE_FIELDS.map((f) => [f.min, f.max])];
  const moreInUse = moreGroups.filter((keys) => keys.some((k) => value(k))).length;
  const moreOpen = showMore ?? moreInUse > 0;

  return (
    <form
      role="search"
      aria-label="Filter products"
      data-guide="catalogue.filters"
      className="panel rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        now(forSearch(clean(typed)));
      }}
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-end">
        <div className="grid min-w-0 flex-1 gap-1.5" data-guide="catalogue.search">
          <label htmlFor={id("q")} className="text-sm font-medium">
            Search
          </label>
          <Autocomplete
            id={id("q")}
            type="search"
            value={typed.q}
            onValueChange={(v) => type("q", v)}
            onPick={pick}
            load={loadAll}
            listLabel="Suggestions"
            groupLabels="title"
            renderOption={(s, state) =>
              renderCatalogueSuggestion(s, state, (productId) => {
                cancel();
                router.push(`/catalogue/${productId}`);
              })
            }
            onOptionKey={(key, s) => {
              // A adds the highlighted product to the room the catalogue is searching for.
              if (key.toLowerCase() !== "a" || !contextAdd || !s.product) return false;
              void contextAdd.add({ id: s.id.slice("product:".length), name: s.label, productType: s.product.productType });
              return true;
            }}
            placeholder="Name, code, or describe it: round oak table 120cm under 2k"
            maxLength={100}
            className="bg-background pl-10 pr-12 [&::-webkit-search-cancel-button]:hidden"
          >
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-[22px] size-[18px] -translate-y-1/2 text-muted-foreground" />
            {typed.q ? (
              <button
                type="button"
                aria-label="Clear the words"
                onClick={() => clearKeys(["q"])}
                className="absolute right-1 top-[22px] inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X aria-hidden className="size-4" />
              </button>
            ) : null}
          </Autocomplete>
        </div>
        <div className="flex items-end gap-3">
          <Button type="submit" variant="outline" className="h-11 px-6">
            Search
          </Button>
          <div className="grid min-w-0 flex-1 gap-1.5 md:w-48 md:flex-none">
            <label htmlFor={id("sort")} className={small}>
              Sort By
            </label>
            <select
              id={id("sort")}
              className={control}
              value={sort}
              onChange={(e) => {
                if (isSortKey(e.target.value)) rememberView({ sort: e.target.value });
                now({ sort: e.target.value });
              }}
            >
              {SORTS.filter((s) => canSeeCosts || !COST_SORTS.includes(s.value)).map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end">
        <div className="grid gap-1.5">
          <label htmlFor={id("supplier")} className={small}>
            Supplier
          </label>
          <select id={id("supplier")} className={control} value={supplier} onChange={(e) => now({ supplier: e.target.value })}>
            <option value="">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id("type")} className={small}>
            Type
          </label>
          <select id={id("type")} className={control} value={productType} onChange={(e) => now({ type: e.target.value })}>
            <option value="">All Types</option>
            {types.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id("status")} className={small}>
            Show
          </label>
          <select id={id("status")} className={control} value={status} onChange={(e) => now({ status: e.target.value })}>
            <option value="">Current Products</option>
            <option value="discontinued">Discontinued</option>
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id("shape")} className={small}>
            Shape
          </label>
          <select id={id("shape")} className={control} value={shape ?? ""} onChange={(e) => now({ shape: e.target.value })}>
            <option value="">Any Shape</option>
            {SHAPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={moreOpen}
          aria-controls={id("more")}
          onClick={() => setShowMore(!moreOpen)}
          className="col-span-2 h-11 justify-center gap-2 px-4 sm:col-span-4 lg:col-span-1"
        >
          <SlidersHorizontal aria-hidden className="size-4" />
          More Filters
          {moreInUse ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-foreground px-1.5 text-xs font-medium leading-5 text-background">
              <span className="sr-only">, </span>
              {moreInUse}
              <span className="sr-only"> in use</span>
            </span>
          ) : null}
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", moreOpen && "rotate-180")} />
        </Button>
      </div>

      <div id={id("more")} hidden={!moreOpen} className="mt-3 rounded-xl bg-background/70 p-3 ring-1 ring-foreground/[0.06] sm:p-4">
        <div className="mb-4 grid gap-4 border-b border-border/70 pb-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] lg:items-end">
          <div className="grid gap-1.5">
            <label htmlFor={id("added")} className={small}>
              Added
            </label>
            <select id={id("added")} className={control} value={added ?? ""} onChange={(e) => now({ added: e.target.value })}>
              <option value="">Any Time</option>
              {ADDED.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <label htmlFor={id("updated")} className="inline-flex min-h-11 items-center gap-2.5 text-sm sm:col-span-1 lg:col-span-2">
            <input id={id("updated")} type="checkbox" className="size-4 accent-[var(--foreground)]" checked={updated} onChange={(e) => now({ updated: e.target.checked ? "7d" : "" })} />
            Updated in the Last 7 Days
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start">
          <div className="grid gap-1.5">
            <label htmlFor={id("colour")} className={small}>
              Colour
            </label>
            <FacetPicker id={id("colour")} noun="Colour" plural="Colours" values={colours} onChange={(v) => setList("colour", v)} groups={colourGroups} labelFor={colourLabel} swatchFor={swatchFor} layout="swatches" guide="catalogue.colour" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={id("material")} className={small}>
              Material
            </label>
            <FacetPicker id={id("material")} noun="Material" plural="Materials" values={materials} onChange={(v) => setList("material", v)} groups={materialGroups} labelFor={materialLabel} layout="chips" guide="catalogue.material" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2 lg:col-span-1">
            <label htmlFor={id("price")} className={small}>
              Price Range (AUD)
            </label>
            <PricePicker
              id={id("price")}
              minId={id("min")}
              maxId={id("max")}
              minCents={minCents}
              maxCents={maxCents}
              summary={price}
              typedMin={typed.min}
              typedMax={typed.max}
              onTypeMin={(v) => type("min", v)}
              onTypeMax={(v) => type("max", v)}
              onPreset={(preset) => {
                const next = preset ? presetParams(preset) : { min: "", max: "" };
                setTyped((t) => ({ ...t, ...next }));
                now(preset ? next : { ...next, poa: "" });
              }}
              includePoa={includePoa}
              onIncludePoa={(on) => now({ poa: on ? "1" : "" })}
              guide="catalogue.price"
            />
          </div>
        </div>

        <fieldset className="mt-4 border-t border-border/70 pt-4">
          <legend className="float-left mb-2.5 w-full text-sm font-medium">
            Size <span className="font-normal text-muted-foreground">in Centimetres</span>
          </legend>
          <div className="clear-both grid gap-4 sm:grid-cols-3">
            {SIZE_FIELDS.map((f) => (
              <fieldset key={f.min} className="grid gap-1.5">
                <legend className={cn(small, "mb-1.5")}>{f.dim}</legend>
                <div className="grid grid-cols-2 gap-2">
                  <label htmlFor={id(f.min)} className="sr-only">
                    {f.short} From (cm)
                  </label>
                  <Input id={id(f.min)} value={typed[f.min]} onChange={(e) => type(f.min, e.target.value)} inputMode="decimal" placeholder="From" maxLength={7} autoComplete="off" className="bg-card" />
                  <label htmlFor={id(f.max)} className="sr-only">
                    {f.short} To (cm)
                  </label>
                  <Input id={id(f.max)} value={typed[f.max]} onChange={(e) => type(f.max, e.target.value)} inputMode="decimal" placeholder="To" maxLength={7} autoComplete="off" className="bg-card" />
                </div>
              </fieldset>
            ))}
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground">Width is the length of a sofa, table or rug. Only products with sizes on file are shown when a size is set.</p>
        </fieldset>
      </div>

      {chips.length ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4" data-guide="catalogue.active-filters">
          <span className="mr-1 text-xs font-medium text-muted-foreground">
            Active Filters<span className="sr-only">, {chips.length}</span>
          </span>
          {chips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => removeChip(chip)}
              aria-label={`Remove ${chip.label}`}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-muted pl-3.5 pr-2.5 text-sm transition-colors hover:bg-foreground hover:text-background pointer-coarse:h-11"
            >
              {chip.swatch ? <Swatch colour={chip.swatch} className="size-3.5" /> : null}
              {chip.label}
              <X aria-hidden className="size-3.5" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => clearKeys(["supplier", "type", "status", "shape", "added", "updated", "colour", "material", "min", "max", "poa", ...SIZE_FIELDS.flatMap((f) => [f.min, f.max])])}
            className="inline-flex h-10 items-center px-2 text-sm font-medium underline underline-offset-4 pointer-coarse:h-11"
          >
            Clear All
          </button>
        </div>
      ) : null}
    </form>
  );
}
