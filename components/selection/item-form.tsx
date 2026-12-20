"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { addOption, saveSlot, searchCatalogue } from "@/app/(app)/projects/selection-actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextField } from "@/components/form/field";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isDuplicateCode, nextCode, normaliseCode } from "@/lib/selection/codes";
import { fieldInputValue, fieldsForCategory, parseFieldValue, type FieldDef } from "@/lib/selection/custom-fields";
import { categoryLabels, codePrefix, itemCategories, scheduleTypeLabels, scheduleTypes } from "@/lib/selection/schedule-types";
import { itemLines, type ItemView } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";
import { customFormKey, slotSchema, type SlotInput } from "@/lib/validation/selection";
import { quietLink } from "./bits";
import { useSchedule } from "./schedule-context";
import { formatSupplierPrice } from "@/lib/pricing/poa";

const typeOptions = scheduleTypes.map((t) => ({ value: t, label: scheduleTypeLabels[t] }));
const categoryOptions = itemCategories.map((c) => ({ value: c, label: categoryLabels[c] }));
const yesNo = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

/** What the full form starts with for an item: everything it has, with field values as form text. */
function itemValues(item: ItemView, fields: FieldDef[]): SlotInput {
  return {
    name: item.name,
    quantity: String(item.quantity),
    searchTerms: item.searchTerms,
    notes: item.notes,
    clientPrice: item.clientPrice,
    scheduleType: item.scheduleType,
    category: item.category ?? "",
    docCode: item.docCode ?? "",
    revision: item.revision ?? "",
    custom: Object.fromEntries(fields.map((f) => [customFormKey(f.key), fieldInputValue(f, item.custom[f.key])])),
  };
}

function ExtraField({ field }: { field: FieldDef }) {
  const name = `custom.${customFormKey(field.key)}` as `custom.${string}`;
  const label = field.unit ? `${field.label} (${field.unit})` : field.label;
  if (field.kind === "choice") return <SelectField<SlotInput> name={name} label={label} placeholder="Not set" allowEmpty options={field.choices.map((c) => ({ value: c, label: c }))} />;
  if (field.kind === "yes_no") return <SelectField<SlotInput> name={name} label={label} placeholder="Not set" allowEmpty options={yesNo} />;
  return <TextField<SlotInput> name={name} label={label} maxLength={200} autoComplete="off" inputMode={field.kind === "number" ? "decimal" : field.kind === "link" ? "url" : undefined} placeholder={field.kind === "link" ? "https://" : undefined} />;
}

/**
 * Adds an item to a room, or edits one. Adding asks only for what is needed to start. Editing shows everything:
 * the schedule it is on, its category and document code, and the specification fields that go with its category.
 * The same checks run here as on the server.
 */
export function ItemForm({ roomId, item, onDone, className }: { roomId: string; item: ItemView | null; onDone: () => void; className?: string }) {
  const router = useRouter();
  const { projectId, canSeeCosts, fields, view, scheduleType } = useSchedule();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SlotInput>({
    resolver: zodResolver(slotSchema),
    mode: "onTouched",
    defaultValues: item ? itemValues(item, fields) : { name: "", quantity: "1", searchTerms: "", notes: "", clientPrice: "", scheduleType: scheduleType === "all" ? "ffe" : scheduleType },
  });
  const [typed, category, code] = useWatch({ control: form.control, name: ["scheduleType", "category", "docCode"] });
  const extras = item ? fieldsForCategory(fields, category || null) : [];
  const others = itemLines(view).map((l) => ({ id: l.item.id, docCode: l.item.docCode }));
  const duplicate = item ? isDuplicateCode(code, others, item.id) : false;
  const suggestion = item ? nextCode(codePrefix({ scheduleType: typed, category: category || null }), others.map((o) => o.docCode)) : null;
  const multiRoom = Boolean(item?.placements.length);
  // Setting an exact client price can pull the project's margin under the studio's floor. The server answers with
  // a warning instead of saving, and the guard asks for a reason before saving again.
  const guard = useMarginGuard();

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    // Specification fields are checked here the same way the server checks them.
    let bad = false;
    for (const field of extras) {
      const result = parseFieldValue(field, values.custom?.[customFormKey(field.key)]);
      if (!result.ok) {
        form.setError(`custom.${customFormKey(field.key)}`, { message: result.error });
        bad = true;
      }
    }
    if (bad) return;
    const result = await guard.run((ack) => saveSlot(projectId, roomId, item?.id ?? null, values, ack)).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<SlotInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success(item ? "Item saved" : "Item added");
    if (result.duplicate && result.docCode) toast.warning(`${result.docCode} is on another item as well`);
    router.refresh();
    onDone();
  });

  return (
    <FormProvider {...form}>
      {/* Beside the form and inside the drawer, so the drawer does not treat it as a press outside. The dialog keeps
          Escape to itself, so closing it leaves the drawer open and the edits in place. */}
      {guard.dialog}
      <form onSubmit={onSubmit} noValidate aria-label={item ? "Edit item" : "Add item"} className={cn("@container grid gap-3", className)}>
        <div className={cn("grid gap-x-4 gap-y-3", item ? "@lg:grid-cols-[1fr_6rem]" : "@lg:grid-cols-[1.2fr_6rem_1.4fr]")}>
          <TextField<SlotInput> name="name" label="What Is Needed" maxLength={80} placeholder="For example, Sofa" autoComplete="off" autoFocus={!item} />
          <TextField<SlotInput> name="quantity" label="Quantity" inputMode="numeric" autoComplete="off" readOnly={multiRoom} hint={multiRoom ? "Total" : undefined} />
          {item ? null : <TextField<SlotInput> name="searchTerms" label="Search Words" tip="schedule.searchWords" maxLength={120} placeholder="For example, 3 seater linen" autoComplete="off" />}
        </div>
        {multiRoom ? <p className="-mt-2 text-[13px] text-muted-foreground">This item is in more than one room. Change how many are in each room under Rooms.</p> : null}
        {item ? <TextField<SlotInput> name="searchTerms" label="Search Words" tip="schedule.searchWords" maxLength={120} placeholder="For example, 3 seater linen" autoComplete="off" /> : null}
        <div className={cn("grid gap-x-4 gap-y-3", canSeeCosts ? "@lg:grid-cols-[1fr_14rem]" : "")}>
          <TextField<SlotInput> name="notes" label="Note" maxLength={500} autoComplete="off" />
          {canSeeCosts ? <TextField<SlotInput> name="clientPrice" label="Client Price Each (AUD)" tip="schedule.clientPrice" inputMode="decimal" autoComplete="off" hint="Leave empty to use the project's pricing" /> : null}
        </div>

        {item ? (
          <>
            <div className="grid gap-x-4 gap-y-3 @lg:grid-cols-2">
              <SelectField<SlotInput> name="scheduleType" label="Schedule" placeholder="Choose a schedule" options={typeOptions} />
              <SelectField<SlotInput> name="category" label="Category" placeholder="No category" allowEmpty options={categoryOptions} hint="Decides which specification fields the item has" />
            </div>
            <div className="grid gap-x-4 gap-y-3 @lg:grid-cols-2">
              <div>
                <TextField<SlotInput> name="docCode" label="Document Code" maxLength={20} autoComplete="off" placeholder={suggestion ?? undefined} hint={duplicate ? undefined : `The next free code is ${suggestion}`} />
                {duplicate ? (
                  <p role="status" className="-mt-4 text-[13px] font-medium text-destructive">
                    {normaliseCode(code)} is already on another item
                  </p>
                ) : null}
              </div>
              <TextField<SlotInput> name="revision" label="Revision" maxLength={10} autoComplete="off" placeholder="For example, B" />
            </div>
            {extras.length ? (
              <fieldset className="grid gap-x-4 gap-y-3 @lg:grid-cols-2">
                <legend className="mb-2 text-sm font-semibold">Specification</legend>
                {extras.map((field) => (
                  <ExtraField key={field.key} field={field} />
                ))}
              </fieldset>
            ) : null}
          </>
        ) : scheduleType === "all" ? null : (
          <p className="-mt-1 text-[13px] text-muted-foreground">Goes on the {scheduleTypeLabels[scheduleType]} schedule and takes the next document code.</p>
        )}

        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : item ? "Save Item" : "Add Item"}
          </Button>
          <button type="button" className={quietLink} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

