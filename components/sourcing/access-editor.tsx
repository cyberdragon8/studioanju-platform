"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { addAccessPhoto, deleteAccessPoint, removeAccessPhoto, saveAccessPoint } from "@/app/(app)/projects/fit-actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import { accessKindLabels, accessKinds } from "@/lib/sourcing/fit";
import { accessFields, accessPointSchema, emptyAccessPoint, MAX_ACCESS_PHOTOS, type AccessPointInput } from "@/lib/validation/sourcing";

export type AccessPointView = {
  id: string;
  kind: AccessPointInput["kind"];
  label: string;
  roomId: string | null;
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  diagonalMm: number | null;
  turnMm: number | null;
  notes: string | null;
  /** A short key per photo, so a photo's address changes when the photos do. */
  photos: string[];
  fromVisit: boolean;
};

const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11";
const mm = (n: number) => `${n.toLocaleString("en-AU")} mm`;
const kindOptions = accessKinds.map((value) => ({ value, label: accessKindLabels[value] }));

/** The sizes of an opening in plain words, such as "820 mm wide, 2,040 mm high". */
export function accessSizeText(p: Pick<AccessPointView, "kind" | "widthMm" | "heightMm" | "depthMm" | "diagonalMm" | "turnMm">) {
  return [
    p.widthMm ? `${mm(p.widthMm)} wide` : null,
    p.heightMm ? `${mm(p.heightMm)} ${p.kind === "hallway" || p.kind === "stair" ? "headroom" : "high"}` : null,
    p.depthMm ? `${mm(p.depthMm)} deep` : null,
    p.diagonalMm ? `${mm(p.diagonalMm)} diagonal` : null,
    p.turnMm ? `${mm(p.turnMm)} landing at the turn` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

const toInput = (p: AccessPointView): AccessPointInput => ({
  kind: p.kind,
  label: p.label,
  roomId: p.roomId ?? "",
  widthMm: p.widthMm?.toString() ?? "",
  heightMm: p.heightMm?.toString() ?? "",
  depthMm: p.depthMm?.toString() ?? "",
  diagonalMm: p.diagonalMm?.toString() ?? "",
  turnMm: p.turnMm?.toString() ?? "",
  notes: p.notes ?? "",
});

function AccessForm({ projectId, visitId, rooms, point, onDone }: { projectId: string; visitId?: string | null; rooms: { id: string; name: string }[]; point: AccessPointView | null; onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<AccessPointInput>({ resolver: zodResolver(accessPointSchema), mode: "onTouched", defaultValues: point ? toInput(point) : emptyAccessPoint });
  const kind = useWatch({ control: form.control, name: "kind" });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveAccessPoint(projectId, point?.id ?? null, values, visitId).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<AccessPointInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success(point ? "Access size saved" : "Access size added");
    router.refresh();
    onDone();
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label={point ? "Edit access size" : "Add access size"} className="@container grid max-w-3xl gap-2 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
        <div className="grid gap-x-5 gap-y-3 @lg:grid-cols-3">
          <SelectField<AccessPointInput> name="kind" label="Kind of Opening" placeholder="Choose a kind" options={kindOptions} />
          <TextField<AccessPointInput> name="label" label="Name" maxLength={60} placeholder="For example, Front Door" autoComplete="off" />
          <SelectField<AccessPointInput> name="roomId" label="Where It Is" placeholder="Way In to the Home" allowEmpty options={rooms.map((r) => ({ value: r.id, label: r.name }))} hint="Leave as the way in for the front door, halls, stairs and lifts" />
        </div>
        <div className="grid gap-x-5 gap-y-3 @sm:grid-cols-2 @2xl:grid-cols-4">
          {accessFields[kind].map((f) => (
            <TextField<AccessPointInput> key={f.name} name={f.name} label={f.label} hint={f.hint} inputMode="numeric" maxLength={5} autoComplete="off" />
          ))}
        </div>
        <TextAreaField<AccessPointInput> name="notes" label="Notes" rows={2} maxLength={500} placeholder="For example, door can come off its hinges" />
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={form.formState.isSubmitting} className="pointer-coarse:h-11">
            {form.formState.isSubmitting ? "Saving" : point ? "Save Access Size" : "Add Access Size"}
          </Button>
          <button type="button" className={link} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

function Photos({ projectId, uploadPrefix, point }: { projectId: string; uploadPrefix: string; point: AccessPointView }) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const file of Array.from(files).slice(0, MAX_ACCESS_PHOTOS - point.photos.length)) {
        const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const blob = await upload(`${uploadPrefix}access/photo.${extension}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|image`, contentType: file.type });
        const result = await addAccessPhoto(projectId, point.id, blob.pathname);
        if (!result.ok) {
          toast.error(result.formError);
          break;
        }
      }
      router.refresh();
    } catch {
      toast.error("That photo did not upload. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      {point.photos.map((key, i) => (
        <span key={key} className="relative">
          <a href={`/api/access-points/${point.id}/photo/${i}?v=${key}`} target="_blank" rel="noreferrer noopener" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private photo served to the signed-in studio */}
            <img src={`/api/access-points/${point.id}/photo/${i}?v=${key}`} alt={`${point.label}, photo ${i + 1}`} loading="lazy" className="size-16 rounded-lg bg-muted object-cover ring-1 ring-foreground/10" />
          </a>
          <button
            type="button"
            className="mt-1 block text-xs underline underline-offset-4 pointer-coarse:min-h-11"
            aria-label={`Remove photo ${i + 1} of ${point.label}`}
            onClick={async () => {
              const result = await removeAccessPhoto(projectId, point.id, i).catch(() => null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              router.refresh();
            }}
          >
            Remove
          </button>
        </span>
      ))}
      {point.photos.length < MAX_ACCESS_PHOTOS ? (
        <span>
          <label htmlFor={id} className="inline-flex h-10 cursor-pointer items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11">
            {busy ? "Uploading" : "Add a Photo"}
            <span className="sr-only"> of {point.label}</span>
          </label>
          <input id={id} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} className="sr-only" onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))} />
        </span>
      ) : null}
    </div>
  );
}

