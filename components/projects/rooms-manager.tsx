"use client";

import {
  ArrowDown,
  ArrowUp,
  Bath,
  BedDouble,
  Briefcase,
  Car,
  Check,
  ChevronDown,
  CookingPot,
  Copy,
  DoorOpen,
  ImageDown,
  LayoutGrid,
  ListChecks,
  MoreHorizontal,
  PencilLine,
  Plus,
  Ruler,
  Shirt,
  Sofa,
  Trash2,
  Trees,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition, type ClipboardEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { deleteRoom, deleteRooms, duplicateRoom, moveRoom, saveRoom, updateRooms } from "@/app/(app)/projects/actions";
import { applyServerErrors, FormError, genericFailure, TextAreaField, TextField } from "@/components/form/field";
import { formActions, formBox, quietAction, secondAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { roomKindOf, type RoomKind } from "@/lib/listings/rooms";
import { formatMoney, parseMoney } from "@/lib/pricing/money";
import { areaM2, budgetError, budgetPercent, budgetTone, formatArea, formatSize, metresError, moveInOrder, nameError, parseSize, roomTypes, summariseRooms, tidyMetres, toneClasses } from "@/lib/projects/rooms-table";
import { cn } from "@/lib/utils";
import { roomSchema, type RoomInput } from "@/lib/validation/projects";

/** One room as the table shows it. chips say where it is up to, such as "3 items" and "Render done". */
export type RoomRow = {
  id: string;
  name: string;
  type: string | null;
  notes: string | null;
  values: RoomInput;
  budgetCents: number | null;
  selectedCents: number;
  chips: { label: string; done: boolean }[];
  openHref: string;
};

type Result = { ok: true } | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> } | null;

const empty: RoomInput = { name: "", type: "", length: "", width: "", height: "", budget: "", notes: "" };

const firstError = (r: Result) => (!r ? genericFailure : r.ok ? null : (r.formError ?? Object.values(r.fieldErrors ?? {}).flat()[0] ?? "Check the value"));

// ----- Room type pictures -----

const kindIcons: Partial<Record<RoomKind, LucideIcon>> = {
  living: Sofa,
  family: Sofa,
  rumpus: Sofa,
  media: Tv,
  kitchen: CookingPot,
  butlers_pantry: CookingPot,
  dining: UtensilsCrossed,
  main_bedroom: BedDouble,
  bedroom: BedDouble,
  kids_bedroom: BedDouble,
  bathroom: Bath,
  ensuite: Bath,
  powder: Bath,
  laundry: WashingMachine,
  study: Briefcase,
  entry: DoorOpen,
  hallway: DoorOpen,
  stairs: DoorOpen,
  walk_in_robe: Shirt,
  outdoor: Trees,
  garage: Car,
};

/** The picture for a room, from its type first and then its name. Office counts as a study. */
function roomIcon(type: string | null, name: string): LucideIcon {
  const kind = roomKindOf(type) ?? roomKindOf(name);
  return (kind && kindIcons[kind]) || LayoutGrid;
}

// ----- Moving between cells with Tab -----

/** Opens the next (or previous) editable cell in the table, so Tab walks through names, types, sizes and budgets. */
function openNeighbour(from: HTMLElement | null, back: boolean) {
  const table = from?.closest("[data-rooms-table]");
  if (!from || !table) return;
  const cells = [...table.querySelectorAll<HTMLElement>("[data-cell]")];
  const next = cells[cells.indexOf(from) + (back ? -1 : 1)];
  const control = next?.querySelector<HTMLElement>("select, button");
  if (!control) return;
  if (control.tagName === "BUTTON") control.click();
  else control.focus();
}

/** "Saved" with a tick, shown for a moment after a change is stored. */
function useSavedFlash() {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const flash = () => {
    setSaved(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1800);
  };
  return [saved, flash] as const;
}

function SavedTick({ show }: { show: boolean }) {
  return (
    <span aria-live="polite" className="inline-flex items-center gap-0.5 text-[12px] font-medium text-sage">
      {show ? (
        <>
          <Check aria-hidden className="size-3" strokeWidth={2.4} />
          Saved
        </>
      ) : null}
    </span>
  );
}

const cellButton = "-mx-1.5 min-w-0 cursor-text rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const cellInput = "h-8 min-w-0 rounded-md border border-input bg-card px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-invalid:border-destructive";
const dangerButton = "inline-flex h-8 items-center rounded-md bg-destructive px-3 text-[13px] font-medium whitespace-nowrap text-white transition-opacity hover:opacity-90 pointer-coarse:h-10 dark:text-[#1c1a18]";

/**
 * One value changed in place: click it, type, then Enter (or click away) saves and Escape leaves it as it was.
 * Tab saves and opens the next value. The check runs first; the change shows at once and goes back if saving fails.
 */
function InlineText({
  label,
  roomName,
  value,
  display,
  check,
  tidy = (v) => v.trim(),
  onCommit,
  align,
  prefix,
  inputMode,
  inputClassName,
  buttonClassName,
}: {
  label: string;
  roomName: string;
  value: string;
  display: ReactNode;
  check: (v: string) => string | null;
  tidy?: (v: string) => string;
  onCommit: (v: string) => Promise<boolean>;
  align?: "right";
  prefix?: string;
  inputMode?: "decimal" | "text";
  inputClassName?: string;
  buttonClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saved, flash] = useSavedFlash();
  const cell = useRef<HTMLDivElement>(null);
  const done = useRef(false);

  const open = () => {
    done.current = false;
    setDraft(value);
    setError(null);
    setEditing(true);
  };
  const commit = (then?: () => void) => {
    if (done.current) return;
    const next = tidy(draft);
    const problem = check(next);
    if (problem) return setError(problem);
    done.current = true;
    setEditing(false);
    then?.();
    if (next === value.trim()) return;
    void onCommit(next).then((ok) => ok && flash());
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      done.current = true;
      setError(null);
      setEditing(false);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const back = e.shiftKey;
      commit(() => requestAnimationFrame(() => openNeighbour(cell.current, back)));
    }
  };

  return (
    <div ref={cell} data-cell className={cn("min-w-0", align === "right" && "text-right")}>
      {editing ? (
        <span className="grid gap-1">
          <span className={cn("flex items-center gap-1", align === "right" && "justify-end")}>
            {prefix ? <span className="text-[13px] text-muted-foreground">{prefix}</span> : null}
            <input
              autoFocus
              aria-label={`${label} for ${roomName}`}
              value={draft}
              inputMode={inputMode}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={onKey}
              onBlur={() => commit()}
              aria-invalid={error ? true : undefined}
              className={cn(cellInput, "w-full", align === "right" && "text-right", inputClassName)}
            />
          </span>
          {error ? (
            <span role="alert" className="text-[12px] font-medium text-destructive">
              {error}
            </span>
          ) : null}
        </span>
      ) : (
        <span className={cn("flex min-w-0 items-center gap-1.5", align === "right" && "justify-end")}>
          {align === "right" ? <SavedTick show={saved} /> : null}
          <button type="button" aria-label={`${label} for ${roomName}. Change`} onClick={open} className={cn(cellButton, "truncate", align === "right" && "text-right", buttonClassName)}>
            {display}
          </button>
          {align !== "right" ? <SavedTick show={saved} /> : null}
        </span>
      )}
    </div>
  );
}