type Found = { variantId: string; name: string; detail: string; retailCents: number };

/** Searches the studio's catalogue by name or category. What happens to a result is up to whoever uses it. */
export function CatalogueSearch({ projectId, label, actionLabel, actionName, onPick }: { projectId: string; label: string; actionLabel: string; actionName: (name: string) => string; onPick: (found: Found) => Promise<boolean> | boolean }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Found[] | null>(null);

  return (
    <div className="grid gap-3">
      <form
        role="search"
        aria-label="Search the catalogue"
        className="flex flex-wrap items-end gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          e.stopPropagation();
          setError(null);
          setBusy(true);
          const result = await searchCatalogue(projectId, { q }).catch(() => null);
          setBusy(false);
          if (!result) return setError(genericFailure);
          if (!result.ok) return setError("fieldErrors" in result ? (result.fieldErrors.q?.[0] ?? "Check the search") : result.formError);
          setResults(result.results);
        }}
      >
        <div className="grid min-w-48 flex-1 gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">
            {label}
          </label>
          <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product name or category" maxLength={100} className="bg-card" aria-invalid={error ? true : undefined} />
        </div>
        <Button type="submit" variant="outline" className="h-11" disabled={busy}>
          {busy ? "Searching" : "Search"}
        </Button>
      </form>
      <FormError message={error} />
      {results ? (
        results.length ? (
          <ul className="divide-y divide-border/70 overflow-hidden rounded-xl bg-card text-sm ring-1 ring-foreground/[0.06]">
            {results.map((r) => (
              <li key={r.variantId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="font-medium">{r.name}</span>
                  {r.detail ? <span className="text-muted-foreground">, {r.detail}</span> : null}
                </span>
                <span className="flex items-baseline gap-4">
                  <span>{formatSupplierPrice(r.retailCents)}</span>
                  <button
                    type="button"
                    className={quietLink}
                    aria-label={actionName(r.name)}
                    onClick={async () => {
                      if (!(await onPick(r))) return;
                      setResults(null);
                      setQ("");
                    }}
                  >
                    {actionLabel}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No current, priced products match that search.</p>
        )
      ) : null}
    </div>
  );
}

/** Catalogue search that adds what is picked to an item's options. */
export function OptionSearch({ projectId, slotId }: { projectId: string; slotId: string }) {
  const router = useRouter();
  return (
    <CatalogueSearch
      projectId={projectId}
      label="Add a Product From the Catalogue"
      actionLabel="Add as an Option"
      actionName={(name) => `Add ${name} as an option`}
      onPick={async (found) => {
        const result = await addOption(projectId, slotId, found.variantId).catch(() => null);
        if (!result?.ok) {
          toast.error(result?.formError ?? genericFailure);
          return false;
        }
        toast.success("Option added");
        router.refresh();
        return true;
      }}
    />
  );
}
