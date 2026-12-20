"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { listAddTargets, listProjectRooms, quickAddToRoom, undoQuickAdd } from "@/app/(app)/catalogue/search-actions";
import { genericFailure } from "@/components/form/field";
import { Sheet } from "@/components/finishes/sheet";
import { Button } from "@/components/ui/button";
import { addedMessage, defaultRoom, defaultSlot, NEW_ITEM, newItemName, orderSlots, type TargetRoom } from "@/lib/catalogue/add-target";
import { cn } from "@/lib/utils";
import { POA_LABEL } from "@/lib/pricing/poa";

/** The product being added. `variants` adds an Option choice when there is more than one. */
export type AddProduct = { id: string; name: string; productType: string | null; variants?: { id: string; name: string; retail: string }[] };

// The last project and room used, so the next add starts there. Kept on this device for whoever is signed in.
const LAST_KEY = "studioanju.add-to-room.last";
function readLast(): { projectId: string | null; roomId: string | null } {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? "{}") as { projectId?: unknown; roomId?: unknown };
    return { projectId: typeof raw.projectId === "string" ? raw.projectId : null, roomId: typeof raw.roomId === "string" ? raw.roomId : null };
  } catch {
    return { projectId: null, roomId: null };
  }
}
function writeLast(projectId: string, roomId: string) {
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify({ projectId, roomId }));
  } catch {
    // Private browsing can refuse storage. The picker still works, it just starts empty next time.
  }
}

/**
 * Shows the result of an add with Undo. Undo removes the item the add made, or the option it added to an item
 * that was already there.
 */
export function useAddedToast() {
  const router = useRouter();
  return (result: { roomName: string; slotId: string; createdSlot: boolean; optionId: string | null }, projectId: string, productName: string, quantity: number) => {
    const canUndo = result.createdSlot || Boolean(result.optionId);
    toast.success(addedMessage(result.roomName, productName, quantity), {
      action: canUndo
        ? {
            label: "Undo",
            onClick: async () => {
              const undone = await undoQuickAdd({ projectId, slotId: result.slotId, createdSlot: result.createdSlot, optionId: result.optionId }).catch(() => null);
              if (!undone?.ok) return void toast.error("That could not be undone. Change it on the Selections page.");
              toast.success("Undone");
              router.refresh();
            },
          }
        : { label: "Open Selections", onClick: () => router.push(`/projects/${projectId}/schedule`) },
    });
    router.refresh();
  };
}

const field = {
  card: "h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm pointer-coarse:h-11",
  compact: "h-9 w-full min-w-0 rounded-md border border-input bg-card px-2 text-[13px] pointer-coarse:h-10",
};

/**
 * Project, then Room, then Item and how many, then Add to the room. The last project and room are chosen to begin
 * with, and the room's items matching the product come first, then New Item named after the product's type.
 * `compact` fits it in a small popover over a catalogue card: projects and rooms on one line, the item, quantity
 * and Add on the next.
 */
