"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { addToRoom, getQuickView, listAddTargets, listProjectRooms, type QuickView } from "@/app/(app)/catalogue/search-actions";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UseForPiece } from "@/components/schemes/scheme-forms";
import type { CatalogueCard, PieceTarget } from "./product-grid";

const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";
const NEW_ITEM = "__new__";

type Room = { id: string; name: string; slots: { id: string; name: string }[] };

/**
 * A slide-over from the right with a product's picture, details and prices, and Add to Room.
 * It is a native dialog, so focus stays inside while open and Escape closes it.
 */
export function QuickViewPanel({ card, canAddToRoom, forPiece = null, onClose }: { card: CatalogueCard | null; canAddToRoom: boolean; forPiece?: PieceTarget | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<{ id: string; product: QuickView | null; error: string | null } | null>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (card && !el.open) el.showModal();
    if (!card && el.open) el.close();
  }, [card]);

  // Open Product Page leaves this page in the background with the panel still open, and an open modal dialog
  // stops every press on the page that replaces it. So the dialog is closed whenever the panel goes away.
  useEffect(() => {
    const el = dialog.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  useEffect(() => {
    if (!card) return;
    let live = true;
    getQuickView(card.id)
      .then((r) => live && setView({ id: card.id, product: r.ok ? r.product : null, error: r.ok ? null : r.formError }))
      .catch(() => live && setView({ id: card.id, product: null, error: genericFailure }));
    return () => {
      live = false;
    };
  }, [card]);

  const current = view && card && view.id === card.id ? view : null;
  const product = current?.product ?? null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dimmed backdrop closes the panel.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-foreground/35 open:flex open:flex-col sm:rounded-l-2xl"
    >
      {card ? (
        <>
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4 sm:px-8">
            <div className="min-w-0">
              <p className="eyebrow">Quick View</p>
              <h2 id={titleId} className="mt-1 text-2xl leading-tight">
                {card.name}
              </h2>
              <p className="mt-1 truncate text-sm text-muted-foreground">{product?.detail ?? card.detail}</p>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:px-8">
            {card.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- supplier's own product image
              <img src={card.image} alt={card.name} referrerPolicy="no-referrer" className="aspect-square w-full rounded-2xl bg-white object-contain p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]" />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">No image</div>
            )}

            {current?.error ? (
              <p role="alert" className="mt-6 text-destructive">
                {current.error}
              </p>
            ) : !product ? (
              <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
                Loading details
              </p>
            ) : (
              <>
                {product.discontinued ? <p className="mt-6 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">The supplier has stopped listing this product.</p> : null}
                {product.look || product.description ? <p className="mt-6 leading-relaxed">{product.look ?? product.description}</p> : null}
                {product.facts.length ? (
                  <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    {product.facts.map((f) => (
                      <div key={f.label}>
                        <dt className="text-muted-foreground">{f.label}</dt>
                        <dd className="mt-0.5">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                <h3 className="mt-8 text-xl">Prices</h3>
                <ul className="mt-3 grid gap-3">
                  {product.variants.map((v) => (
                    <li key={v.id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06]">
                      <p className="font-medium">
                        {v.name}
                        {v.sku ? <span className="font-normal text-muted-foreground">, code {v.sku}</span> : null}
                        {v.available ? null : <span className="font-normal text-destructive">, out of stock</span>}
                      </p>
                      <dl className="mt-2 grid grid-cols-3 gap-3 text-sm">
                        <div>
                          <dt className="text-muted-foreground">Retail</dt>
                          <dd className="mt-0.5 font-heading text-xl leading-none">{v.retail}</dd>
                        </div>
                        {v.cost ? (
                          <div>
                            <dt className="text-muted-foreground">Costs You</dt>
                            <dd className="mt-0.5 font-heading text-xl leading-none">{v.cost}</dd>
                          </div>
                        ) : null}
                        {v.margin ? (
                          <div>
                            <dt className="text-muted-foreground">Margin</dt>
                            <dd className="mt-0.5 font-heading text-xl leading-none text-brand">{v.margin}</dd>
                          </div>
                        ) : null}
                      </dl>
                    </li>
                  ))}
                </ul>

                {forPiece && !product.discontinued ? <UseForPiece target={forPiece} variants={product.variants.map((v) => ({ id: v.id, name: v.name, available: v.available }))} /> : null}
                {canAddToRoom && !product.discontinued && !forPiece ? <AddToRoom product={product} /> : null}

                <Link href={`/catalogue/${product.id}`} className="mt-8 inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4">
                  Open Product Page
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </>
            )}
          </div>
        </>
      ) : null}
    </dialog>
  );
}

function AddToRoom({ product }: { product: QuickView }) {
  const router = useRouter();
  const ids = { project: useId(), room: useId(), item: useId(), name: useId(), option: useId() };
  const priced = product.variants.filter((v) => v.retail !== "No price yet");
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(null);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [slotId, setSlotId] = useState(NEW_ITEM);
  const [name, setName] = useState("");
  const [variantId, setVariantId] = useState((priced[0] ?? product.variants[0])?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    listAddTargets()
      .then((r) => live && setProjects(r.projects))
      .catch(() => live && setProjects([]));
    return () => {
      live = false;
    };
  }, []);

  async function chooseProject(id: string) {
    setProjectId(id);
    setRoomId("");
    setSlotId(NEW_ITEM);
    setRooms(null);
    if (!id) return;
    const r = await listProjectRooms(id).catch(() => null);
    setRooms(r?.ok ? r.rooms : []);
    if (r?.ok && r.rooms.length === 1) setRoomId(r.rooms[0].id);
  }

  const room = rooms?.find((r) => r.id === roomId) ?? null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!projectId) return setError("Choose a project");
    if (!roomId) return setError("Choose a room");
    if (slotId === NEW_ITEM && name.trim().length < 2) return setError("Enter what is needed, like Armchair");
    setSaving(true);
    const result = await addToRoom({ projectId, roomId, variantId, slotId: slotId === NEW_ITEM ? "" : slotId, newItemName: slotId === NEW_ITEM ? name : "" }).catch(() => null);
    setSaving(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError("formError" in result ? result.formError : (Object.values(result.fieldErrors).flat().filter(Boolean)[0] ?? genericFailure));
    const itemName = slotId === NEW_ITEM ? name.trim() : (room?.slots.find((s) => s.id === slotId)?.name ?? "the item");
    toast.success(`Added to ${itemName} in ${room?.name ?? "the room"}`, { action: { label: "Open Selections", onClick: () => router.push(`/projects/${projectId}/schedule`) } });
    // Ready for another: the new item now exists, so it is offered in the list.
    if (slotId === NEW_ITEM) await chooseProject(projectId).then(() => setRoomId(roomId));
    setName("");
  }

  return (
    <form onSubmit={submit} aria-label="Add to room" noValidate className="mt-8 grid gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08]">
      <div>
        <h3 className="text-xl">Add to Room</h3>
        <p className="mt-1 text-sm text-muted-foreground">Adds this product as an option for an item in a room. It shows on the Selections page, ready to choose.</p>
      </div>
      {projects && projects.length === 0 ? (
        <p className="text-sm">
          There are no open projects yet.{" "}
          <Link href="/projects/new" className="underline underline-offset-4">
            Start a New Project
          </Link>
        </p>
      ) : (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={ids.project} className="text-sm font-medium">
              Project
            </label>
            <select id={ids.project} className={selectClass} value={projectId} disabled={!projects} onChange={(e) => void chooseProject(e.target.value)}>
              <option value="">{projects ? "Choose a project" : "Loading projects"}</option>
              {projects?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {projectId && rooms && rooms.length === 0 ? <p className="text-sm text-muted-foreground">This project has no rooms yet. Add a room on the project&apos;s Rooms tab first.</p> : null}
          {rooms?.length ? (
            <div className="grid gap-1.5">
              <label htmlFor={ids.room} className="text-sm font-medium">
                Room
              </label>
              <select
                id={ids.room}
                className={selectClass}
                value={roomId}
                onChange={(e) => {
                  setRoomId(e.target.value);
                  setSlotId(NEW_ITEM);
                }}
              >
                <option value="">Choose a room</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {room ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <label htmlFor={ids.item} className="text-sm font-medium">
                  Item
                </label>
                <select id={ids.item} className={selectClass} value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                  {room.slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  <option value={NEW_ITEM}>New Item</option>
                </select>
              </div>
              {slotId === NEW_ITEM ? (
                <div className="grid gap-1.5">
                  <label htmlFor={ids.name} className="text-sm font-medium">
                    New Item Name
                  </label>
                  <Input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="For example, Armchair" autoComplete="off" />
                </div>
              ) : null}
            </div>
          ) : null}
          {product.variants.length > 1 ? (
            <div className="grid gap-1.5">
              <label htmlFor={ids.option} className="text-sm font-medium">
                Option
              </label>
              <select id={ids.option} className={selectClass} value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}, {v.retail}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={saving || !projects} className="justify-self-start pointer-coarse:h-11">
            {saving ? "Adding" : "Add to Room"}
          </Button>
        </>
      )}
    </form>
  );
}
