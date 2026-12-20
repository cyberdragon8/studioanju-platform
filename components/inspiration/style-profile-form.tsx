"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, GripVertical, Minus, Pencil, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type DragEvent, type KeyboardEvent } from "react";
import { useForm, useWatch, type FieldError } from "react-hook-form";
import { toast } from "sonner";
import { draftProfile, saveProfile } from "@/app/(app)/projects/inspiration-actions";
import { applyServerErrors, FormError, genericFailure } from "@/components/form/field";
import { FormPage } from "@/components/form/form-page";
import { PaletteStrip } from "@/components/inspiration/palette-strip";
import { Button } from "@/components/ui/button";
import { profileSchema, profileToForm, type ProfileInput } from "@/lib/validation/inspiration";
import { cn } from "@/lib/utils";

// The style profile for a project or one room, as a mood card: the palette as a strip of colour, the direction as
// prose, and keywords, materials and things to avoid as chips. The stored format is unchanged: lists are kept as
// one item per line and the palette as "#hex Name" lines, so the form, its checks and the save action stay the same.

type Swatch = { hex: string; name: string };

const toLines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const fromLines = (items: string[]) => items.join("\n");
const toSwatches = (value: string): Swatch[] => toLines(value).map((l) => ({ hex: l.slice(0, 7).toLowerCase(), name: l.slice(7).trim() }));
const fromSwatches = (list: Swatch[]) => fromLines(list.map((s) => `${s.hex} ${s.name}`.trim()));
const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

/** Moves one item of a list to another place, for drag to reorder. */
function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The headline and the rest of the direction: the first sentence leads. */
function splitDirection(text: string) {
  const trimmed = text.trim();
  const end = trimmed.search(/[.!?](\s|$)/);
  if (end < 0) return { lead: trimmed, rest: "" };
  return { lead: trimmed.slice(0, end + 1), rest: trimmed.slice(end + 1).trim() };
}

function FieldProblem({ error }: { error?: FieldError }) {
  return error?.message ? (
    <p role="alert" className="mt-1.5 text-[13px] font-medium text-destructive">
      {error.message}
    </p>
  ) : null;
}

const cardClass = "rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]";
const cardTitle = "mb-2.5 text-[13px] font-semibold text-foreground";

/** A list of short words as chips: type and press Enter to add, x to remove, drag to reorder. */
function ChipList({ label, value, onChange, avoid, max, placeholder }: { label: string; value: string; onChange: (next: string) => void; avoid?: boolean; max: number; placeholder: string }) {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState<number | null>(null);
  const items = toLines(value);
  const full = items.length >= max;

  const add = () => {
    const word = draft.trim().slice(0, 80);
    if (!word || full) return;
    if (!items.some((i) => i.toLowerCase() === word.toLowerCase())) onChange(fromLines([...items, word]));
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && items.length) onChange(fromLines(items.slice(0, -1)));
  };
  const drop = (e: DragEvent, to: number) => {
    e.preventDefault();
    if (dragging != null && dragging !== to) onChange(fromLines(move(items, dragging, to)));
    setDragging(null);
  };

  return (
    <div>
      <ul aria-label={label} className="flex flex-wrap gap-1.5">
        {items.map((item, i) => (
          <li
            key={item}
            draggable
            onDragStart={() => setDragging(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, i)}
            onDragEnd={() => setDragging(null)}
            className={cn(
              "group inline-flex h-8 cursor-grab items-center gap-1 rounded-md bg-card pl-2 pr-1 text-[13px] ring-1 ring-inset ring-foreground/12 active:cursor-grabbing",
              avoid && "text-brand",
              dragging === i && "opacity-50",
            )}
          >
            {avoid ? <Minus aria-hidden className="size-3.5 shrink-0" strokeWidth={2} /> : null}
            <span className="max-w-56 truncate">{item}</span>
            <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(fromLines(items.filter((_, n) => n !== i)))} className="ml-0.5 flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-8">
              <X aria-hidden className="size-3.5" strokeWidth={2} />
            </button>
          </li>
        ))}
      </ul>
      <div className={cn("flex items-center gap-1.5", items.length > 0 && "mt-2")}>
        <label htmlFor={inputId} className="sr-only">
          Add to {label}
        </label>
        <input
          id={inputId}
          value={draft}
          disabled={full}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={add}
          placeholder={full ? `${max} is the most` : placeholder}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm placeholder:text-muted-foreground/80 disabled:opacity-60 pointer-coarse:h-11"
        />
      </div>
    </div>
  );
}