export function AddToRoomPicker({ product, compact = false, onAdded, autoFocus = false }: { product: AddProduct; compact?: boolean; onAdded?: () => void; autoFocus?: boolean }) {
  const ids = { project: useId(), room: useId(), item: useId(), quantity: useId(), option: useId() };
  const showAdded = useAddedToast();
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(null);
  const [rooms, setRooms] = useState<TargetRoom[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [slotId, setSlotId] = useState(NEW_ITEM);
  const [quantity, setQuantity] = useState("1");
  const variants = product.variants ?? [];
  const [variantId, setVariantId] = useState(variants.find((v) => v.retail !== POA_LABEL)?.id ?? variants[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fresh = newItemName(product.productType, product.name);
  const css = compact ? field.compact : field.card;

  async function chooseProject(id: string, preferRoom: string | null = null) {
    setProjectId(id);
    setRooms(null);
    setRoomId("");
    setSlotId(NEW_ITEM);
    if (!id) return;
    const r = await listProjectRooms(id).catch(() => null);
    const list = r?.ok ? r.rooms : [];
    setRooms(list);
    const room = defaultRoom(list, preferRoom ?? readLast().roomId);
    setRoomId(room);
    setSlotId(defaultSlot(list.find((x) => x.id === room) ?? null, product.productType));
  }

  useEffect(() => {
    let live = true;
    listAddTargets()
      .then((r) => {
        if (!live) return;
        setProjects(r.projects);
        const last = readLast();
        if (last.projectId && r.projects.some((p) => p.id === last.projectId)) void chooseProject(last.projectId, last.roomId);
      })
      .catch(() => live && setProjects([]));
    return () => {
      live = false;
    };
    // Loads once: the product does not change while the picker is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const room = rooms?.find((r) => r.id === roomId) ?? null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const count = Number(quantity);
    if (!projectId) return setError("Choose a project");
    if (!room) return setError("Choose a room");
    if (!Number.isInteger(count) || count < 1 || count > 200) return setError("Enter a quantity from 1 to 200");
    setSaving(true);
    const result = await quickAddToRoom({ projectId, roomId: room.id, productId: product.id, variantId, slotId: slotId === NEW_ITEM ? "" : slotId, newItemName: slotId === NEW_ITEM ? fresh : "", quantity: count }).catch(() => null);
    setSaving(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError("formError" in result ? result.formError : (Object.values(result.fieldErrors).flat().filter(Boolean)[0] ?? genericFailure));
    writeLast(projectId, room.id);
    showAdded(result, projectId, product.name, count);
    // The new item now exists, so it is offered next time.
    if (result.createdSlot) {
      await chooseProject(projectId, room.id);
      setSlotId(result.slotId);
    }
    setQuantity("1");
    onAdded?.();
  }

  if (projects && projects.length === 0) {
    return (
      <p className="text-sm">
        There are no open projects yet.{" "}
        <Link href="/projects/new" className="underline underline-offset-4">
          Start a New Project
        </Link>
      </p>
    );
  }

  const label = compact ? "sr-only" : "text-[13px] font-medium";
  const projectSelect = (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={ids.project} className={label}>
        Project
      </label>
      <select id={ids.project} autoFocus={autoFocus} className={css} value={projectId} disabled={!projects} onChange={(e) => void chooseProject(e.target.value)}>
        <option value="">{projects ? (compact ? "Project" : "Choose a project") : "Loading"}</option>
        {projects?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
  const roomSelect = (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={ids.room} className={label}>
        Room
      </label>
      <select
        id={ids.room}
        className={css}
        value={roomId}
        disabled={!rooms?.length}
        onChange={(e) => {
          setRoomId(e.target.value);
          setSlotId(defaultSlot(rooms?.find((r) => r.id === e.target.value) ?? null, product.productType));
        }}
      >
        {!projectId ? <option value="">Room</option> : !rooms ? <option value="">Loading</option> : rooms.length === 0 ? <option value="">No rooms yet</option> : null}
        {rooms?.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </div>
  );
  const itemSelect = (
    <div className="grid min-w-0 flex-1 gap-1">
      <label htmlFor={ids.item} className={label}>
        Item
      </label>
      <select id={ids.item} className={css} value={slotId} disabled={!room} onChange={(e) => setSlotId(e.target.value)}>
        {orderSlots(room?.slots ?? [], product.productType).map(({ slot }) => (
          <option key={slot.id} value={slot.id}>
            {slot.name}
          </option>
        ))}
        <option value={NEW_ITEM}>New Item: {fresh}</option>
      </select>
    </div>
  );
  const quantityInput = (
    <div className={cn("grid gap-1", compact ? "w-14" : "w-20")}>
      <label htmlFor={ids.quantity} className={label}>
        {compact ? "Quantity" : "How Many"}
      </label>
      <input id={ids.quantity} type="number" inputMode="numeric" min={1} max={200} className={css} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
    </div>
  );
  const addLabel = saving ? "Adding" : `Add to ${room?.name ?? "Room"}`;

  return (
    <form onSubmit={submit} aria-label="Add to room" noValidate className={cn("grid", compact ? "gap-2" : "gap-3")}>
      {projectId && rooms && rooms.length === 0 ? <p className="text-[13px] text-muted-foreground">This project has no rooms yet. Add one on its Rooms page first.</p> : null}
      <div className="grid grid-cols-2 gap-2">
        {projectSelect}
        {roomSelect}
      </div>
      {compact ? (
        <div className="flex items-end gap-2">
          {itemSelect}
          {quantityInput}
          <Button type="submit" size="sm" disabled={saving || !room} className="h-9 shrink-0 pointer-coarse:h-10">
            {saving ? "Adding" : "Add"}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-end gap-2">
            {itemSelect}
            {quantityInput}
          </div>
          {variants.length > 1 ? (
            <div className="grid gap-1">
              <label htmlFor={ids.option} className={label}>
                Option
              </label>
              <select id={ids.option} className={css} value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}, {v.retail}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <Button type="submit" disabled={saving || !room} className="justify-self-start pointer-coarse:h-11">
            {addLabel}
          </Button>
        </>
      )}
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Add to Room on a product's page as a compact card. The page shows it where it can be seen without scrolling. */
export function AddToRoomCard({ product, className }: { product: AddProduct; className?: string }) {
  return (
    <section aria-label="Add to Room" data-guide="catalogue.product-add" className={cn("rise grid gap-3 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]", className)}>
      <div>
        <h2 className="text-xl leading-tight">Add to Room</h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">Shows on the room&apos;s Selections, ready to choose.</p>
      </div>
      <AddToRoomPicker product={product} />
    </section>
  );
}

/** On a phone: a bar fixed to the bottom of the screen with Add to Room, which opens the picker in a sheet. */
export function PhoneAddToRoomBar({ product }: { product: AddProduct }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        <Button type="button" className="h-11 w-full" onClick={() => setOpen(true)}>
          Add to Room
        </Button>
      </div>
      {/* Room under the fixed bar, so the end of the page can still be read. */}
      <div aria-hidden className="h-20 sm:hidden" />
      <Sheet open={open} onClose={() => setOpen(false)} eyebrow={product.name} title="Add to Room">
        {open ? <AddToRoomPicker product={product} onAdded={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}
