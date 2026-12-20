"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { SaveBar } from "@/components/settings/kit";
import { applyServerErrors, TextField } from "@/components/form/field";
import { FormPage } from "@/components/form/form-page";
import { brandingSchema, type BrandingInput } from "@/lib/validation/branding";
import { saveBranding } from "./actions";

const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

/**
 * The studio's two colours, side by side with a swatch each, and a live preview of a proposal header and an email
 * header that changes as they are typed. The logos in the preview are the ones already uploaded.
 */
export function BrandingForm({ initial, studioName, logoUrl }: { initial: BrandingInput; studioName: string; logoUrl: string | null }) {
  const form = useForm<BrandingInput>({ resolver: zodResolver(brandingSchema), mode: "onChange", defaultValues: initial });
  const [primary, accent] = useWatch({ control: form.control, name: ["primaryColor", "accentColor"] });
  const { isValid } = form.formState;
  const ink = isHex(primary) ? primary : initial.primaryColor;
  const highlight = isHex(accent) ? accent : initial.accentColor;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await saveBranding(values);
    if (!result.ok) {
      applyServerErrors<BrandingInput>(form.setError, result.fieldErrors);
      return;
    }
    form.reset(values);
    toast.success("Branding saved");
  });

  const swatch = (value: string) => <span aria-hidden className="size-9 shrink-0 rounded-md ring-1 ring-foreground/15" style={{ backgroundColor: isHex(value) ? value : "transparent" }} />;

  return (
    <FormPage form={form} onSubmit={onSubmit} label="Branding" embedded bodyClassName="grid gap-0">
      <div className="grid min-w-0 gap-1">
        <div className="grid gap-x-4 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <div className="pt-7">{swatch(primary)}</div>
            <div className="min-w-0 flex-1">
              <TextField<BrandingInput> name="primaryColor" label="Primary Colour" tip="branding.primaryColor" size="sm" placeholder="#1a1714" maxLength={7} autoComplete="off" spellCheck={false} />
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="pt-7">{swatch(accent)}</div>
            <div className="min-w-0 flex-1">
              <TextField<BrandingInput> name="accentColor" label="Accent Colour" tip="branding.accentColor" size="sm" placeholder="#c4453f" maxLength={7} autoComplete="off" spellCheck={false} />
            </div>
          </div>
        </div>
        <p className="text-[13px] text-muted-foreground">Six digit codes starting with #. Primary for headings and buttons, accent for small details.</p>
      </div>

      <section aria-label="Preview" className="grid min-w-0 gap-3 border-t border-border/70 pt-5 pb-5 mt-4 sm:grid-cols-2">
        <p className="text-xs font-medium text-muted-foreground sm:col-span-2">Live Preview</p>
        <div className="overflow-hidden rounded-xl bg-white text-neutral-900 ring-1 ring-foreground/[0.08]">
          <div className="flex items-center justify-between gap-4 border-b px-5 py-4" style={{ borderColor: highlight }}>
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- studio logo, may be an uploaded file
              <img src={logoUrl} alt="" className="max-h-8 max-w-36 object-contain" />
            ) : (
              <span className="font-semibold text-base" style={{ color: ink }}>
                {studioName}
              </span>
            )}
            <span className="text-xs text-neutral-600">Proposal</span>
          </div>
          <div className="px-5 py-5">
            <p className="font-semibold text-lg leading-tight" style={{ color: ink }}>
              Interior Design Proposal
            </p>
            <p className="mt-1 text-sm" style={{ color: highlight }}>
              Prepared for the Harbour Residence
            </p>
            <span className="mt-4 inline-block rounded-md px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: ink }}>
              Review and Sign
            </span>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl bg-white text-neutral-900 ring-1 ring-foreground/[0.08]">
          <div className="flex items-center gap-3 px-5 py-3" style={{ backgroundColor: ink }}>
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- studio logo, may be an uploaded file
              <img src={logoUrl} alt="" className="max-h-6 max-w-28 rounded-sm bg-white object-contain p-0.5" />
            ) : (
              <span className="text-sm font-medium text-white">{studioName}</span>
            )}
          </div>
          <div className="grid gap-1 px-5 py-4 text-sm">
            <p className="font-medium">Your presentation is ready</p>
            <p className="text-neutral-600">Have a look and tell us what you think.</p>
            <span className="mt-2 font-medium underline underline-offset-4" style={{ color: highlight }}>
              Open the Presentation
            </span>
          </div>
        </div>
      </section>
      <SaveBar label="Save Branding" valid={isValid} />
    </FormPage>
  );
}