/** The room type as a small chip that opens the list of types. Words not in the list are kept as they are. */
function TypeChip({ roomName, value, onCommit }: { roomName: string; value: string; onCommit: (v: string) => Promise<boolean> }) {
  const [saved, flash] = useSavedFlash();
  const options: string[] = [...roomTypes];
  if (value && !options.some((o) => o.toLowerCase() === value.toLowerCase())) options.unshift(value);
  return (
    <span data-cell className="inline-flex items-center gap-1.5">
      <span className="relative inline-flex">
        <select
          aria-label={`Room type for ${roomName}`}
          value={options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? ""}
          onChange={(e) => void onCommit(e.target.value).then((ok) => ok && flash())}
          className={cn(
            "h-6 cursor-pointer appearance-none rounded-md bg-muted/70 py-0 pr-6 pl-2 text-[12px] font-medium text-foreground/80 ring-1 ring-foreground/10 transition-colors ring-inset hover:bg-muted hover:ring-foreground/25 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:h-8",
            !value && "text-muted-foreground",
          )}
        >
          <option value="">Add a Type</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-1.5 size-3 -translate-y-1/2 text-muted-foreground" strokeWidth={2} />
      </span>
      <SavedTick show={saved} />
    </span>
  );
}

/**
 * Length and width as one value, such as "4.2 × 3.6 m" with the floor area beside it. Click it for two small
 * fields. A size typed or pasted in one go, such as "4.2 x 3.6", fills both. A missing size is a dashed Add Size.
 */