/**
 * Records the access sizes for a project: the way into the home, and each room's own door and ceiling.
 * Works on a phone on site. Each opening can carry notes and photos.
 */
export function AccessEditor({ projectId, uploadPrefix, rooms, points, visitId }: { projectId: string; uploadPrefix: string; rooms: { id: string; name: string }[]; points: AccessPointView[]; visitId?: string | null }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const groups = [{ id: null as string | null, name: "Way In to the Home" }, ...rooms].map((g) => ({ ...g, points: points.filter((p) => p.roomId === g.id) })).filter((g) => g.points.length);

  return (
    <div className="grid gap-4">
      {groups.length ? (
        groups.map((group) => (
          <section key={group.id ?? "entry"} aria-label={`${group.name} access sizes`}>
            <h3 className="border-b border-border/70 pb-1.5 font-sans text-sm font-semibold tracking-normal">{group.name}</h3>
            <ul className="divide-y divide-border/60">
              {group.points.map((p) =>
                editing === p.id ? (
                  <li key={p.id}>
                    <AccessForm projectId={projectId} rooms={rooms} point={p} onDone={() => setEditing(null)} />
                  </li>
                ) : (
                  <li key={p.id} className="py-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm font-medium">
                          {p.label}
                          <Pill>{accessKindLabels[p.kind]}</Pill>
                          {p.fromVisit ? <Pill tone="slate">Measured on a Site Visit</Pill> : null}
                        </p>
                        <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">{accessSizeText(p) || "No sizes yet"}</p>
                        {p.notes ? <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">{p.notes}</p> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                        <button type="button" className={link} aria-label={`Edit ${p.label}`} onClick={() => setEditing(p.id)}>
                          Edit
                        </button>
                        <ConfirmInline
                          label="Remove"
                          ariaLabel={`Remove ${p.label}`}
                          confirmLabel="Confirm Remove"
                          message={`${p.label} and its photos are removed. Fit checks will no longer count it.`}
                          onConfirm={async () => {
                            const result = await deleteAccessPoint(projectId, p.id).catch(() => null);
                            if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
                            toast.success("Access size removed");
                            router.refresh();
                          }}
                        />
                      </div>
                    </div>
                    <Photos projectId={projectId} uploadPrefix={uploadPrefix} point={p} />
                  </li>
                ),
              )}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-sm text-muted-foreground">No access sizes yet. Start with the front door, then any hallway, stairs or lift on the way to each room.</p>
      )}

      {adding ? (
        <AccessForm projectId={projectId} visitId={visitId} rooms={rooms} point={null} onDone={() => setAdding(false)} />
      ) : (
        <div>
          <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => setAdding(true)}>
            Add an Access Size
          </Button>
        </div>
      )}
    </div>
  );
}
