"use client";

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bath,
  BedDouble,
  Briefcase,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  CookingPot,
  Copy,
  DoorOpen,
  ImageDown,
  LayoutGrid,
  ListChecks,
  PencilLine,
  Plus,
  Ruler,
  Search,
  Shirt,
  Sofa,
  Sparkles,
  Trash2,
  Trees,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition, type ClipboardEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { deleteRoom, deleteRooms, duplicateRoom, moveRoom, saveRoom, updateRooms } from "@/app/(app)/projects/actions";
import { DashFigure, FigureRow } from "@/components/dashboard/parts";
import { applyServerErrors, FormError, genericFailure, TextAreaField, TextField } from "@/components/form/field";
import { formActions, formBox, quietAction, secondAction, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { roomKindOf, type RoomKind } from "@/lib/listings/rooms";
import { formatMoney, parseMoney } from "@/lib/pricing/money";
import { budgetError, budgetPercent, budgetTone, metresError, moveInOrder, nameError, parseSize, roomTypes, sizeLabel, summariseRooms, tidyMetres, toneClasses, chosenLine, areaM2, formatArea, formatSize, type RoomStep } from "@/lib/projects/rooms-table";
import type { RoomPanel } from "@/lib/projects/room-panel-data";
import { cn } from "@/lib/utils";
import { roomSchema, type RoomInput } from "@/lib/validation/projects";

/** One room as the table shows it: its values, its five steps, and what the open panel shows and links to. */
export type RoomRow = {
  id: string;
  name: string;
  type: string | null;
  notes: string | null;
  values: RoomInput;
  budgetCents: number | null;
  selectedCents: number;
  progress: { steps: RoomStep[]; next: string };
  panel: RoomPanel;
  links: { room: string; schemes: string; products: string; selections: string; renders: string; inspiration: string };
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

// ----- Layout -----

/**
 * The one grid every header and row shares, so each heading sits over its values: the open chevron, the room, its
 * size (wide enough for the whole pill), what is selected, the budget (right aligned) and the five step meter.
 * Bulk Edit adds a tick box first.
 */
const grid = (bulk: boolean) =>
  cn(
    "lg:grid lg:items-center lg:gap-x-4",
    bulk ? "lg:grid-cols-[20px_20px_minmax(0,2fr)_168px_minmax(0,1.4fr)_120px_minmax(0,1.2fr)]" : "lg:grid-cols-[20px_minmax(0,2fr)_168px_minmax(0,1.4fr)_120px_minmax(0,1.2fr)]",
  );

// ----- Moving between cells with Tab -----

/**
 * Opens the next (or previous) editable cell, so Tab walks through names, types, sizes and budgets. A cell marked
 * data-cell="focus" (the type chip) only takes focus, so Tab never pops its list open.
 */
function openNeighbour(from: HTMLElement | null, back: boolean) {
  const table = from?.closest("[data-rooms-table]");
  if (!from || !table) return;
  const cells = [...table.querySelectorAll<HTMLElement>("[data-cell]")];
  const next = cells[cells.indexOf(from) + (back ? -1 : 1)];
  const control = next?.querySelector<HTMLElement>("button");
  if (!control) return;
  if (next.dataset.cell === "focus") control.focus();
  else control.click();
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

/** A small tick with "Saved" that floats beside a value, so it never moves the row. */
function SavedTick({ show, side = "right" }: { show: boolean; side?: "right" | "left" }) {
  return (
    <span
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute top-1/2 z-10 inline-flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-card px-1 text-[11px] font-medium whitespace-nowrap text-sage transition-opacity",
        side === "right" ? "left-full ml-1" : "right-full mr-1",
        show ? "opacity-100" : "opacity-0",
      )}
    >
      {show ? (
        <>
          <Check aria-hidden className="size-3" strokeWidth={2.4} />
          Saved
        </>
      ) : null}
    </span>
  );
}

/** A check message under a field while it is being changed. It floats, so the row keeps its height. */
function CellError({ message, align }: { message: string | null | undefined; align?: "right" }) {
  if (!message) return null;
  return (
    <span role="alert" className={cn("absolute top-full z-20 mt-1 rounded-md bg-popover px-2 py-1 text-[12px] font-medium whitespace-nowrap text-destructive shadow-md ring-1 ring-foreground/10", align === "right" ? "right-0" : "left-0")}>
      {message}
    </span>
  );
}

const cellButton =
  "group/edit -mx-1.5 inline-flex max-w-[calc(100%+0.75rem)] cursor-text items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left break-words transition-colors hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
/** The small pencil that shows on hover or focus, so it is clear a value can be changed in place. */
const pencil = "size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100 pointer-coarse:opacity-60";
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
    <div ref={cell} data-cell className={cn("relative flex min-w-0", align === "right" && "justify-end")}>
      {editing ? (
        <span className={cn("flex w-full items-center gap-1", align === "right" && "justify-end")}>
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
            className={cn(cellInput, "w-full", align === "right" && "text-right")}
          />
          <CellError message={error} align={align} />
        </span>
      ) : (
        <span className="relative inline-flex min-w-0 max-w-full">
          <button type="button" aria-label={`${label} for ${roomName}. Change`} onClick={open} className={cn(cellButton, align === "right" && "flex-row-reverse text-right", buttonClassName)}>
            <span className="min-w-0">{display}</span>
            <PencilLine aria-hidden className={pencil} strokeWidth={1.9} />
          </button>
          <SavedTick show={saved} side={align === "right" ? "left" : "right"} />
        </span>
      )}
    </div>
  );
}

