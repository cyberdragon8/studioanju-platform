"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { saveFinish } from "@/app/(app)/finishes/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormPage } from "@/components/form/form-page";
import { Button } from "@/components/ui/button";
import { finishKindOptions, finishSchema, MAX_FINISH_IMAGE_BYTES, type FinishInput } from "@/lib/finishes/validation";
import { Swatch } from "./swatch";
import { previewImageSrc } from "@/lib/catalogue/picture-address";

const imageTypes = ["image/jpeg", "image/png", "image/webp"];

/** Adds a finish to the library or changes one. A finish has a picture, a colour, or both. */
export function FinishForm({
  finishId,
  initial,
  initialImageSrc,
  suppliers,
  onSaved,
  onCancel,
}: {
  finishId: string | null;
  initial: FinishInput;
  initialImageSrc: string | null;
  suppliers: { id: string; name: string }[];
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(initialImageSrc);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileId = useId();
  const pickerId = useId();
  const form = useForm<FinishInput>({ resolver: zodResolver(finishSchema), mode: "onTouched", defaultValues: initial });
  const [hex, imageUrl, imagePathname] = useWatch({ control: form.control, name: ["colourHex", "imageUrl", "imagePathname"] });
  const validHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : null;

  async function upload(file: File) {
    setFileError(null);
    if (!imageTypes.includes(file.type)) return setFileError("Upload a JPG, PNG or WebP picture");
    if (file.size > MAX_FINISH_IMAGE_BYTES) return setFileError("The picture must be under 8 MB");
    setUploading(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/finishes/image", { method: "POST", body });
      const result = (await response.json().catch(() => null)) as { ok?: boolean; pathname?: string; error?: string } | null;
      if (!response.ok || !result?.pathname) return setFileError(result?.error ?? "That picture did not upload. Try again.");
      form.setValue("imagePathname", result.pathname, { shouldDirty: true });
      setPreview(URL.createObjectURL(file));
    } catch {
      setFileError("That picture did not upload. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await saveFinish(finishId, values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<FinishInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      toast.success(finishId ? "Finish saved" : "Finish added");
      onSaved(result.id);
    } catch {
      setFormError(genericFailure);
    }
  });

  const shownImage = preview ?? previewImageSrc(imageUrl && /^https?:\/\//.test(imageUrl) ? imageUrl : null);

  return (
    <FormPage form={form} onSubmit={onSubmit} label="Finish details" embedded bodyClassName="@container grid gap-1">
        <div className="grid gap-x-4 gap-y-1 @md:grid-cols-2">
          <SelectField<FinishInput> name="kind" label="Kind" placeholder="Choose a kind" options={finishKindOptions} />
          <TextField<FinishInput> name="name" label="Finish Name" maxLength={120} autoComplete="off" />
          <TextField<FinishInput> name="brand" label="Brand" maxLength={80} autoComplete="off" />
          <TextField<FinishInput> name="code" label="Code" hint="The maker's colour or product code" maxLength={60} autoComplete="off" />
          <TextField<FinishInput> name="finish" label="Surface" hint="Matte, satin, honed, brushed and so on" maxLength={60} autoComplete="off" />
          <TextField<FinishInput> name="priceNote" label="Price Guide" hint="For example $95 per 4 L" maxLength={120} autoComplete="off" />
        </div>

        <fieldset className="grid gap-4 rounded-2xl bg-card p-4 ring-1 ring-foreground/[0.06] sm:p-5">
          <legend className="sr-only">Swatch</legend>
          <div className="flex items-start gap-4">
            <div className="w-24 shrink-0 overflow-hidden rounded-xl">
              <Swatch colourHex={validHex} imageSrc={shownImage} label="No swatch" />
            </div>
            <div className="grid min-w-0 flex-1 gap-1">
              <p className="text-sm font-medium">Swatch</p>
              <p className="text-sm text-muted-foreground">Upload a photo of the finish, pick its colour, or both. The photo shows first.</p>
            </div>
          </div>
          <div className="grid gap-x-4 gap-y-1 @md:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor={fileId} className="text-sm font-medium">
                Photo of the Finish
              </label>
              <input
                id={fileId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-invalid={fileError ? true : undefined}
                className="block min-h-11 w-full text-sm file:mr-3 file:h-11 file:rounded-md file:border-0 file:bg-muted file:px-4 file:font-medium"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
              <div className="min-h-5">
                {fileError ? (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {fileError}
                  </p>
                ) : uploading ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    Uploading
                  </p>
                ) : imagePathname ? (
                  <button
                    type="button"
                    className="text-sm underline underline-offset-4 pointer-coarse:min-h-11"
                    onClick={() => {
                      form.setValue("imagePathname", "", { shouldDirty: true });
                      setPreview(null);
                    }}
                  >
                    Remove Photo
                  </button>
                ) : null}
              </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <TextField<FinishInput> name="colourHex" label="Colour" placeholder="#E8E2D6" maxLength={7} autoComplete="off" />
              <div className="grid gap-1.5">
                <label htmlFor={pickerId} className="flex min-h-6 items-center text-sm font-medium">
                  Pick
                </label>
                <input
                  id={pickerId}
                  type="color"
                  value={validHex ?? "#e8e2d6"}
                  onChange={(e) => form.setValue("colourHex", e.target.value.toUpperCase(), { shouldDirty: true, shouldValidate: true })}
                  className="h-11 w-14 cursor-pointer rounded-md border border-input bg-card p-1"
                />
              </div>
            </div>
          </div>
          <TextField<FinishInput> name="imageUrl" label="Or a Picture Link" hint="A picture on the supplier's site, used when no photo is uploaded" type="url" inputMode="url" placeholder="https://" maxLength={1000} autoComplete="off" />
        </fieldset>

        <SelectField<FinishInput> name="supplierId" label="Supplier" placeholder="No supplier" allowEmpty options={suppliers.map((s) => ({ value: s.id, label: s.name }))} />
        <TextField<FinishInput> name="tags" label="Tags" hint="Separate with commas, like warm, bathroom, low sheen" maxLength={300} autoComplete="off" />
        <TextAreaField<FinishInput> name="notes" label="Notes" rows={3} />
        <FormError message={formError} />
        <div className="flex flex-wrap gap-3 border-t border-border/70 pt-5">
          <Button type="submit" size="lg" disabled={form.formState.isSubmitting || uploading}>
            {form.formState.isSubmitting ? "Saving" : finishId ? "Save Finish" : "Add Finish"}
          </Button>
          <Button type="button" size="lg" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
    </FormPage>
  );
}