function SizeCell({ room, onCommit }: { room: RoomRow; onCommit: (patch: Partial<RoomInput>) => Promise<boolean> }) {
  const { length, width } = room.values;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ length, width });
  const [errors, setErrors] = useState<{ length?: string; width?: string }>({});
  const [saved, flash] = useSavedFlash();
  const cell = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const size = formatSize(length, width);
  const area = formatArea(areaM2(length, width));

  const open = () => {
    done.current = false;
    setDraft({ length, width });
    setErrors({});
    setEditing(true);
  };
  const commit = (then?: () => void) => {
    if (done.current) return;
    const next = { length: tidyMetres(draft.length), width: tidyMetres(draft.width) };
    const problems = { length: metresError(next.length) ?? undefined, width: metresError(next.width) ?? undefined };
    if (problems.length || problems.width) return setErrors(problems);
    done.current = true;
    setEditing(false);
    then?.();
    if (next.length === length && next.width === width) return;
    void onCommit(next).then((ok) => ok && flash());
  };
  const onKey = (which: "length" | "width") => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      done.current = true;
      setEditing(false);
    } else if (e.key === "Tab" && ((which === "width" && !e.shiftKey) || (which === "length" && e.shiftKey))) {
      e.preventDefault();
      const back = e.shiftKey;
      commit(() => requestAnimationFrame(() => openNeighbour(cell.current, back)));
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const both = parseSize(e.clipboardData.getData("text"));
    if (!both) return;
    e.preventDefault();
    setDraft(both);
  };
  // Leaving both fields saves, but moving from length to width does not.
  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    commit();
  };
  const field = (which: "length" | "width") => (
    <input
      autoFocus={which === "length"}
      aria-label={`${which === "length" ? "Length" : "Width"} in metres for ${room.name}`}
      placeholder={which === "length" ? "Length" : "Width"}
      value={draft[which]}
      inputMode="decimal"
      onChange={(e) => {
        const text = e.target.value;
        const both = which === "length" ? parseSize(text) : null;
        setDraft(both ?? { ...draft, [which]: text });
        setErrors({});
      }}
      onFocus={(e) => e.currentTarget.select()}
      onPaste={onPaste}
      onKeyDown={onKey(which)}
      aria-invalid={errors[which] ? true : undefined}
      className={cn(cellInput, "w-[4.25rem] text-right")}
    />
  );

  return (
    <div ref={cell} data-cell className="min-w-0">
      {editing ? (
        <span className="grid gap-1" onBlur={onBlur}>
          <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
            {field("length")}
            <span aria-hidden>×</span>
            {field("width")}
            <span>m</span>
          </span>
          {errors.length || errors.width ? (
            <span role="alert" className="text-[12px] font-medium text-destructive">
              {errors.length ?? errors.width}
            </span>
          ) : null}
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5">
          {size ? (
            <button type="button" aria-label={`Size of ${room.name}: ${size}${area ? `, ${area}` : ""}. Change`} onClick={open} className={cn(cellButton, "text-sm whitespace-nowrap")}>
              <span className="tabular-nums">{size}</span>
              {area ? <span className="ml-2 text-[13px] text-muted-foreground tabular-nums">{area}</span> : null}
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Add the size of ${room.name}`}
              onClick={open}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-clay/55 px-2.5 text-[12.5px] font-medium text-clay transition-colors hover:border-clay hover:bg-clay/[0.06] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:h-9"
            >
              <Ruler aria-hidden className="size-3.5" strokeWidth={1.9} />
              Add Size
            </button>
          )}
          <SavedTick show={saved} />
        </span>
      )}
    </div>
  );
}

/** What is selected for a room against its budget, with a slim bar: sage under 90%, ochre to 100%, clay over. */
function SelectedCell({ selectedCents, budgetCents }: { selectedCents: number; budgetCents: number | null }) {
  if (budgetCents == null) {
    return (
      <p className="text-[13px] text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">{formatMoney(selectedCents)}</span> selected, no budget
      </p>
    );
  }
  const tone = budgetTone(selectedCents, budgetCents);
  const percent = budgetPercent(selectedCents, budgetCents);
  const over = selectedCents - budgetCents;
  return (
    <div className="grid gap-1.5" title={over > 0 ? `${formatMoney(over)} over the budget` : undefined}>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0 truncate">
          <span className="font-medium tabular-nums">{formatMoney(selectedCents)}</span> <span className="text-muted-foreground tabular-nums">of {formatMoney(budgetCents)}</span>
        </span>
        {percent != null ? <span className={cn("shrink-0 font-medium tabular-nums", toneClasses[tone].text)}>{percent}%</span> : null}
      </div>
      <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
        <span className={cn("block h-full rounded-full transition-[width]", toneClasses[tone].bar)} style={{ width: `${Math.min(100, percent ?? 0)}%` }} />
      </span>
      {over > 0 ? <span className="sr-only">{formatMoney(over)} over the budget</span> : null}
    </div>
  );
}

function ProgressChips({ chips }: { chips: RoomRow["chips"] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {chips.map((c) => (
        <span
          key={c.label}
          className={cn("inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[12px] font-medium whitespace-nowrap", c.done ? "border-foreground/10 bg-muted/70 text-foreground/80" : "border-dashed border-foreground/20 text-muted-foreground")}
        >
          {c.done ? <Check aria-hidden className="size-3 text-sage" strokeWidth={2.4} /> : null}
          {c.label}
        </span>
      ))}
    </span>
  );
}

// ----- The add and edit form -----

function RoomForm({ projectId, roomId, initial, onDone }: { projectId: string; roomId: string | null; initial: RoomInput; onDone: () => void }) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RoomInput>({ resolver: zodResolver(roomSchema), mode: "onTouched", defaultValues: initial });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await saveRoom(projectId, roomId, values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<RoomInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      toast.success(roomId ? "Room saved" : "Room added");
      onDone();
    } catch {
      setFormError(genericFailure);
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label={roomId ? "Edit room" : "Add room"} className={cn(formBox, "gap-1")}>
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <TextField<RoomInput> name="name" label="Room Name" maxLength={80} placeholder="For example, Living Room" autoComplete="off" autoFocus />
          <TextField<RoomInput> name="type" label="Room Type" maxLength={60} placeholder="For example, Living" autoComplete="off" />
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
          <TextField<RoomInput> name="length" label="Length (m)" tip="room.dimensions" inputMode="decimal" autoComplete="off" />
          <TextField<RoomInput> name="width" label="Width (m)" inputMode="decimal" autoComplete="off" />
          <TextField<RoomInput> name="height" label="Ceiling Height (m)" inputMode="decimal" autoComplete="off" />
          <TextField<RoomInput> name="budget" label="Room Budget (AUD)" tip="room.budget" inputMode="decimal" before="$" format="dollars" autoComplete="off" />
        </div>
        <TextAreaField<RoomInput> name="notes" label="Notes" rows={2} />
        <FormError message={formError} />
        <div className={formActions}>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : roomId ? "Save Room" : "Add Room"}
          </Button>
          <button type="button" className={secondAction} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

// ----- The table -----

type Change = { kind: "patch"; id: string; values: Partial<RoomInput> } | { kind: "bulk"; ids: string[]; values: Partial<RoomInput> } | { kind: "remove"; ids: string[] } | { kind: "order"; ids: string[] };

function withValues(room: RoomRow, values: Partial<RoomInput>): RoomRow {
  const next = { ...room.values, ...values };
  return { ...room, name: next.name, type: next.type || null, values: next, budgetCents: values.budget === undefined ? room.budgetCents : parseMoney(next.budget) };
}

function applyChange(rooms: RoomRow[], change: Change): RoomRow[] {
  switch (change.kind) {
    case "patch":
      return rooms.map((r) => (r.id === change.id ? withValues(r, change.values) : r));
    case "bulk":
      return rooms.map((r) => (change.ids.includes(r.id) ? withValues(r, change.values) : r));
    case "remove":
      return rooms.filter((r) => !change.ids.includes(r.id));
    case "order":
      return change.ids.map((id) => rooms.find((r) => r.id === id)).filter((r): r is RoomRow => Boolean(r));
  }
}

// Columns on wide screens: [tick], the room, its size, what is selected, the budget, where it is up to, the actions.
const columns = (bulk: boolean) =>
  cn(
    "lg:grid lg:items-center lg:gap-x-5",
    bulk ? "lg:grid-cols-[1.25rem_minmax(0,1.5fr)_minmax(0,1.05fr)_minmax(0,1.35fr)_7.5rem_minmax(0,1fr)_auto]" : "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.05fr)_minmax(0,1.35fr)_7.5rem_minmax(0,1fr)_auto]",
  );

const checkbox = "size-4 cursor-pointer rounded accent-foreground";

function Stat({ label, children, guide }: { label: string; children: ReactNode; guide?: string }) {
  return (
    <div className="grid min-w-0 content-start gap-0.5" data-guide={guide}>
      <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      <span className="text-lg leading-tight font-semibold tabular-nums">{children}</span>
    </div>
  );
}

function SideActions({ plansHref, listingHref }: { plansHref: string; listingHref: string | null }) {
  return (
    <>
      <Link href={plansHref} className={smallAction} data-guide="rooms.from-plan">
        <Ruler aria-hidden />
        Fill Sizes From Floor Plan
      </Link>
      {listingHref ? (
        <Link href={listingHref} className={smallAction} data-guide="rooms.listing">
          <ImageDown aria-hidden />
          Import the Listing
        </Link>
      ) : null}
    </>
  );
}

export function RoomsManager({ projectId, rooms, plansHref, listingHref }: { projectId: string; rooms: RoomRow[]; plansHref: string; listingHref: string | null }) {
  const [shown, change] = useOptimistic(rooms, applyChange);
  const [, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  /** Shows a change at once, runs the save (which sends the fresh page back), and puts things back if it fails. */
  const run = (update: Change | null, call: () => Promise<Result>, failure: string) =>
    new Promise<boolean>((resolve) => {
      startTransition(async () => {
        if (update) change(update);
        const result = await call().catch(() => null);
        const problem = firstError(result);
        if (problem) toast.error(`${failure} ${problem}`);
        resolve(!problem);
      });
    });

  const save = (room: RoomRow, values: Partial<RoomInput>) => run({ kind: "patch", id: room.id, values }, () => saveRoom(projectId, room.id, { ...room.values, ...values }), `${room.name} was not saved, so it is back as it was.`);

  const move = (room: RoomRow, direction: "up" | "down") => {
    const ids = moveInOrder(
      shown.map((r) => r.id),
      room.id,
      direction,
    );
    if (ids) void run({ kind: "order", ids }, () => moveRoom(projectId, room.id, direction), "The room could not be moved.");
  };
  const duplicate = (room: RoomRow) => void run(null, () => duplicateRoom(projectId, room.id), "The room could not be copied.").then((ok) => ok && toast.success(`${room.name} copied`));
  const remove = (room: RoomRow) => {
    setConfirming(null);
    void run({ kind: "remove", ids: [room.id] }, () => deleteRoom(projectId, room.id), "The room could not be removed.").then((ok) => ok && toast.success("Room removed"));
  };
  const toggle = (id: string, on: boolean) => setPicked((now) => (on ? [...now, id] : now.filter((p) => p !== id)));

  const summary = summariseRooms(shown.map((r) => ({ length: r.values.length, width: r.values.width, budgetCents: r.budgetCents, selectedCents: r.selectedCents })));
  const overallTone = budgetTone(summary.selectedCents, summary.budgetCents || null);
  const overallPercent = budgetPercent(summary.selectedCents, summary.budgetCents || null);
  const pickedHere = picked.filter((id) => shown.some((r) => r.id === id));
  const allPicked = shown.length > 0 && pickedHere.length === shown.length;

  if (shown.length === 0 && !adding) {
    return (
      <div className="flex flex-col items-center px-6 py-12 text-center" data-guide="rooms.empty">
        <span className="flex size-12 items-center justify-center rounded-xl bg-muted ring-1 ring-foreground/10">
          <LayoutGrid aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.6} />
        </span>
        <h3 className="mt-4 text-base font-semibold">No Rooms Yet</h3>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">Add each room you are designing. You can also bring in sizes from the floor plan, or photos from the property listing.</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className={smallPrimary} data-guide="rooms.add" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a Room
          </button>
          <SideActions plansHref={plansHref} listingHref={listingHref} />
        </div>
      </div>
    );
  }

  return (
    <div data-rooms-table>
      {/* The summary strip: the figures on the left, the page's actions on the right. */}
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 px-5 py-4" data-guide="rooms.summary">
        <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:flex sm:flex-wrap">
          <Stat label="Rooms">{summary.rooms}</Stat>
          <Stat label="Sized" guide="rooms.sized">
            <span className={summary.sized < summary.rooms ? "text-clay" : undefined}>
              {summary.sized} of {summary.rooms}
            </span>{" "}
            <span className="text-sm font-normal text-muted-foreground">sized</span>
          </Stat>
          <Stat label="Total Budget">{summary.budgetCents ? formatMoney(summary.budgetCents) : <span className="text-muted-foreground">None Set</span>}</Stat>
          <div className="grid min-w-36 content-start gap-0.5">
            <span className="text-[12px] font-medium text-muted-foreground">Selected So Far</span>
            <span className="text-lg leading-tight font-semibold tabular-nums">
              {formatMoney(summary.selectedCents)}
              {overallPercent != null ? <span className={cn("ml-1.5 text-sm font-medium", toneClasses[overallTone].text)}>{overallPercent}%</span> : null}
            </span>
            {overallPercent != null ? (
              <span aria-hidden className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
                <span className={cn("block h-full rounded-full", toneClasses[overallTone].bar)} style={{ width: `${Math.min(100, overallPercent)}%` }} />
              </span>
            ) : null}
          </div>
          {summary.over > 0 ? (
            <Stat label="Over Budget" guide="rooms.over-count">
              <span className="text-destructive">{summary.over === 1 ? "1 room" : `${summary.over} rooms`}</span>
            </Stat>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!adding ? (
            <button type="button" className={smallPrimary} data-guide="rooms.add" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add a Room
            </button>
          ) : null}
          <SideActions plansHref={plansHref} listingHref={listingHref} />
          {shown.length ? (
            <button
              type="button"
              className={cn(smallAction, bulk && "bg-muted ring-foreground/30")}
              aria-pressed={bulk}
              data-guide="rooms.bulk"
              onClick={() => {
                setBulk(!bulk);
                setPicked([]);
              }}
            >
              <ListChecks aria-hidden />
              {bulk ? "Done Editing" : "Bulk Edit"}
            </button>
          ) : null}
        </div>
      </div>

      {adding ? (
        <div className="border-t border-border/70 px-5 py-4">
          <RoomForm projectId={projectId} roomId={null} initial={empty} onDone={() => setAdding(false)} />
        </div>
      ) : null}

      {bulk && shown.length ? (
        <BulkBar
          count={pickedHere.length}
          onApply={async (values) => {
            const ids = pickedHere;
            const ok = await run({ kind: "bulk", ids, values }, () => updateRooms(projectId, { ids, ...values }), "The rooms were not changed.");
            if (ok) toast.success(ids.length === 1 ? "1 room changed" : `${ids.length} rooms changed`);
            return ok;
          }}
          onDelete={async () => {
            const ids = pickedHere;
            const ok = await run({ kind: "remove", ids }, () => deleteRooms(projectId, ids), "The rooms were not removed.");
            if (ok) {
              toast.success(ids.length === 1 ? "1 room removed" : `${ids.length} rooms removed`);
              setPicked([]);
            }
          }}
        />
      ) : null}

      {shown.length > 0 ? (
        <>
          <div className={cn("hidden border-t border-border/70 px-5 py-2 text-[12.5px] font-medium text-muted-foreground", columns(bulk))}>
            {bulk ? <input type="checkbox" className={checkbox} aria-label="Choose every room" checked={allPicked} onChange={() => setPicked(allPicked ? [] : shown.map((r) => r.id))} /> : null}
            <span>Room</span>
            <span>Size</span>
            <span>Selected</span>
            <span className="text-right">Budget</span>
            <span>Progress</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {shown.map((room, i) => {
              const Icon = roomIcon(room.type, room.name);
              const isPicked = pickedHere.includes(room.id);
              const tick = (className: string) => <input type="checkbox" className={cn(checkbox, className)} aria-label={`Choose ${room.name}`} checked={isPicked} onChange={(e) => toggle(room.id, e.target.checked)} />;
              return (
                <li key={room.id} className={cn("px-5 py-3 transition-colors hover:bg-foreground/[0.025]", isPicked && "bg-foreground/[0.04] hover:bg-foreground/[0.05]")}>
                  {editing === room.id ? (
                    <div className="py-1.5">
                      <RoomForm projectId={projectId} roomId={room.id} initial={room.values} onDone={() => setEditing(null)} />
                    </div>
                  ) : (
                    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5", columns(bulk))}>
                      {bulk ? tick("hidden lg:block") : null}

                      <div className="flex min-w-0 items-start gap-3">
                        {bulk ? tick("mt-2.5 lg:hidden") : null}
                        <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted ring-1 ring-foreground/10">
                          <Icon className="size-[18px] text-foreground/70" strokeWidth={1.6} />
                        </span>
                        <div className="grid min-w-0 justify-items-start gap-0.5">
                          <InlineText label="Room name" roomName={room.name} value={room.values.name} display={room.name} check={nameError} onCommit={(name) => save(room, { name })} buttonClassName="font-medium" />
                          <TypeChip roomName={room.name} value={room.values.type} onCommit={(type) => save(room, { type })} />
                        </div>
                      </div>

                      <div className="col-start-1 min-w-0 lg:col-start-auto" data-guide={i === 0 ? "rooms.size" : undefined}>
                        <SizeCell room={room} onCommit={(values) => save(room, values)} />
                      </div>

                      <div className="col-start-1 min-w-0 lg:col-start-auto">
                        <SelectedCell selectedCents={room.selectedCents} budgetCents={room.budgetCents} />
                      </div>

                      <div className="col-start-2 row-start-1 min-w-0 lg:col-start-auto lg:row-start-auto">
                        <InlineText
                          label="Room budget"
                          roomName={room.name}
                          value={room.values.budget}
                          display={room.budgetCents == null ? <span className="text-[13px] font-normal text-muted-foreground">Add Budget</span> : formatMoney(room.budgetCents)}
                          check={budgetError}
                          tidy={(v) => v.replace(/[$,\s]/g, "")}
                          onCommit={(budget) => save(room, { budget })}
                          align="right"
                          prefix="$"
                          inputMode="decimal"
                          inputClassName="w-24"
                          buttonClassName="font-medium tabular-nums"
                        />
                      </div>

                      <div className="col-start-1 min-w-0 lg:col-start-auto">
                        <ProgressChips chips={room.chips} />
                      </div>

                      <div className="col-span-2 flex items-center gap-1 lg:col-span-1 lg:justify-end">
                        {confirming === room.id ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] text-muted-foreground">Remove {room.name}?</span>
                            <button type="button" className={dangerButton} onClick={() => remove(room)}>
                              Confirm Remove
                            </button>
                            <button type="button" autoFocus className={quietAction} onClick={() => setConfirming(null)}>
                              Keep
                            </button>
                          </span>
                        ) : (
                          <>
                            <Link href={room.openHref} className={smallAction}>
                              Open Room
                            </Link>
                            <DropdownMenu>
                              <DropdownMenuTrigger aria-label={`More actions for ${room.name}`} className={cn(quietAction, "px-2")}>
                                <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.8} />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-auto min-w-48">
                                <DropdownMenuItem onClick={() => setEditing(room.id)}>
                                  <PencilLine aria-hidden strokeWidth={1.8} />
                                  Edit All Details
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => duplicate(room)}>
                                  <Copy aria-hidden strokeWidth={1.8} />
                                  Duplicate
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={i === 0} onClick={() => move(room, "up")}>
                                  <ArrowUp aria-hidden strokeWidth={1.8} />
                                  Move Up
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={i === shown.length - 1} onClick={() => move(room, "down")}>
                                  <ArrowDown aria-hidden strokeWidth={1.8} />
                                  Move Down
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onClick={() => setConfirming(room.id)}>
                                  <Trash2 aria-hidden strokeWidth={1.8} />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Bulk Edit: set one type or budget on every chosen room, or remove them all after one more press. */
function BulkBar({ count, onApply, onDelete }: { count: number; onApply: (values: Partial<RoomInput>) => Promise<boolean>; onDelete: () => Promise<void> }) {
  const [type, setType] = useState<string | null>(null);
  const [budget, setBudget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const none = count === 0;

  const apply = async () => {
    const values: Partial<RoomInput> = {};
    if (type !== null) values.type = type;
    if (budget.trim()) {
      const tidy = budget.replace(/[$,\s]/g, "");
      const problem = budgetError(tidy);
      if (problem) return setError(problem);
      values.budget = tidy;
    }
    if (!Object.keys(values).length) return setError("Choose a type or type a budget to set");
    setError(null);
    if (await onApply(values)) {
      setType(null);
      setBudget("");
    }
  };

  return (
    <div className="grid gap-2 border-t border-border/70 bg-muted/40 px-5 py-3" data-guide="rooms.bulk-bar">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-sm font-medium">{none ? "Tick the rooms to change" : count === 1 ? "1 room chosen" : `${count} rooms chosen`}</span>
        <span className="relative inline-flex">
          <select aria-label="Type for the chosen rooms" disabled={none} value={type ?? "__keep"} onChange={(e) => setType(e.target.value === "__keep" ? null : e.target.value)} className={cn(smallAction, "appearance-none pr-7")}>
            <option value="__keep">Set Type</option>
            {roomTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            <option value="">No Type</option>
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={2} />
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="text-[13px] text-muted-foreground">$</span>
          <input
            aria-label="Budget for each chosen room"
            placeholder="Set Budget"
            inputMode="decimal"
            disabled={none}
            value={budget}
            onChange={(e) => {
              setBudget(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void apply()}
            aria-invalid={error ? true : undefined}
            className={cn(cellInput, "w-28")}
          />
        </span>
        <button type="button" className={smallPrimary} disabled={none} onClick={() => void apply()}>
          Apply
        </button>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />
        {asking && !none ? (
          <>
            <button
              type="button"
              className={dangerButton}
              onClick={() => {
                setAsking(false);
                void onDelete();
              }}
            >
              Confirm Remove {count === 1 ? "1 Room" : `${count} Rooms`}
            </button>
            <button type="button" autoFocus className={quietAction} onClick={() => setAsking(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className={cn(quietAction, "text-destructive hover:text-destructive [&_svg]:text-destructive")} disabled={none} onClick={() => setAsking(true)}>
            <Trash2 aria-hidden />
            Delete Chosen
          </button>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
