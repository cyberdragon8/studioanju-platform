"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormProvider, useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { acceptDraft, retryExtraction } from "@/app/(app)/projects/actions";
import { CheckboxField, EmailField, FormError, genericFailure, PhoneField, TextAreaField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { draftSchema, type DraftInput } from "@/lib/validation/projects";
import { formatAuPhone } from "@/lib/validation/common";

// Refreshes the page every few seconds while the document is being read.
export function ExtractionWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function RetryButton({ projectId, documentId }: { projectId: string; documentId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await retryExtraction(projectId, documentId).catch(() => null);
        if (!result?.ok) toast.error("Could not start again. Try once more.");
        router.refresh();
        setPending(false);
      }}
    >
      {pending ? "Starting" : "Try Again"}
    </Button>
  );
}

export function DraftReview({ projectId, documentId, initial }: { projectId: string; documentId: string; initial: DraftInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<DraftInput>({ resolver: zodResolver(draftSchema), mode: "onTouched", defaultValues: { ...initial, clientPhone: formatAuPhone(initial.clientPhone) } });
  const rooms = useFieldArray({ control: form.control, name: "rooms" });

  const onSubmit = form.handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const result = await acceptDraft(projectId, documentId, values);
        if (!result.ok) {
          setFormError("formError" in result ? result.formError : "Some details need fixing. Check the fields above and try again.");
          return;
        }
        toast.success(result.roomsAdded === 1 ? "Project updated and 1 room added" : `Project updated and ${result.roomsAdded} rooms added`);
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
        <fieldset className="grid min-w-0 gap-2 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <legend className="float-left mb-1 w-full font-semibold text-base leading-tight">Project and Client</legend>
          <TextField<DraftInput> name="name" label="Project Name" maxLength={120} autoComplete="off" />
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-3">
            <TextField<DraftInput> name="clientName" label="Client Name" maxLength={120} autoComplete="off" />
            <EmailField<DraftInput> name="clientEmail" label="Client Email" />
            <PhoneField<DraftInput> name="clientPhone" label="Client Phone" />
          </div>
          <TextField<DraftInput> name="siteAddress" label="Site Address" maxLength={300} autoComplete="off" />
          <div className="grid max-w-md gap-x-3 gap-y-2 sm:grid-cols-2">
            <TextField<DraftInput> name="startDate" label="Start Date" type="date" />
            <TextField<DraftInput> name="targetDate" label="Target Completion Date" type="date" />
          </div>
        </fieldset>

        <fieldset className="grid min-w-0 gap-2 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <legend className="float-left mb-1 w-full font-semibold text-base leading-tight">Budget</legend>
          <TextField<DraftInput> name="budget" label="Client Budget (AUD)" tip="project.budget" inputMode="decimal" before="$" format="dollars" autoComplete="off" />
          <CheckboxField<DraftInput> name="gstInclusive" label="This Budget Includes GST" tip="project.gst" />
        </fieldset>

        <fieldset className="grid min-w-0 gap-2 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <legend className="float-left mb-1 w-full font-semibold text-base leading-tight">Brief</legend>
          <TextAreaField<DraftInput> name="brief" label="Design Brief" rows={5} className="min-h-32" />
          <TextAreaField<DraftInput> name="scope" label="Scope of Work" rows={5} className="min-h-32" hint="One item per line" />
          <TextAreaField<DraftInput> name="constraints" label="Constraints and Must Haves" rows={4} className="min-h-24" hint="One item per line" />
        </fieldset>

        <fieldset className="grid min-w-0 gap-3 rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <legend className="float-left mb-1 w-full font-semibold text-base leading-tight">Rooms</legend>
          {rooms.fields.length === 0 ? <p className="text-sm text-muted-foreground">No rooms were found in the document. You can add rooms on the project&apos;s Rooms tab.</p> : null}
          {rooms.fields.map((room, i) => (
            <div key={room.id} className="grid gap-2 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.06]">
              <CheckboxField<DraftInput> name={`rooms.${i}.include`} label="Add This Room" />
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                <TextField<DraftInput> name={`rooms.${i}.name`} label="Room Name" maxLength={80} autoComplete="off" />
                <TextField<DraftInput> name={`rooms.${i}.type`} label="Room Type" maxLength={60} autoComplete="off" />
              </div>
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
                <TextField<DraftInput> name={`rooms.${i}.length`} label="Length (m)" inputMode="decimal" autoComplete="off" />
                <TextField<DraftInput> name={`rooms.${i}.width`} label="Width (m)" inputMode="decimal" autoComplete="off" />
                <TextField<DraftInput> name={`rooms.${i}.height`} label="Ceiling Height (m)" inputMode="decimal" autoComplete="off" />
                <TextField<DraftInput> name={`rooms.${i}.budget`} label="Room Budget (AUD)" inputMode="decimal" autoComplete="off" />
              </div>
              <TextAreaField<DraftInput> name={`rooms.${i}.notes`} label="Notes" rows={2} />
            </div>
          ))}
        </fieldset>

        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Applying" : "Apply to Project"}
          </Button>
          <p className="text-sm text-muted-foreground">Nothing is saved to the project until you apply.</p>
        </div>
      </form>
    </FormProvider>
  );
}
