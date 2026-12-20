"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { listProjectRooms } from "@/app/(app)/catalogue/search-actions";
import { applyTemplate, deleteTemplate, updateTemplate, type TemplateSkip } from "@/app/(app)/catalogue/template-actions";
import { applyServerErrors, FormError, genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import { templateSchema, type TemplateInput } from "@/lib/validation/sourcing";
import { TemplateFields } from "./save-template";
import { SimilarResults } from "./similar-results";

const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";

type Applied = { projectId: string; roomName: string; added: number; options: number; kept: number; skipped: number; skippedItems: TemplateSkip[] };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Applies a room template to a room in a project. Nothing already in the room is replaced. Products that can no
 * longer be bought are flagged and skipped, each with similar products that can be added in one press.
 */
export function TemplateApply({ templateId, projects }: { templateId: string; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const ids = { project: useId(), room: useId() };
  const [projectId, setProjectId] = useState("");
  const [rooms, setRooms] = useState<{ id: string; name: string }[] | null>(null);
  const [roomId, setRoomId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<Applied | null>(null);

  async function chooseProject(id: string) {
    setProjectId(id);
    setRoomId("");
    setRooms(null);
    setError(null);
    if (!id) return;
    const result = await listProjectRooms(id).catch(() => null);
    const list = result?.ok ? result.rooms.map((r) => ({ id: r.id, name: r.name })) : [];
    setRooms(list);
    if (list.length === 1) setRoomId(list[0].id);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!projectId) return setError("Choose a project");
    if (!roomId) return setError("Choose a room");
    setBusy(true);
    const result = await applyTemplate(templateId, { projectId, roomId }).catch(() => null);
    setBusy(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError("formError" in result ? result.formError : (Object.values(result.fieldErrors).flat().filter(Boolean)[0] ?? genericFailure));
    setApplied({ projectId, roomName: rooms?.find((r) => r.id === roomId)?.name ?? "the room", added: result.added, options: result.options, kept: result.kept, skipped: result.skipped, skippedItems: result.skippedItems });
    toast.success("Template applied");
    router.refresh();
  }

  if (applied) {
    return (
      <div className="grid gap-5">
        <div role="status" className="rounded-2xl bg-brand/[0.06] px-5 py-4 leading-relaxed ring-1 ring-brand/20">
          <p className="font-medium">Applied to {applied.roomName}.</p>
          <p className="mt-1 text-[15px]">
            {[applied.added ? count(applied.added, "item added", "items added") : null, applied.options ? count(applied.options, "product added as an option to an item already there", "products added as options to items already there") : null, applied.kept ? count(applied.kept, "item was already in the room", "items were already in the room") : null, applied.skipped ? count(applied.skipped, "product skipped", "products skipped") : null]
              .filter(Boolean)
              .join(", ") || "Nothing needed adding"}
            .
          </p>
          <Link href={`/projects/${applied.projectId}/schedule`} className="mt-2 inline-flex min-h-11 items-center font-medium underline underline-offset-4">
            Open Selections
          </Link>
        </div>

        {applied.skippedItems.length ? (
          <section aria-label="Skipped products">
            <h3 className="text-base">Skipped Products</h3>
            <p className="mt-1 text-sm text-muted-foreground">These can no longer be bought, so the item was added without a product. Similar products are suggested for each.</p>
            <ul className="mt-4 grid gap-6">
              {applied.skippedItems.map((skip) => (
                <li key={skip.slotId} className="rounded-2xl bg-background/60 p-5 ring-1 ring-foreground/[0.06]">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {skip.slotName}
                    <Pill tone="warn">Skipped</Pill>
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {skip.productName ?? "The product"} is {skip.reason}.
                  </p>
                  {skip.suggestions.length ? (
                    <div className="mt-4">
                      <SimilarResults results={skip.suggestions} target={{ projectId: applied.projectId, slotId: skip.slotId, slotName: skip.slotName }} label={`Similar products for ${skip.slotName}`} />
                    </div>
                  ) : (
                    <p className="mt-3 text-sm">Nothing similar at a close price and size is in stock. Use Find Options on the item in Selections.</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div>
          <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => setApplied(null)}>
            Apply to Another Room
          </Button>
        </div>
      </div>
    );
  }

  if (!projects.length) {
    return (
      <p>
        There are no open projects yet.{" "}
        <Link href="/projects/new" className="underline underline-offset-4">
          Start a New Project
        </Link>
      </p>
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Apply template" className="grid max-w-xl gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={ids.project} className="text-sm font-medium">
          Project
        </label>
        <select id={ids.project} className={selectClass} value={projectId} onChange={(e) => void chooseProject(e.target.value)}>
          <option value="">Choose a project</option>
          {projects.map((p) => (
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
          <select id={ids.room} className={selectClass} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">Choose a room</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={busy} className="pointer-coarse:h-11">
          {busy ? "Applying" : "Apply Template"}
        </Button>
      </div>
    </form>
  );
}

/** Edit a template's name, kind of room, style tags and notes, or delete it. */
export function TemplateDetails({ templateId, initial }: { templateId: string; initial: TemplateInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TemplateInput>({ resolver: zodResolver(templateSchema), mode: "onTouched", defaultValues: initial });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await updateTemplate(templateId, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<TemplateInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("Template saved");
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Template details" className="@container grid max-w-2xl gap-3">
        <TemplateFields />
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button type="submit" disabled={form.formState.isSubmitting} className="pointer-coarse:h-11">
            {form.formState.isSubmitting ? "Saving" : "Save Details"}
          </Button>
          <ConfirmInline
            label="Delete Template"
            confirmLabel="Confirm Delete"
            message="The template is deleted. Rooms it was already applied to keep their items."
            triggerClassName="text-destructive"
            onConfirm={async () => {
              const result = await deleteTemplate(templateId).catch(() => null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              toast.success("Template deleted");
              router.push("/catalogue/templates");
              router.refresh();
            }}
          />
        </div>
      </form>
    </FormProvider>
  );
}
