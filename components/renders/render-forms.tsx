"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { dangerOutline, dangerSolid, quietButton } from "@/components/ui/panel";
import { changeOneItem, deleteRender, makeNewVersion } from "@/app/(app)/projects/render-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const failure = "That did not work. Check your connection and try again.";
const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";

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
