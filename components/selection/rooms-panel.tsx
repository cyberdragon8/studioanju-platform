"use client";

import { useState } from "react";
import { saveRoomQuantities } from "@/app/(app)/projects/[projectId]/schedule/actions";
import { FormError } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/pricing/money";
import { fromRoomQuantities, quantityInRoom } from "@/lib/selection/locations";
import { chosenOption, type ItemView } from "@/lib/selection/view-model";
import { useSchedule } from "./schedule-context";

/**
 * How many of one item are in each room, all in one place. The total is what is ordered and invoiced, and each room's
 * budget is charged only for what is in it.
 */
export function RoomsPanel({ item }: { item: ItemView }) {
  const { projectId, view, change } = useSchedule();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(view.rooms.map((r) => [r.id, String(quantityInRoom(r.id, item.roomId, item.quantity, item.placements))])));
  const [error, setError] = useState<string | null>(null);
  const each = chosenOption(item)?.sellCents ?? null;

  const read = () => {
    const entries: { roomId: string; quantity: number }[] = [];
    for (const room of view.rooms) {
      const text = (draft[room.id] ?? "").trim();
      if (text === "") continue;
      if (!/^\d{1,3}$/.test(text)) return { ok: false as const, error: `Enter a whole number for ${room.name}` };
      entries.push({ roomId: room.id, quantity: Number(text) });
    }
    if (!entries.some((e) => e.roomId === item.roomId)) entries.push({ roomId: item.roomId, quantity: 0 });
    const result = fromRoomQuantities(item.roomId, entries);
    return result.ok ? { ...result, entries } : result;
  };
  const current = read();
  const total = current.ok ? current.total : null;

  const save = () => {
    const result = read();
    if (!result.ok) return setError(result.error);
    setError(null);
    change({ kind: "quantity", itemId: item.id, quantity: result.total, placements: result.placements }, () => saveRoomQuantities(projectId, item.id, result.entries), "Quantities saved");
  };

  return (
    <form
      aria-label="Quantities by room"
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">Enter how many are in each room. The total is ordered and invoiced once, and each room&apos;s budget counts only what is in that room.</p>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.06]">
        {view.rooms.map((room) => {
          const text = draft[room.id] ?? "";
          const n = /^\d{1,3}$/.test(text.trim()) ? Number(text) : 0;
          const id = `qty-${item.id}-${room.id}`;
          return (
            <li key={room.id} className="flex items-center justify-between gap-4 px-4 py-2">
              <label htmlFor={id} className="min-w-0 text-sm">
                <span className="font-medium">{room.name}</span>
                {room.id === item.roomId ? <span className="text-muted-foreground">, where the item belongs</span> : null}
              </label>
              <span className="flex items-center gap-3">
                {each != null && n > 0 ? <span className="text-[13px] text-muted-foreground">{formatMoney(each * n)}</span> : null}
                <input
                  id={id}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={3}
                  value={text}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setDraft((d) => ({ ...d, [room.id]: e.target.value }))}
                  className="h-9 w-14 rounded-md border border-input bg-background text-center text-sm outline-none focus:border-ring focus:ring-3 focus:ring-ring/40 pointer-coarse:h-11"
                />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">Total Across All Rooms</span>
        <span>
          <span className="font-heading text-xl">{total ?? "?"}</span>
          {each != null && total != null ? <span className="ml-2 text-muted-foreground">{formatMoney(each * total)}</span> : null}
        </span>
      </p>
      <FormError message={error ?? (current.ok ? null : current.error)} />
      <div>
        <Button type="submit" disabled={!current.ok}>
          Save Quantities
        </Button>
      </div>
    </form>
  );
}
