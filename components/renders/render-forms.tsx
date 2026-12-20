"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { dangerOutline, dangerSolid, quietButton } from "@/components/ui/panel";
import { changeOneItem, createRender, deleteRender, makeNewVersion } from "@/app/(app)/projects/render-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { ImageCardActions, type ImageCardAction } from "@/components/ui/image-card-actions";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RoomJourneyStrip } from "@/components/projects/room-journey";
import type { RoomJourney } from "@/lib/projects/room-journey";
import { cn } from "@/lib/utils";

const failure = "That did not work. Check your connection and try again.";
const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";

export type RenderRoom = { id: string; name: string; selected: number; photos: { id: string; label: string }[]; journey?: RoomJourney | null };

// Refreshes the page every few seconds while a render is being made.
export function RenderWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

function NotesField({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error: string | null }) {
  return (
    <div className="grid gap-1">
      <div className="flex min-h-6 items-center gap-1.5">
        <Label htmlFor={id}>Notes for This Render</Label>
        <HelpTip tip="render.notes" />
      </div>
      <Textarea id={id} rows={2} maxLength={1000} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={`${id}-msg`} className="min-h-16 bg-card" />
      <div className="min-h-5">
        <p id={`${id}-msg`} role={error ? "alert" : undefined} className={error ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
          {error ?? "Optional. For example, evening light, or show the fireplace lit"}
        </p>
      </div>
    </div>
  );
}

export function NewRender({ projectId, rooms, defaultRoomId, defaultBase = "" }: { projectId: string; rooms: RenderRoom[]; defaultRoomId: string; defaultBase?: string }) {
  const router = useRouter();
  const roomField = useId();
  const baseField = useId();
  const notesField = useId();
  const [roomId, setRoomId] = useState(defaultRoomId);
  const [base, setBase] = useState(defaultBase);
  const [notes, setNotes] = useState("");
  const [roomError, setRoomError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const room = rooms.find((r) => r.id === roomId);
  const notesError = notes.length > 1000 ? "Keep the notes under 1,000 characters" : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!room) return setRoomError("Choose a room");
    if (notesError) return;
    setBusy(true);
    const result = await createRender(projectId, { roomId, notes, base: base.startsWith("site:") ? { kind: "site", photoId: base.slice(5) } : base ? { kind: "photo", itemId: base } : { kind: "none" } }).catch(() => null);
    setBusy(false);
    if (!result) return setFormError(failure);
    if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the fields above and try again.");
    toast.success("Render started");
    setNotes("");
    router.push(`/projects/${projectId}/renders/${result.renderId}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Make a render" className="grid max-w-3xl gap-2">
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        <div className="grid content-start gap-1">
          <div className="flex min-h-6 items-center">
            <Label htmlFor={roomField}>Room</Label>
          </div>
          <select
            id={roomField}
            value={roomId}
            aria-invalid={roomError ? true : undefined}
            className={cn(selectClass, "aria-invalid:border-destructive")}
            onChange={(e) => {
              setRoomId(e.target.value);
              setBase("");
              setRoomError(null);
            }}
          >
            <option value="" disabled>
              Choose a room
            </option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <div className="min-h-5">
            {roomError ? (
              <p role="alert" className="text-[13px] font-medium text-destructive">
                {roomError}
              </p>
            ) : room ? (
              room.selected === 0 ? null : <p className="text-[13px] text-muted-foreground">{room.selected === 1 ? "1 chosen product will be shown, and nothing else." : `${room.selected} chosen products will be shown, and nothing else.`}</p>
            ) : null}
          </div>
        </div>
        <div className="grid content-start gap-1">
          <div className="flex min-h-6 items-center gap-1.5">
            <Label htmlFor={baseField}>Start From</Label>
            <HelpTip tip="render.base" />
          </div>
          <select id={baseField} value={base} onChange={(e) => setBase(e.target.value)} className={selectClass}>
            <option value="">A Description Only</option>
            {(room?.photos ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="min-h-5">
            <p className="text-[13px] text-muted-foreground">To start from the floor plan, open its 3D view and choose Use This View for a Render.</p>
          </div>
        </div>
      </div>
      {room?.selected === 0 && room.journey ? (
        <div role="status" className="rounded-xl bg-muted/60 p-4 ring-1 ring-foreground/[0.06]">
          <p className="mb-3 text-[15px] font-medium">The {room.name} has no products chosen yet. A render shows the chosen products, so do these steps first.</p>
          <RoomJourneyStrip journey={room.journey} big showName={false} />
        </div>
      ) : null}
      <NotesField id={notesField} value={notes} onChange={setNotes} error={notesError} />
      <FormError message={formError} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || room?.selected === 0}>
          {busy ? "Starting" : "Make Render"}
        </Button>
        <p className="text-[13px] text-muted-foreground">{room?.selected === 0 ? "Choose products for this room first." : "Takes about a minute."}</p>
      </div>
    </form>
  );
}

export function NewVersion({ projectId, renderId }: { projectId: string; renderId: string }) {
  const router = useRouter();
  const notesField = useId();
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notesError = notes.length > 1000 ? "Keep the notes under 1,000 characters" : null;

  return (
    <form
      noValidate
      aria-label="Make another version"
      className="grid max-w-2xl gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (notesError) return;
        setFormError(null);
        setBusy(true);
        const result = await makeNewVersion(projectId, renderId, notes).catch(() => null);
        setBusy(false);
        if (!result) return setFormError(failure);
        if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the notes and try again.");
        toast.success("New version started");
        router.push(`/projects/${projectId}/renders/${result.renderId}`);
        router.refresh();
      }}
    >
      <NotesField id={notesField} value={notes} onChange={setNotes} error={notesError} />
      <FormError message={formError} />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Starting" : "Make Another Version"}
        </Button>
      </div>
    </form>
  );
}

/** The quick buttons over a render card: View, Delete and Download. A render that could not be made only offers Delete. */
export function RenderCardActions({ projectId, renderId, name, ready }: { projectId: string; renderId: string; name: string; ready: boolean }) {
  const router = useRouter();
  const src = `/api/renders/${renderId}/image`;
  const actions: ImageCardAction[] = [
    {
      kind: "delete",
      confirm: {
        message: "Delete this render? Other versions stay as they are. This cannot be undone.",
        onConfirm: async () => {
          const result = await deleteRender(projectId, renderId).catch(() => null);
          if (!result?.ok) return void toast.error("The render could not be deleted. Try again.");
          toast.success("Render deleted");
          router.refresh();
        },
      },
    },
  ];
  if (ready) actions.push({ kind: "view", image: { src, alt: name } }, { kind: "download", href: src, download: `${name.replace(/\W+/g, "-").replace(/^-|-$/g, "")}.png` });
  return <ImageCardActions context="render" name={name} actions={actions} />;
}

export function DeleteRender({ projectId, renderId }: { projectId: string; renderId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className={dangerOutline} onClick={() => setConfirming(true)}>
        <Trash2 aria-hidden className="size-4" strokeWidth={1.8} />
        Delete This Render
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-3 text-sm">
      <span className="w-full text-sm font-medium text-destructive">This cannot be undone.</span>
      <button
        type="button"
        className={dangerSolid}
        onClick={async () => {
          const result = await deleteRender(projectId, renderId).catch(() => null);
          if (!result?.ok) return void toast.error("The render could not be deleted. Try again.");
          toast.success("Render deleted");
          router.push(`/projects/${projectId}/renders`);
          router.refresh();
        }}
      >
        Confirm Delete
      </button>
      <button type="button" className={quietButton} onClick={() => setConfirming(false)}>
        Keep
      </button>
    </span>
  );
}

export function ChangeOneItem({ projectId, renderId, items }: { projectId: string; renderId: string; items: { slotId: string; label: string }[] }) {
  const router = useRouter();
  const itemField = useId();
  const notesField = useId();
  const [slotId, setSlotId] = useState("");
  const [notes, setNotes] = useState("");
  const [itemError, setItemError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notesError = notes.length > 1000 ? "Keep the notes under 1,000 characters" : null;

  return (
    <form
      noValidate
      aria-label="Change one item"
      className="grid max-w-2xl gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setFormError(null);
        if (!slotId) return setItemError("Choose the item to change");
        if (notesError) return;
        setBusy(true);
        const result = await changeOneItem(projectId, renderId, { slotId, notes }).catch(() => null);
        setBusy(false);
        if (!result) return setFormError(failure);
        if (!result.ok) return "fieldErrors" in result ? setItemError(result.fieldErrors.slotId?.[0] ?? "Check the fields and try again") : setFormError(result.formError);
        toast.success("Change started");
        router.push(`/projects/${projectId}/renders/${result.renderId}`);
        router.refresh();
      }}
    >
      <div className="grid gap-1">
        <div className="flex min-h-6 items-center gap-1.5">
          <Label htmlFor={itemField}>Item to Change</Label>
          <HelpTip tip="render.change" />
        </div>
        <select
          id={itemField}
          value={slotId}
          aria-invalid={itemError ? true : undefined}
          className={cn(selectClass, "max-w-md aria-invalid:border-destructive")}
          onChange={(e) => {
            setSlotId(e.target.value);
            setItemError(null);
          }}
        >
          <option value="" disabled>
            Choose an item
          </option>
          {items.map((i) => (
            <option key={i.slotId} value={i.slotId}>
              {i.label}
            </option>
          ))}
        </select>
        <div className="min-h-5">
          {itemError ? (
            <p role="alert" className="text-[13px] font-medium text-destructive">
              {itemError}
            </p>
          ) : (
            <p className="text-[13px] text-muted-foreground">It is changed to the product now selected for that item.</p>
          )}
        </div>
      </div>
      <NotesField id={notesField} value={notes} onChange={setNotes} error={notesError} />
      <FormError message={formError} />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Starting" : "Change This Item"}
        </Button>
      </div>
    </form>
  );
}
