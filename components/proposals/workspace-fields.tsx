"use client";

import { Plus, X, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { get, useFormContext, type FieldValues, type Path, type PathValue } from "react-hook-form";
import { cn } from "@/lib/utils";
import { formatAuPhone } from "@/lib/validation/common";

// Compact controls for the New Lead and Proposal workspace. Every field is the same: a label 6px above a 40px
// control, guidance as the placeholder, and a line for a message only when there is one, so fields in a row line
// up and rows sit an even 20px apart.

const control =
  "h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30";

function Frame({ id, label, required, error, children, className }: { id: string; label: string; required?: boolean; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 content-start gap-1.5", className)}>
      <label htmlFor={id} className="flex items-baseline gap-2 text-[13px] font-medium leading-none">
        {label}
        {required ? <span className="text-[12px] font-normal text-muted-foreground">Required</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium leading-4 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function useCompact<T extends FieldValues>(name: Path<T>) {
  const form = useFormContext<T>();
  const id = useId();
  const error = (get(form.formState.errors, name) as { message?: string } | undefined)?.message;
  return { form, id, error, aria: { id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined } };
}

type TextProps<T extends FieldValues> = { name: Path<T>; label: string; required?: boolean; className?: string; before?: string; phone?: boolean } & Omit<React.ComponentProps<"input">, "name" | "className">;

export function CompactText<T extends FieldValues>({ name, label, required, className, before, phone, ...props }: TextProps<T>) {
  const { form, error, aria } = useCompact<T>(name);
  const field = form.register(name);
  const input = (
    <input
      autoComplete="off"
      {...props}
      {...aria}
      className={cn(control, before && "pl-7")}
      {...field}
      onBlur={(e) => {
        if (phone) {
          const tidied = formatAuPhone(e.target.value);
          if (tidied !== e.target.value) form.setValue(name, tidied as PathValue<T, Path<T>>, { shouldDirty: true });
        }
        return field.onBlur(e);
      }}
    />
  );
  return (
    <Frame id={aria.id} label={label} required={required} error={error} className={className}>
      {before ? (
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
            {before}
          </span>
          {input}
        </div>
      ) : (
        input
      )}
    </Frame>
  );
}

export function CompactSelect<T extends FieldValues>({ name, label, options, className }: { name: Path<T>; label: string; options: readonly { value: string; label: string }[]; className?: string }) {
  const { form, error, aria } = useCompact<T>(name);
  return (
    <Frame id={aria.id} label={label} error={error} className={className}>
      <select {...aria} className={cn(control, "pr-9")} {...form.register(name)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

export function CompactArea<T extends FieldValues>({ name, label, className, ...props }: { name: Path<T>; label: string; className?: string } & Omit<React.ComponentProps<"textarea">, "name" | "className">) {
  const { form, error, aria } = useCompact<T>(name);
  return (
    <Frame id={aria.id} label={label} error={error} className={className}>
      <textarea {...props} {...aria} className={cn(control, "h-auto min-h-24 py-2 leading-relaxed")} {...form.register(name)} />
    </Frame>
  );
}

// A heading over a group of choices, the same size as a field label.
export function GroupLabel({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p id={id} className="text-[13px] font-medium leading-none">
        {children}
      </p>
      {aside ? <span className="text-[12px] text-muted-foreground">{aside}</span> : null}
    </div>
  );
}

// One choice from a short list, shown as joined segments. Choosing the chosen one again clears it.
export function Segmented({ label, options, value, onChange }: { label: string; options: { value: string; short: string; title?: string }[]; value: string | null; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <GroupLabel id={id}>{label}</GroupLabel>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-3 gap-px overflow-hidden rounded-md bg-border ring-1 ring-border sm:grid-cols-6">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              title={o.title}
              onClick={() => onChange(o.value)}
              className={cn("h-10 px-1.5 text-[13px] font-medium transition-colors", on ? "bg-foreground text-background" : "bg-card text-foreground/75 hover:bg-muted hover:text-foreground")}
            >
              {o.short}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Choices as tiles with an icon, all the same height in one row.
export function IconTiles({ label, options, value, onChange }: { label: string; options: { value: string; icon: LucideIcon }[]; value: string | null; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <GroupLabel id={id}>{label}</GroupLabel>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {options.map((o) => {
          const on = value === o.value;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-center text-[13px] font-medium leading-tight ring-1 ring-inset transition-colors",
                on ? "bg-sage/10 text-foreground ring-2 ring-sage" : "bg-card text-foreground/80 ring-foreground/12 hover:text-foreground hover:ring-foreground/30",
              )}
            >
              <Icon aria-hidden className={cn("size-5", on ? "text-sage" : "text-muted-foreground")} strokeWidth={1.7} />
              {o.value}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Rooms as on or off chips in a tidy grid, with any other room typed in and added as its own chip. The rooms are
// still kept as the same comma separated list.
export function RoomPicker({ rooms, common, iconFor, onToggle }: { rooms: string[]; common: readonly string[]; iconFor: (room: string) => LucideIcon; onToggle: (room: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const lower = new Set(rooms.map((r) => r.toLowerCase()));
  const custom = rooms.filter((r) => !common.some((c) => c.toLowerCase() === r.toLowerCase()));
  const add = () => {
    const room = draft.trim().replace(/\s+/g, " ").slice(0, 80);
    if (room && !lower.has(room.toLowerCase())) onToggle(room);
    setDraft("");
  };
  const chip = (room: string, on: boolean, removable?: boolean) => {
    const Icon = iconFor(room);
    return (
      <button
        key={room}
        type="button"
        aria-pressed={on}
        aria-label={removable ? `Remove ${room}` : room}
        onClick={() => onToggle(room)}
        className={cn(
          "flex h-10 min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-[13px] font-medium ring-1 ring-inset transition-colors",
          on ? "bg-sage/10 text-foreground ring-sage/60" : "bg-card text-foreground/75 ring-foreground/12 hover:text-foreground hover:ring-foreground/30",
        )}
      >
        <Icon aria-hidden className={cn("size-4 shrink-0", on ? "text-sage" : "text-muted-foreground")} strokeWidth={1.7} />
        <span className="truncate">{room}</span>
        {removable ? <X aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" /> : null}
      </button>
    );
  };
  return (
    <div role="group" aria-labelledby={id} className="grid gap-1.5">
      <GroupLabel id={id} aside={rooms.length ? `${rooms.length} chosen` : "Choose all that apply"}>
        Rooms
      </GroupLabel>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {common.map((r) => chip(r, lower.has(r.toLowerCase())))}
        {custom.map((r) => chip(r, true, true))}
      </div>
      <div className="flex gap-2">
        <input
          id={`${id}-add`}
          data-room-input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          maxLength={80}
          aria-label="Add a Room"
          placeholder="Add a room, such as Butler's Pantry"
          className={cn(control, "flex-1")}
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md bg-card px-3.5 text-sm font-medium ring-1 ring-inset ring-foreground/12 hover:ring-foreground/30 disabled:opacity-50"
        >
          <Plus aria-hidden className="size-4" />
          Add a Room
        </button>
      </div>
    </div>
  );
}

// A card grouping part of a step, with a small heading.
export function StepCard({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("grid gap-5 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07] sm:p-5", className)}>
      <h2 className="text-[1.1rem] leading-tight">{title}</h2>
      {children}
    </section>
  );
}
