"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyVisitDraft, finishVisit, reopenVisit, startVisit } from "@/app/(app)/projects/visit-actions";
import { CheckboxField, FormError, genericFailure, TextAreaField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { visitDraftFormSchema, type VisitDraftForm } from "@/lib/validation/site-visits";

const section = "grid min-w-0 gap-2 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";
const legend = "float-left mb-1 w-full font-semibold text-base leading-tight";

export function StartVisitButton({ projectId, label = "Start a Site Visit" }: { projectId: string; label?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const r = await startVisit(projectId).catch(() => null);
        if (r?.ok) router.push(`/projects/${projectId}/visit/${r.visitId}`);
        else {
          toast.error(r && "formError" in r ? r.formError : genericFailure);
          setPending(false);
        }
      }}
    >
      {pending ? "Starting" : label}
    </Button>
  );
}

/** Try Again after a failed read, or Add More to go back to capturing. */
export function VisitStateButton({ visitId, action }: { visitId: string; action: "retry" | "reopen" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      variant={action === "retry" ? "default" : "outline"}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const r = await (action === "retry" ? finishVisit(visitId) : reopenVisit(visitId)).catch(() => null);
        if (!r?.ok) toast.error(r && "formError" in r ? r.formError : genericFailure);
        router.refresh();
        setPending(false);
      }}
    >
      {action === "retry" ? (pending ? "Starting" : "Try Again") : pending ? "Opening" : "Add More to This Visit"}
    </Button>
  );
}

export function VisitReview({ projectId, visitId, initial }: { projectId: string; visitId: string; initial: VisitDraftForm }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<VisitDraftForm>({ resolver: zodResolver(visitDraftFormSchema), mode: "onTouched", defaultValues: initial });
  const rooms = useFieldArray({ control: form.control, name: "rooms" });

  const onSubmit = form.handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const result = await applyVisitDraft(visitId, values);
        if (!result.ok) {
          setFormError("formError" in result ? result.formError : "Some details need fixing. Check the fields above and try again.");
          return;
        }
        const parts = [result.roomsAdded ? `${result.roomsAdded} ${result.roomsAdded === 1 ? "room" : "rooms"} added` : "", result.roomsUpdated ? `${result.roomsUpdated} updated` : ""].filter(Boolean);
        toast.success(parts.length ? `Project updated, ${parts.join(" and ")}` : "Project updated");
        router.push(`/projects/${projectId}`);
        router.refresh();
      } catch {
        setFormError(genericFailure);
      }
    },
    () => setFormError("Some details need fixing. Check the fields marked above."),
  );

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid max-w-4xl gap-4">
        <fieldset className={section}>
          <legend className={legend}>Visit Summary</legend>
          <TextAreaField<VisitDraftForm> name="summary" label="Summary" rows={3} className="min-h-20" hint="Kept with this visit, not added to the brief" />
        </fieldset>

        <fieldset className={section}>
          <legend className={legend}>Brief</legend>
          <CheckboxField<VisitDraftForm> name="includeBrief" label="Add to the Design Brief" />
          <TextAreaField<VisitDraftForm> name="brief" label="New Points for the Brief" rows={3} className="min-h-20" hint="Added after the existing brief" />
        </fieldset>

        <fieldset className={section}>
          <legend className={legend}>Scope of Work</legend>
          <CheckboxField<VisitDraftForm> name="includeScope" label="Add to the Scope of Work" />
          <TextAreaField<VisitDraftForm> name="scope" label="Scope Items" rows={3} className="min-h-20" hint="One item per line. Lines already in the scope are skipped" />
        </fieldset>

        <fieldset className={section}>
          <legend className={legend}>Constraints and Must Haves</legend>
          <CheckboxField<VisitDraftForm> name="includeConstraints" label="Add to Constraints and Must Haves" />
          <TextAreaField<VisitDraftForm> name="constraints" label="Constraints, and Things to Keep" rows={3} className="min-h-20" hint="One item per line" />
        </fieldset>

        <fieldset className={section}>
          <legend className={legend}>Rooms</legend>
          {rooms.fields.length === 0 ? <p className="text-sm text-muted-foreground">No rooms came from this visit. Tag items to a room next time to have them drafted.</p> : null}
          {rooms.fields.map((room, i) => (
            <div key={room.id} className="grid gap-2 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.06]">
              <CheckboxField<VisitDraftForm> name={`rooms.${i}.include`} label={room.roomId ? "Update This Room" : "Add This Room"} />
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                <TextField<VisitDraftForm> name={`rooms.${i}.name`} label="Room Name" maxLength={80} autoComplete="off" />
                <TextField<VisitDraftForm> name={`rooms.${i}.type`} label="Room Type" maxLength={60} autoComplete="off" />
              </div>
              <div className="grid max-w-xl gap-x-4 gap-y-1 sm:grid-cols-3">
                <TextField<VisitDraftForm> name={`rooms.${i}.length`} label="Length (m)" inputMode="decimal" autoComplete="off" />
                <TextField<VisitDraftForm> name={`rooms.${i}.width`} label="Width (m)" inputMode="decimal" autoComplete="off" />
                <TextField<VisitDraftForm> name={`rooms.${i}.height`} label="Ceiling Height (m)" inputMode="decimal" autoComplete="off" />
              </div>
              <TextAreaField<VisitDraftForm> name={`rooms.${i}.notes`} label="Notes" rows={2} hint={room.roomId ? "Added to the room's existing notes" : undefined} />
            </div>
          ))}
        </fieldset>

        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Applying" : "Apply to Project"}
          </Button>
          <p className="text-sm text-muted-foreground">Nothing is saved to the project until you apply. Existing text is added to, never replaced.</p>
        </div>
      </form>
    </FormProvider>
  );
}