/** The room type as small muted words with one chevron. It opens the list of types; other words are kept. */
function TypeChip({ roomName, value, onCommit }: { roomName: string; value: string; onCommit: (v: string) => Promise<boolean> }) {
  const [saved, flash] = useSavedFlash();
  const options: string[] = [...roomTypes];
  if (value && !options.some((o) => o.toLowerCase() === value.toLowerCase())) options.unshift(value);
  const current = options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? "";
  return (
    <span data-cell="focus" className="relative inline-flex w-max shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Room type for ${roomName}: ${value || "none"}. Change`}
          className="-mx-1 inline-flex h-5 w-max shrink-0 items-center gap-0.5 rounded px-1 text-[12px] whitespace-nowrap text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none data-popup-open:bg-foreground/[0.05] pointer-coarse:h-8"
        >
          <span>{value || "Add a Type"}</span>
          <ChevronDown aria-hidden className="size-3 shrink-0" strokeWidth={2} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-auto min-w-40">
          <DropdownMenuRadioGroup value={current} onValueChange={(v) => void onCommit(String(v)).then((ok) => ok && flash())}>
            {options.map((o) => (
              <DropdownMenuRadioItem key={o} value={o}>
                {o}
              </DropdownMenuRadioItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuRadioItem value="">No Type</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <SavedTick show={saved} />
    </span>
  );
}

/**
 * Length and width as one compact pill, such as "4.2 × 3.6 m · 15.1 m²". Click it for two small fields. A size
 * typed or pasted in one go, such as "4.2 x 3.6", fills both. A missing size is a dashed clay Add Size.
 */
function SizeCell({ room, onCommit }: { room: RoomRow; onCommit: (patch: Partial<RoomInput>) => Promise<boolean> }) {
  const { length, width } = room.values;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ length, width });
  const [errors, setErrors] = useState<{ length?: string; width?: string }>({});
  const [saved, flash] = useSavedFlash();
  const cell = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const label = sizeLabel(length, width);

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
      placeholder={which === "length" ? "L" : "W"}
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
      className={cn(cellInput, "h-7 w-[3.25rem] px-1.5 text-right text-[13px]")}
    />
  );

  return (
    <div ref={cell} data-cell className="relative flex min-w-0">
      {editing ? (
        <span className="flex items-center gap-1 text-[12px] text-muted-foreground" onBlur={onBlur}>
          {field("length")}
          <span aria-hidden>×</span>
          {field("width")}
          <span>m</span>
          <CellError message={errors.length ?? errors.width} />
        </span>
      ) : (
        <span className="relative inline-flex">
          {label ? (
            <button
              type="button"
              title={label}
              aria-label={`Size of ${room.name}: ${label}. Change`}
              onClick={open}
              className="group/edit inline-flex h-7 items-center gap-1 rounded-full bg-muted/70 px-2 text-[12px] whitespace-nowrap text-foreground/85 tabular-nums ring-1 ring-foreground/10 transition-colors ring-inset hover:bg-muted hover:ring-foreground/25 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:h-9"
            >
              <span>{label}</span>
              <PencilLine aria-hidden className={pencil} strokeWidth={1.9} />
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Add the size of ${room.name}`}
              onClick={open}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-clay/55 px-2.5 text-[12px] font-medium text-clay transition-colors hover:border-clay hover:bg-clay/[0.06] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:h-9"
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

/** What is selected against the budget, with the share beside it and a 4px bar the width of the cell beneath. */
function SelectedCell({ selectedCents, budgetCents }: { selectedCents: number; budgetCents: number | null }) {
  if (budgetCents == null) {
    return (
      <p className="text-[13px] text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">{formatMoney(selectedCents)}</span> selected, no budget
      </p>
    );
  }
  const tone = budgetTone(selectedCents, budgetCents);
  const percent = budgetPercent(selectedCents, budgetCents) ?? 0;
  const over = selectedCents - budgetCents;
  return (
    <div className="grid gap-1.5" title={over > 0 ? `${formatMoney(over)} over the budget` : undefined}>
      <p className="text-[13px] tabular-nums">
        <span className="font-medium">{formatMoney(selectedCents)}</span> <span className="text-muted-foreground">of {formatMoney(budgetCents)}</span>
        <span className={cn("ml-2 text-[12px]", tone === "under" ? "text-muted-foreground" : cn("font-medium", toneClasses[tone].text))}>{percent}%</span>
        {over > 0 ? <span className="sr-only">, {formatMoney(over)} over the budget</span> : null}
      </p>
      <span aria-hidden className={track}>
        <span className={cn("block h-full rounded-full transition-[width]", toneClasses[tone].bar)} style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
    </div>
  );
}

/** The bar's track: clearly visible in light and dark, 4px high, the full width of its cell. */
const track = "block h-1 w-full overflow-hidden rounded-full bg-foreground/10 dark:bg-foreground/15";

/** The five steps as short segments, sage when done, with what to do next in a few muted words. */
function ProgressMeter({ progress }: { progress: RoomRow["progress"] }) {
  const done = progress.steps.filter((s) => s.done).length;
  return (
    <div className="grid justify-items-start gap-1.5">
      <span role="img" aria-label={`${done} of 5 steps done: ${progress.steps.map((s) => `${s.label} ${s.done ? "done" : "to do"}`).join(", ")}`} className="flex gap-0.5">
        {progress.steps.map((s) => (
          <span key={s.key} title={`${s.label}${s.done ? ", done" : ""}`} className={cn("h-1 w-5 rounded-full", s.done ? "bg-sage" : "bg-foreground/10 dark:bg-foreground/15")} />
        ))}
      </span>
      <span className={cn("text-[12px] leading-4 whitespace-nowrap", progress.next === "Ready" ? "font-medium text-sage" : "text-muted-foreground")}>{progress.next}</span>
    </div>
  );
}

/** The notes for a room, changed in place: click, type, then click away or press Ctrl and Enter. Escape cancels. */
function NotesEditor({ roomName, value, onCommit }: { roomName: string; value: string; onCommit: (v: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saved, flash] = useSavedFlash();
  const done = useRef(false);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const next = draft.trim();
    if (next.length > 2000) return void toast.error("Keep the notes under 2,000 characters.");
    if (next !== value.trim()) void onCommit(next).then((ok) => ok && flash());
  };
  if (editing) {
    return (
      <textarea
        autoFocus
        aria-label={`Notes for ${roomName}`}
        value={draft}
        rows={3}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            done.current = true;
            setEditing(false);
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            commit();
          }
        }}
        className="w-full rounded-md border border-input bg-card px-2.5 py-2 text-[13px] leading-relaxed focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      />
    );
  }
  return (
    <span className="relative inline-flex max-w-full">
      <button
        type="button"
        aria-label={`Notes for ${roomName}. Change`}
        onClick={() => {
          done.current = false;
          setDraft(value);
          setEditing(true);
        }}
        className={cn(cellButton, "items-start text-[13px] leading-relaxed whitespace-pre-line", !value && "text-muted-foreground")}
      >
        <span className="min-w-0">{value || "Add Notes"}</span>
        <PencilLine aria-hidden className={cn(pencil, "mt-1")} strokeWidth={1.9} />
      </button>
      <SavedTick show={saved} />
    </span>
  );
}

const panelHeading = "text-[12px] font-medium text-muted-foreground";
const thumb = "size-full bg-muted object-cover";

/**
 * The open room: its facts on the left, what is chosen in the middle, its latest renders or inspiration on the
 * right, then the room's actions. Every value here also changes in place.
 */
function RoomDetails({ room, index, count, onSave, onEditAll, onDuplicate, onMove, onDelete }: { room: RoomRow; index: number; count: number; onSave: (values: Partial<RoomInput>) => Promise<boolean>; onEditAll: () => void; onDuplicate: () => void; onMove: (direction: "up" | "down") => void; onDelete: () => void }) {
  const [asking, setAsking] = useState(false);
  const { panel, links } = room;
  const size = formatSize(room.values.length, room.values.width);
  const area = formatArea(areaM2(room.values.length, room.values.width));
  const pictures = panel.renders.length ? { kind: "Renders", list: panel.renders, href: links.renders } : { kind: "Inspiration", list: panel.inspiration, href: links.inspiration };
  return (
    <div className="grid gap-4 rounded-xl bg-muted/50 p-4 ring-1 ring-foreground/[0.06] dark:bg-muted/30">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-label={`${room.name} facts`} className="grid content-start gap-3">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            <div className="grid gap-0.5">
              <dt className={panelHeading}>Size</dt>
              <dd className="tabular-nums">{size ? `${size}${area ? `, ${area}` : ""}` : <span className="text-clay">Not measured yet</span>}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className={panelHeading}>Budget</dt>
              <dd className="tabular-nums">{room.budgetCents == null ? <span className="text-muted-foreground">Not set</span> : formatMoney(room.budgetCents)}</dd>
            </div>
            <div className="col-span-2 grid gap-1">
              <dt className={panelHeading}>Selected</dt>
              <dd>
                <SelectedCell selectedCents={room.selectedCents} budgetCents={room.budgetCents} />
              </dd>
            </div>
            <div className="col-span-2 grid gap-0.5">
              <dt className={panelHeading}>Notes</dt>
              <dd className="min-w-0">
                <NotesEditor roomName={room.name} value={room.values.notes} onCommit={(notes) => onSave({ notes })} />
              </dd>
            </div>
          </dl>
        </section>

        <section aria-label={`In ${room.name}`} className="grid content-start gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h4 className="text-[13px] font-semibold">In This Room</h4>
            <span className="text-[12px] text-muted-foreground">{chosenLine(panel.chosen, panel.items)}</span>
          </div>
          {panel.products.length ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {panel.products.map((p) => (
                <li key={p.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-card p-1.5 ring-1 ring-foreground/[0.06]">
                  <span className="size-10 shrink-0 overflow-hidden rounded-md ring-1 ring-foreground/10">
                    {p.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element -- product pictures come from our own route or the supplier
                      <img src={p.thumb} alt="" loading="lazy" decoding="async" className={thumb} />
                    ) : (
                      <span className="flex size-full items-center justify-center bg-muted">
                        <Sofa aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.6} />
                      </span>
                    )}
                  </span>
                  <span className="grid min-w-0">
                    <span className="text-[12px] leading-snug font-medium break-words">{p.name}</span>
                    <span className="text-[12px] text-muted-foreground tabular-nums">{p.priceCents == null ? "Price on Application" : formatMoney(p.priceCents)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">Nothing chosen yet.</p>
          )}
          <Link href={links.selections} className={cn(quietAction, "-ml-2.5 justify-self-start")}>
            Open Selections
            <ArrowRight aria-hidden />
          </Link>
        </section>

        <section aria-label={`${room.name} pictures`} className="grid content-start gap-3">
          <h4 className="text-[13px] font-semibold">{pictures.list.length ? `Latest ${pictures.kind}` : "Pictures"}</h4>
          {pictures.list.length ? (
            <ul className="grid grid-cols-3 gap-2">
              {pictures.list.map((src) => (
                <li key={src} className="aspect-[4/3] overflow-hidden rounded-lg ring-1 ring-foreground/10">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private picture served by our own route */}
                  <img src={src} alt="" loading="lazy" decoding="async" className={thumb} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">No renders or inspiration for this room yet.</p>
          )}
          <span className="-ml-2.5 flex flex-wrap gap-1">
            <Link href={links.renders} className={quietAction}>
              Open Renders
              <ArrowRight aria-hidden />
            </Link>
            <Link href={links.inspiration} className={quietAction}>
              Open Inspiration
              <ArrowRight aria-hidden />
            </Link>
          </span>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-foreground/[0.08] pt-3">
        <Link href={links.room} className={smallPrimary}>
          Open Room Page
          <ArrowRight aria-hidden />
        </Link>
        <Link href={links.schemes} className={smallAction}>
          <Sparkles aria-hidden />
          Propose Schemes
        </Link>
        <Link href={links.products} className={smallAction}>
          <Search aria-hidden />
          Find Products
        </Link>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <button type="button" className={quietAction} onClick={onEditAll}>
          <PencilLine aria-hidden />
          Edit All Details
        </button>
        <button type="button" className={quietAction} onClick={onDuplicate}>
          <Copy aria-hidden />
          Duplicate
        </button>
        <button type="button" className={quietAction} disabled={index === 0} onClick={() => onMove("up")}>
          <ArrowUp aria-hidden />
          Move Up
        </button>
        <button type="button" className={quietAction} disabled={index === count - 1} onClick={() => onMove("down")}>
          <ArrowDown aria-hidden />
          Move Down
        </button>
        {asking ? (
          <span role="alert" className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted-foreground">Remove {room.name}?</span>
            <button type="button" className={dangerButton} onClick={onDelete}>
              Confirm Remove
            </button>
            <button type="button" autoFocus className={quietAction} onClick={() => setAsking(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className={cn(quietAction, "text-destructive hover:text-destructive [&_svg]:text-destructive")} onClick={() => setAsking(true)}>
            <Trash2 aria-hidden />
            Delete
          </button>
        )}
      </div>
    </div>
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

const checkbox = "size-4 cursor-pointer rounded accent-foreground";

export function RoomsManager({ projectId, rooms, plansHref, listingHref, initialOpen = null }: { projectId: string; rooms: RoomRow[]; plansHref: string; listingHref: string | null; initialOpen?: string | null }) {
  const router = useRouter();
  const [shown, change] = useOptimistic(rooms, applyChange);
  const [, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // A link such as Rooms?room=<id> (from a room card on the overview) opens that room's panel and scrolls to it.
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [seen, setSeen] = useState<string[]>(initialOpen ? [initialOpen] : []);
  useEffect(() => {
    if (initialOpen) document.getElementById(`room-${initialOpen}`)?.scrollIntoView({ block: "start" });
  }, [initialOpen]);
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
    setOpen(null);
    void run({ kind: "remove", ids: [room.id] }, () => deleteRoom(projectId, room.id), "The room could not be removed.").then((ok) => ok && toast.success("Room removed"));
  };
  /** Opens a room's panel, or closes it; one is open at a time. */
  const toggleOpen = (id: string) => {
    setOpen((now) => (now === id ? null : id));
    setSeen((now) => (now.includes(id) ? now : [...now, id]));
  };
  /** A click on a row opens its panel, unless it landed on something of its own: a value, a button, a link or a menu. */
  const clickRow = (target: EventTarget, room: RoomRow) => {
    if (!(target instanceof Element) || target.closest("button, a, input, select, textarea, label, [data-cell], [role='menu'], [role='menuitem'], [role='menuitemradio'], [role='alert']")) return;
    toggleOpen(room.id);
  };
  const toggle = (id: string, on: boolean) => setPicked((now) => (on ? [...now, id] : now.filter((p) => p !== id)));
  const toggleBulk = () => {
    setBulk(!bulk);
    setPicked([]);
  };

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
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className={smallPrimary} data-guide="rooms.add" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a Room
          </button>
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
        </div>
      </div>
    );
  }

  return (
    <div data-rooms-table>
      {/* The summary strip: the same figures as Selections and the dashboard on the left, Add a Room and More on the right. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 px-4 py-4 sm:px-6" data-guide="rooms.summary">
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <FigureRow label="Room figures" className="lg:grid-cols-4">
            <DashFigure label="Rooms" value={String(summary.rooms)} sub={summary.rooms === 1 ? "1 room in the project" : `${summary.rooms} rooms in the project`} subAtFoot />
            <DashFigure
              label="Sized"
              value={`${summary.sized} of ${summary.rooms}`}
              valueTone={summary.sized < summary.rooms ? "clay" : undefined}
              sub={summary.sized < summary.rooms ? `${summary.rooms - summary.sized} still to measure` : "Every room sized"}
              subTone={summary.sized < summary.rooms ? undefined : "sage"}
              subAtFoot
            />
            <DashFigure label="Total Budget" value={summary.budgetCents ? formatMoney(summary.budgetCents) : "None Set"} sub="Room budgets added up" subAtFoot />
            <DashFigure
              label="Selected So Far"
              value={formatMoney(summary.selectedCents)}
              detail={
                overallPercent != null ? (
                  <span aria-hidden className={track}>
                    <span className={cn("block h-full rounded-full", toneClasses[overallTone].bar)} style={{ width: `${Math.min(100, overallPercent)}%` }} />
                  </span>
                ) : null
              }
              sub={summary.over > 0 ? (summary.over === 1 ? "1 room over budget" : `${summary.over} rooms over budget`) : overallPercent != null ? `${overallPercent}% of the room budgets` : "No room budgets yet"}
              subTone={summary.over > 0 ? "clay" : undefined}
              subAtFoot
            />
          </FigureRow>
        </div>
        <div className="flex items-center gap-2">
          {!adding ? (
            <button type="button" className={smallPrimary} data-guide="rooms.add" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add a Room
            </button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger className={smallAction} data-guide="rooms.more">
              More
              <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-56">
              <DropdownMenuItem onClick={() => router.push(plansHref)}>
                <Ruler aria-hidden strokeWidth={1.8} />
                Fill Sizes From Floor Plan
              </DropdownMenuItem>
              {listingHref ? (
                <DropdownMenuItem onClick={() => router.push(listingHref)}>
                  <ImageDown aria-hidden strokeWidth={1.8} />
                  Import the Listing
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={toggleBulk}>
                <ListChecks aria-hidden strokeWidth={1.8} />
                {bulk ? "Finish Bulk Edit" : "Bulk Edit"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {adding ? (
        <div className="border-t border-border/70 px-4 py-4 sm:px-6">
          <RoomForm projectId={projectId} roomId={null} initial={empty} onDone={() => setAdding(false)} />
        </div>
      ) : null}

      {bulk && shown.length ? (
        <BulkBar
          count={pickedHere.length}
          onDone={toggleBulk}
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
          <div className={cn("hidden h-9 border-t border-border/70 px-4 text-[12px] font-medium text-muted-foreground sm:px-6", grid(bulk))}>
            {bulk ? <input type="checkbox" className={checkbox} aria-label="Choose every room" checked={allPicked} onChange={() => setPicked(allPicked ? [] : shown.map((r) => r.id))} /> : null}
            <span aria-hidden />
            {/* The room heading starts where the name does, past the 36px picture and its 12px gap. */}
            <span className="pl-12">Room</span>
            <span>Size</span>
            <span>Selected</span>
            <span className="text-right">Budget</span>
            <span>Progress</span>
          </div>
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {shown.map((room, i) => {
              const Icon = roomIcon(room.type, room.name);
              const isPicked = pickedHere.includes(room.id);
              const isOpen = open === room.id;
              const tick = (className: string) => <input type="checkbox" className={cn(checkbox, className)} aria-label={`Choose ${room.name}`} checked={isPicked} onChange={(e) => toggle(room.id, e.target.checked)} />;
              return (
                <li key={room.id} id={`room-${room.id}`} className={cn("scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1rem)] px-4 transition-colors hover:bg-foreground/[0.035] sm:px-6", isPicked && "bg-foreground/[0.04] hover:bg-foreground/[0.05]")}>
                  {editing === room.id ? (
                    <div className="py-4">
                      <RoomForm projectId={projectId} roomId={room.id} initial={room.values} onDone={() => setEditing(null)} />
                    </div>
                  ) : (
                    <>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-expanded={isOpen}
                        aria-controls={`room-panel-${room.id}`}
                        aria-label={`${room.name}. ${isOpen ? "Close" : "Open"} its details`}
                        onClick={(e) => clickRow(e.target, room)}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                            e.preventDefault();
                            toggleOpen(room.id);
                          }
                        }}
                        className={cn("-mx-4 grid cursor-pointer grid-cols-[20px_minmax(0,1fr)_auto] gap-x-3 gap-y-2 rounded-md px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none sm:-mx-6 sm:px-6 lg:min-h-16 lg:py-2", grid(bulk))}
                      >
                        {bulk ? tick("hidden lg:block") : null}
                        <ChevronRight aria-hidden className={cn("size-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", isOpen && "rotate-90 text-foreground")} strokeWidth={2} />

                        <div className="flex min-w-0 items-center gap-3">
                          {bulk ? tick("lg:hidden") : null}
                          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted ring-1 ring-foreground/10">
                            <Icon className="size-[18px] text-foreground/70" strokeWidth={1.6} />
                          </span>
                          <div className="grid min-w-0 justify-items-start">
                            <InlineText label="Room name" roomName={room.name} value={room.values.name} display={room.name} check={nameError} onCommit={(name) => save(room, { name })} buttonClassName="text-sm leading-6 font-medium" />
                            <TypeChip roomName={room.name} value={room.values.type} onCommit={(type) => save(room, { type })} />
                          </div>
                        </div>

                        <div className="col-start-2 min-w-0 lg:col-start-auto" data-guide={i === 0 ? "rooms.size" : undefined}>
                          <SizeCell room={room} onCommit={(values) => save(room, values)} />
                        </div>

                        <div className="col-start-2 min-w-0 lg:col-start-auto">
                          <SelectedCell selectedCents={room.selectedCents} budgetCents={room.budgetCents} />
                        </div>

                        <div className="col-start-3 row-start-1 min-w-0 self-center lg:col-start-auto lg:row-start-auto">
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
                            buttonClassName="text-sm font-medium tabular-nums"
                          />
                        </div>

                        <div className="col-start-2 min-w-0 lg:col-start-auto" data-guide={i === 0 ? "rooms.progress" : undefined}>
                          <ProgressMeter progress={room.progress} />
                        </div>
                      </div>
                      {/* The panel grows open and folds shut with its height; it is only built once it has been opened. */}
                      <div id={`room-panel-${room.id}`} className={cn("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} inert={!isOpen}>
                        <div className="min-h-0 overflow-hidden">
                          {seen.includes(room.id) ? (
                            <div className="pb-4">
                              <RoomDetails
                                room={room}
                                index={i}
                                count={shown.length}
                                onSave={(values) => save(room, values)}
                                onEditAll={() => setEditing(room.id)}
                                onDuplicate={() => duplicate(room)}
                                onMove={(direction) => move(room, direction)}
                                onDelete={() => remove(room)}
                              />
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </>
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
function BulkBar({ count, onApply, onDelete, onDone }: { count: number; onApply: (values: Partial<RoomInput>) => Promise<boolean>; onDelete: () => Promise<void>; onDone: () => void }) {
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
    <div className="grid gap-2 border-t border-border/70 bg-muted/40 px-4 py-3 sm:px-6" data-guide="rooms.bulk-bar">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-sm font-medium">{none ? "Tick the rooms to change" : count === 1 ? "1 room chosen" : `${count} rooms chosen`}</span>
        <select aria-label="Type for the chosen rooms" disabled={none} value={type ?? "__keep"} onChange={(e) => setType(e.target.value === "__keep" ? null : e.target.value)} className="h-8 rounded-md border border-input bg-card pl-2.5 text-[13px]">
          <option value="__keep">Set Type</option>
          {roomTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          <option value="">No Type</option>
        </select>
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
        <button type="button" className={cn(quietAction, "ml-auto")} onClick={onDone}>
          Done
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
