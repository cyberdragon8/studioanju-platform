"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { addProjectFinish, removeProjectFinish, setProjectFinishStatus } from "@/app/(app)/finishes/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import { TrendChip } from "@/components/trends/trend-chip";
import type { ProjectFinishRow } from "@/lib/finishes/queries";
import { suggestFinishes, type FinishStyle } from "@/lib/finishes/suggest";
import { finishKindLabels, finishKinds, projectFinishSchema, type ProjectFinishInput } from "@/lib/finishes/validation";
import type { TrendContext } from "@/lib/trends/rules";
import { cn } from "@/lib/utils";
import { Swatch } from "./swatch";

type LibraryItem = { id: string; kind: (typeof finishKinds)[number]; name: string; brand: string | null; code: string | null; colourHex: string | null; finish: string | null; tags: string[]; imageSrc: string | null };

/**
 * Up to four finishes from the library that suit where it goes and the room's style, as quick picks above the list.
 * With trends switched on for finishes on this project, an on trend finish may move up a little and shows a chip.
 */
function SuggestedFinishes({ library, style, trend, chosen, onPick }: { library: LibraryItem[]; style: FinishStyle | null; trend: TrendContext | null; chosen: string; onPick: (id: string) => void }) {
  const location = useWatch<ProjectFinishInput, "location">({ name: "location" });
  const suggestions = suggestFinishes(library, { location, style, trend, limit: 4 });
  if (library.length < 2 || !suggestions.length) return null;
  return (
    <div data-guide="finishes.suggested" className="grid gap-1.5">
      <p className="text-[13px] font-medium">Suggested for This Room</p>
      <ul aria-label="Suggested finishes" className="flex flex-wrap gap-2">
        {suggestions.map(({ finish: f, trend: chip }) => (
          <li key={f.id}>
            <button
              type="button"
              aria-pressed={chosen === f.id}
              onClick={() => onPick(f.id)}
              className={cn(
                "flex max-w-64 items-center gap-2 rounded-lg bg-card py-1.5 pl-1.5 pr-3 text-left text-[13px] ring-1 transition-colors pointer-coarse:min-h-11",
                chosen === f.id ? "ring-2 ring-foreground/70" : "ring-foreground/12 hover:ring-foreground/30",
              )}
            >
              <span className="w-8 shrink-0 overflow-hidden rounded-md">
                <Swatch colourHex={f.colourHex} imageSrc={f.imageSrc} label={finishKindLabels[f.kind].slice(0, 1)} />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{[f.brand, f.name].filter(Boolean).join(" ")}</span>
                <span className="block truncate text-muted-foreground">{finishKindLabels[f.kind]}</span>
              </span>
              {chip ? <TrendChip trend={chip} /> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const locations = ["Walls", "Feature Wall", "Ceiling", "Floor", "Skirting and Trims", "Splashback", "Benchtop", "Joinery", "Wall Tiles", "Floor Tiles", "Curtains", "Upholstery", "Doors"];
const label = (f: Pick<LibraryItem, "name" | "brand" | "code">) => [f.brand, f.name].filter(Boolean).join(" ") + (f.code ? `, ${f.code}` : "");

function AddFinishForm({ projectId, rooms, library, roomId, styles, trend, onDone }: { projectId: string; rooms: { id: string; name: string }[]; library: LibraryItem[]; roomId: string; styles: Record<string, FinishStyle>; trend: TrendContext | null; onDone: () => void }) {
  const router = useRouter();
  const listId = useId();
  const finishFieldId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ProjectFinishInput>({ resolver: zodResolver(projectFinishSchema), mode: "onTouched", defaultValues: { finishId: "", roomId, location: "" } });
  const finishError = form.formState.errors.finishId?.message;
  const [chosenRoom, chosenFinish] = useWatch({ control: form.control, name: ["roomId", "finishId"] });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await addProjectFinish(projectId, values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<ProjectFinishInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      toast.success("Finish added");
      onDone();
      router.refresh();
    } catch {
      setFormError(genericFailure);
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Add a finish to the project" className="@container grid max-w-3xl gap-1 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
        <SuggestedFinishes library={library} style={styles[chosenRoom ?? ""] ?? styles[""] ?? null} trend={trend} chosen={chosenFinish} onPick={(id) => form.setValue("finishId", id, { shouldDirty: true, shouldValidate: true })} />
        <div className="grid gap-x-3 gap-y-1 @xl:grid-cols-3">
          {/* Grouped by kind, so a long library stays easy to scan. */}
          <div className="grid content-start gap-1">
            <label htmlFor={finishFieldId} className="flex min-h-6 items-center text-sm font-medium">
              Finish
            </label>
            <select
              id={finishFieldId}
              aria-invalid={finishError ? true : undefined}
              aria-describedby={finishError ? `${finishFieldId}-error` : undefined}
              className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm aria-invalid:border-destructive"
              {...form.register("finishId")}
            >
              <option value="" disabled>
                Choose a finish
              </option>
              {finishKinds.map((kind) => {
                const group = library.filter((f) => f.kind === kind);
                return group.length ? (
                  <optgroup key={kind} label={finishKindLabels[kind]}>
                    {group.map((f) => (
                      <option key={f.id} value={f.id}>
                        {label(f)}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
            <div className="min-h-5">
              {finishError ? (
                <p id={`${finishFieldId}-error`} role="alert" className="text-[13px] font-medium text-destructive">
                  {finishError}
                </p>
              ) : null}
            </div>
          </div>
          <SelectField<ProjectFinishInput> name="roomId" label="Room" placeholder="Whole Project" allowEmpty options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
          <TextField<ProjectFinishInput> name="location" label="Where It Goes" list={listId} placeholder="Feature Wall" maxLength={80} autoComplete="off" />
          <datalist id={listId}>
            {locations.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </div>
        <FormError message={formError} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={form.formState.isSubmitting} className="pointer-coarse:h-11">
            {form.formState.isSubmitting ? "Adding" : "Add Finish"}
          </Button>
          <Button type="button" variant="outline" onClick={onDone} className="pointer-coarse:h-11">
            Cancel
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

/** The finishes on a project, by room, with whether each is proposed or approved. */
export function ProjectFinishes({ projectId, rooms, items, library, styles = {}, trend = null }: { projectId: string; rooms: { id: string; name: string }[]; items: ProjectFinishRow[]; library: LibraryItem[]; styles?: Record<string, FinishStyle>; trend?: TrendContext | null }) {
  const router = useRouter();
  const [adding, setAdding] = useState<string | null>(null);
  const groups = [{ id: "", name: "Whole Project" }, ...rooms].map((room) => ({ ...room, items: items.filter((i) => (i.roomId ?? "") === room.id) }));
  const visible = groups.filter((g) => g.items.length || g.id !== "");

  async function setStatus(item: ProjectFinishRow, status: "proposed" | "approved") {
    const result = await setProjectFinishStatus(projectId, item.id, status).catch(() => null);
    if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
    toast.success(status === "approved" ? "Finish approved" : "Finish set back to proposed");
    router.refresh();
  }

  if (!library.length) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        Your finish library is empty.{" "}
        <Link href="/finishes" className="font-medium text-foreground underline underline-offset-4">
          Add paints, tiles and other finishes
        </Link>{" "}
        first, then choose them for each room here.
      </p>
    );
  }

  return (
    <div className="grid gap-5">
      {visible.map((group) => (
        <section key={group.id || "project"} aria-label={`${group.name} finishes`} className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-1.5">
            <h3 className="font-sans text-sm font-semibold tracking-normal">{group.name}</h3>
            {adding !== group.id ? (
              <Button type="button" variant="outline" size="sm" className="pointer-coarse:h-11" aria-label={`Add a finish to ${group.name}`} onClick={() => setAdding(group.id)}>
                Add a Finish
              </Button>
            ) : null}
          </div>
          {group.items.length ? (
            <ul className="divide-y divide-border/60">
              {group.items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <span className="w-12 shrink-0 overflow-hidden rounded-lg">
                    <Swatch colourHex={item.finish.colourHex} imageSrc={item.finish.imageSrc} label={item.finish.kindLabel.slice(0, 1)} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{item.location}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">
                      {[item.finish.brand, item.finish.name].filter(Boolean).join(" ")}
                      {item.finish.code ? `, ${item.finish.code}` : ""}, {item.finish.kindLabel.toLowerCase()}
                      {item.finish.finish ? `, ${item.finish.finish}` : ""}
                    </span>
                  </span>
                  <Pill tone={item.status === "approved" ? "good" : "brand"}>{item.status === "approved" ? "Approved" : "Proposed"}</Pill>
                  <span className="flex flex-wrap items-center gap-x-4">
                    <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={() => setStatus(item, item.status === "approved" ? "proposed" : "approved")}>
                      {item.status === "approved" ? "Mark Proposed" : "Mark Approved"}
                    </button>
                    <ConfirmInline
                      label="Remove"
                      ariaLabel={`Remove ${item.location} finish`}
                      confirmLabel="Confirm Remove"
                      triggerClassName="text-muted-foreground"
                      onConfirm={async () => {
                        const result = await removeProjectFinish(projectId, item.id).catch(() => null);
                        if (!result?.ok) return void toast.error(genericFailure);
                        router.refresh();
                      }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : adding !== group.id ? (
            <p className="text-[13px] text-muted-foreground">No finishes chosen yet.</p>
          ) : null}
          {adding === group.id ? <AddFinishForm projectId={projectId} rooms={rooms} library={library} roomId={group.id} styles={styles} trend={trend} onDone={() => setAdding(null)} /> : null}
        </section>
      ))}
    </div>
  );
}