/** One colour being changed: a colour picker, its hex code and its name. */
function SwatchEditor({ swatch, onSave, onRemove, onClose }: { swatch: Swatch; onSave: (s: Swatch) => void; onRemove: () => void; onClose: () => void }) {
  const id = useId();
  const [hex, setHex] = useState(swatch.hex);
  const [name, setName] = useState(swatch.name);
  const valid = isHex(hex);
  const save = () => {
    if (!valid) return;
    onSave({ hex: hex.toLowerCase(), name: name.trim().slice(0, 40) });
  };
  return (
    <div role="group" aria-label="Change colour" className="grid gap-2.5 rounded-lg bg-card p-3 shadow-lg ring-1 ring-foreground/12" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="flex items-center gap-2.5">
        <input type="color" aria-label="Pick a Colour" value={valid ? hex : "#000000"} onChange={(e) => setHex(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1" />
        <div className="grid min-w-0 flex-1 gap-1">
          <label htmlFor={`${id}-hex`} className="text-[12px] font-medium text-muted-foreground">
            Hex Code
          </label>
          <input id={`${id}-hex`} value={hex} maxLength={7} spellCheck={false} onChange={(e) => setHex(e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`)} aria-invalid={valid ? undefined : true} className="h-9 rounded-md border border-input bg-background px-2.5 text-sm aria-invalid:border-destructive" />
        </div>
      </div>
      {!valid ? (
        <p role="alert" className="text-[12.5px] font-medium text-destructive">
          Enter a hex code like #e8dfd0
        </p>
      ) : null}
      <div className="grid gap-1">
        <label htmlFor={`${id}-name`} className="text-[12px] font-medium text-muted-foreground">
          Colour Name
        </label>
        <input
          id={`${id}-name`}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            save();
          }}
          placeholder="Like Warm Sand"
          className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={save} disabled={!valid}>
          Done
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
          Remove Colour
        </Button>
      </div>
    </div>
  );
}

/** The palette as colour tiles: click one to change it, drag to reorder, and Add Colour for a new one. */
function PaletteEditor({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const swatches = toSwatches(value);
  const [open, setOpen] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const full = swatches.length >= 8;
  const set = (list: Swatch[]) => onChange(fromSwatches(list));

  return (
    <div className="grid gap-2.5">
      <ul aria-label="Colours" className="grid grid-cols-4 gap-2">
        {swatches.map((s, i) => (
          <li
            key={`${s.hex}-${i}`}
            draggable
            onDragStart={() => setDragging(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging != null && dragging !== i) set(move(swatches, dragging, i));
              setDragging(null);
            }}
            onDragEnd={() => setDragging(null)}
            className={cn(dragging === i && "opacity-50")}
          >
            <button type="button" aria-label={`Change ${s.name || s.hex}`} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="group block w-full cursor-pointer text-left">
              <span aria-hidden className={cn("block h-12 rounded-md ring-1 ring-inset ring-foreground/15 transition-shadow group-hover:shadow-[var(--shadow-soft)]", open === i && "ring-2 ring-foreground")} style={{ backgroundColor: isHex(s.hex) ? s.hex : undefined }} />
              <span className="mt-1 block truncate text-[12px] font-medium">{s.name || "Unnamed"}</span>
              <span className="block text-[11px] text-muted-foreground">{s.hex}</span>
            </button>
          </li>
        ))}
        {!full ? (
          <li>
            <button
              type="button"
              onClick={() => {
                set([...swatches, { hex: "#d9d2c5", name: "" }]);
                setOpen(swatches.length);
              }}
              className="flex h-12 w-full cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-foreground/25 text-[12px] font-medium text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
            >
              <Plus aria-hidden className="size-4" strokeWidth={1.8} />
              Add Colour
            </button>
          </li>
        ) : null}
      </ul>
      {open != null && swatches[open] ? (
        <SwatchEditor
          key={open}
          swatch={swatches[open]}
          onClose={() => setOpen(null)}
          onSave={(s) => {
            set(swatches.map((x, n) => (n === open ? s : x)));
            setOpen(null);
          }}
          onRemove={() => {
            set(swatches.filter((_, n) => n !== open));
            setOpen(null);
          }}
        />
      ) : null}
    </div>
  );
}

export function StyleProfileForm({
  projectId,
  roomId,
  initial,
  hasSaved,
  scopeName,
  lastSaved,
  sources = [],
}: {
  projectId: string;
  roomId: string;
  initial: ProfileInput;
  hasSaved: boolean;
  /** "Whole Project" or a room's name. */
  scopeName: string;
  lastSaved?: string | null;
  /** Inspiration pictures the profile is drawn from, shown small beside the palette. */
  sources?: { id: string; alt: string }[];
}) {
  const router = useRouter();
  const directionId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [editingDirection, setEditingDirection] = useState(!initial.summary);
  const [undo, setUndo] = useState<ProfileInput | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const form = useForm<ProfileInput>({ resolver: zodResolver(profileSchema), mode: "onTouched", defaultValues: initial });
  const { isSubmitting, isDirty, errors } = form.formState;
  const values = { ...initial, ...useWatch({ control: form.control }) } as ProfileInput;
  const palette = toSwatches(values.palette).filter((s) => isHex(s.hex));
  const direction = splitDirection(values.summary);

  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [justSaved]);

  const set = (key: keyof ProfileInput, value: string) => form.setValue(key, value, { shouldDirty: true, shouldValidate: true });

  async function draft() {
    setFormError(null);
    setNotice(null);
    setDrafting(true);
    const before = form.getValues();
    const result = await draftProfile(projectId, roomId).catch(() => null);
    setDrafting(false);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return setFormError(result.formError);
    const next = profileToForm(result.content);
    for (const key of Object.keys(next) as (keyof ProfileInput)[]) set(key, next[key]);
    setUndo(before);
    setEditingDirection(false);
    setNotice(`Drafted from the brief and ${result.imagesUsed === 1 ? "1 image" : `${result.imagesUsed} images`}. Check it, change anything you like, then save.`);
  }

  const undoDraft = () => {
    if (!undo) return;
    for (const key of Object.keys(undo) as (keyof ProfileInput)[]) set(key, undo[key]);
    setUndo(null);
    setEditingDirection(!undo.summary);
    setNotice("The draft was undone.");
  };

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const result = await saveProfile(projectId, roomId, v);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<ProfileInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      form.reset(v);
      setNotice(null);
      setUndo(null);
      setJustSaved(true);
      setEditingDirection(false);
      toast.success("Style profile saved");
      router.refresh();
    } catch {
      setFormError(genericFailure);
    }
  });

  return (
    <FormPage form={form} onSubmit={onSubmit} label="Style profile" embedded bodyClassName="grid gap-4">
      {/* The mood header: the palette as a strip, the pictures it came from, and the redraft action. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <p className="eyebrow mb-1.5">Style Profile</p>
          <h2 className="text-[1.35rem] leading-tight">{scopeName}</h2>
          {palette.length ? (
            <PaletteStrip palette={palette} className="mt-3" />
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No colours yet. Draft from the inspiration, or add colours below.</p>
          )}
        </div>
        <div className="grid gap-2 lg:justify-items-end">
          {sources.length ? (
            <ul aria-label="Drawn from these pictures" className="flex gap-1.5">
              {sources.slice(0, 5).map((s) => (
                <li key={s.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                  <img src={`/api/inspiration/${s.id}/image`} alt={s.alt} loading="lazy" className="size-12 rounded-md bg-muted object-cover ring-1 ring-foreground/10" />
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={draft} disabled={drafting || isSubmitting}>
              <Sparkles aria-hidden className="size-4" strokeWidth={1.7} />
              {drafting ? "Drafting" : hasSaved ? "Redraft From Inspiration" : "Draft From Inspiration"}
            </Button>
            {undo ? (
              <Button type="button" variant="ghost" onClick={undoDraft}>
                <RotateCcw aria-hidden className="size-4" strokeWidth={1.7} />
                Undo Draft
              </Button>
            ) : null}
          </div>
          <p className="text-[12.5px] text-muted-foreground">{drafting ? "This can take up to a minute." : hasSaved ? "Replaces what is below. You can undo it." : "Uses the brief and the pictures."}</p>
          {lastSaved ? <p className="text-[12.5px] text-muted-foreground">Last saved {lastSaved}</p> : null}
        </div>
      </div>

      {notice ? (
        <p role="status" className="rounded-lg bg-brand/10 px-4 py-2.5 text-sm leading-relaxed">
          {notice}
        </p>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <section aria-label="Design direction" className={cardClass}>
            <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
              <label htmlFor={editingDirection ? directionId : undefined} className={cn(cardTitle, "mb-0")}>
                Design Direction
              </label>
              {!editingDirection ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditingDirection(true)}>
                  <Pencil aria-hidden className="size-3.5" strokeWidth={1.8} />
                  Edit Direction
                </Button>
              ) : values.summary.trim().length >= 20 ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditingDirection(false)}>
                  <Check aria-hidden className="size-3.5" strokeWidth={2} />
                  Done
                </Button>
              ) : null}
            </div>
            {editingDirection ? (
              <textarea
                id={directionId}
                {...form.register("summary")}
                rows={4}
                maxLength={2000}
                aria-invalid={errors.summary ? true : undefined}
                placeholder="The look in a few sentences. The first sentence is the headline."
                className="block min-h-28 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-[15px] leading-relaxed [field-sizing:content] aria-invalid:border-destructive"
              />
            ) : (
              <div className="max-w-prose">
                <p className="font-heading text-[1.2rem] leading-snug">{direction.lead}</p>
                {direction.rest ? <p className="mt-1.5 text-[15px] leading-relaxed text-foreground/85">{direction.rest}</p> : null}
              </div>
            )}
            <FieldProblem error={errors.summary} />
          </section>
          <section aria-label="Style keywords" className={cardClass}>
            <p className={cardTitle}>Style Keywords</p>
            <ChipList label="Style Keywords" value={values.keywords} onChange={(v) => set("keywords", v)} max={10} placeholder="Type a word, then press Enter" />
            <FieldProblem error={errors.keywords} />
          </section>
        </div>
        <div className="grid gap-4">
          <section aria-label="Colour palette" className={cardClass}>
            <p className={cardTitle}>Colour Palette</p>
            <PaletteEditor value={values.palette} onChange={(v) => set("palette", v)} />
            <FieldProblem error={errors.palette} />
          </section>
          <section aria-label="Materials and finishes" className={cardClass}>
            <p className={cardTitle}>Materials and Finishes</p>
            <ChipList label="Materials and Finishes" value={values.materials} onChange={(v) => set("materials", v)} max={14} placeholder="Like oak, linen or brass" />
            <FieldProblem error={errors.materials} />
          </section>
          <section aria-label="Things to avoid" className={cardClass}>
            <p className={cardTitle}>Things to Avoid</p>
            <ChipList label="Things to Avoid" value={values.avoid} onChange={(v) => set("avoid", v)} max={10} placeholder="Like high gloss or chrome" avoid />
            <FieldProblem error={errors.avoid} />
          </section>
        </div>
      </div>

      <FormError message={formError} />
      {/* The save bar stays in view while there are unsaved changes. */}
      <div className={cn("flex flex-wrap items-center gap-3", isDirty && "sticky bottom-3 z-10 -mx-2 rounded-xl bg-card/95 px-3 py-2.5 shadow-[var(--shadow-lift)] ring-1 ring-foreground/10 backdrop-blur")}>
        <Button type="submit" variant={isDirty ? "default" : "outline"} disabled={isSubmitting || !isDirty} className="disabled:opacity-60">
          {isSubmitting ? "Saving" : "Save Style Profile"}
        </Button>
        <span role="status" className="text-[13px]">
          {justSaved && !isDirty ? (
            <span className="inline-flex items-center gap-1 font-medium">
              <Check aria-hidden className="size-4" strokeWidth={2.4} />
              Saved
            </span>
          ) : isDirty ? (
            <span className="text-muted-foreground">You have unsaved changes.</span>
          ) : (
            <span className="text-muted-foreground">No changes</span>
          )}
        </span>
        <span className="ml-auto hidden items-center gap-1 text-[12px] text-muted-foreground sm:inline-flex">
          <GripVertical aria-hidden className="size-3.5" strokeWidth={1.7} />
          Drag chips and colours to reorder
        </span>
      </div>
    </FormPage>
  );
}
