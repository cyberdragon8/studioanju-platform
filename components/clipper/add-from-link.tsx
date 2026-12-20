"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { readLink, saveLink } from "@/app/(app)/catalogue/add-from-link/actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { clipSchema, linkSchema, MAX_CLIP_IMAGES, type ClipInput, type LinkInput } from "@/lib/validation/clipper";
import { previewImageSrc } from "@/lib/catalogue/picture-address";

type Found = Extract<Awaited<ReturnType<typeof readLink>>, { ok: true }>;
export type SlotTarget = { projectId: string; slotId: string; itemName: string; roomName: string; projectName: string };

const methodText = { page_data: "Read from the page's own product data.", preview_tags: "Read from the page's preview details, so check each field.", ai: "Read from the page's wording by AI, so check each field." } as const;
const quiet = "text-sm underline underline-offset-4";

export function AddFromLink({ suppliers, slot, initialUrl }: { suppliers: { id: string; name: string }[]; slot: SlotTarget | null; initialUrl: string }) {
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const form = useForm<LinkInput>({ resolver: zodResolver(linkSchema), mode: "onTouched", defaultValues: { url: initialUrl } });
  const manualHref = "/catalogue/new";

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const result = await readLink(values).catch(() => null);
    if (!result) return setError({ message: "That page could not be read. Check your connection and try again.", blocked: false });
    if (!result.ok) {
      if ("fieldErrors" in result) return applyServerErrors<LinkInput>(form.setError, result.fieldErrors);
      return setError({ message: result.formError, blocked: result.blocked });
    }
    setFound(result);
  });

  if (found) return <Review found={found} suppliers={suppliers} slot={slot} onBack={() => setFound(null)} />;

  return (
    <Panel className="rise max-w-3xl" title="Paste the Product's Link" description="Studio Anju opens that one page, reads the product and shows you what it found. Nothing is saved until you have checked it.">
      <FormProvider {...form}>
        <form onSubmit={onSubmit} noValidate aria-label="Product link" data-guide="catalogue.add-link" className="grid gap-2">
          <TextField<LinkInput> name="url" label="Product Page Link" type="url" inputMode="url" placeholder="https://" autoComplete="off" autoFocus />
          {error ? (
            <div role="alert" className="rounded-xl bg-destructive/10 px-5 py-4 text-sm text-destructive">
              <p className="font-medium">{error.blocked ? "The Site Did Not Allow It" : "That Did Not Work"}</p>
              <p className="mt-1">{error.message}</p>
              <p className="mt-3">
                <Link href={manualHref} className="font-medium underline underline-offset-4">
                  Enter the Product by Hand
                </Link>
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-5 pt-2">
            <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Reading the Page" : "Read the Page"}
            </Button>
            <Link href={manualHref} className={quiet}>
              Enter by Hand Instead
            </Link>
          </div>
          {slot ? (
            <p className="pt-3 text-sm text-muted-foreground">
              The product can also be added as an option for {slot.itemName} in {slot.roomName}, {slot.projectName}.
            </p>
          ) : null}
        </form>
      </FormProvider>
    </Panel>
  );
}

function Review({ found, suppliers, slot, onBack }: { found: Found; suppliers: { id: string; name: string }[]; slot: SlotTarget | null; onBack: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Pictures are ticked in the order they will be saved. The first ticked picture is the main one.
  const [picked, setPicked] = useState<string[]>(found.images.slice(0, MAX_CLIP_IMAGES));
  const [files, setFiles] = useState<string[]>(found.documents.map((d) => d.url));
  const [addToItem, setAddToItem] = useState(Boolean(slot));
  const form = useForm<ClipInput>({
    resolver: zodResolver(clipSchema),
    mode: "onTouched",
    defaultValues: { ...found.fields, url: found.url, supplierId: found.supplierId, newSupplierName: found.supplierId ? "" : found.suggestedSupplierName, trade: "", finish: "", leadTime: "", images: [], documents: [], projectId: "", slotId: "" },
  });
  const supplierId = useWatch({ control: form.control, name: "supplierId" });
  const { isSubmitting } = form.formState;

  const toggle = (url: string) => setPicked((list) => (list.includes(url) ? list.filter((u) => u !== url) : [...list, url]));
  const makeMain = (url: string) => setPicked((list) => [url, ...list.filter((u) => u !== url)]);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const payload: ClipInput = { ...values, images: picked, documents: found.documents.filter((d) => files.includes(d.url)), projectId: slot && addToItem ? slot.projectId : "", slotId: slot && addToItem ? slot.slotId : "" };
    const result = await saveLink(payload).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<ClipInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success(result.created ? (result.addedToItem ? `Added to the catalogue and to ${result.itemName}` : "Added to the catalogue") : result.addedToItem ? `Already in the catalogue. Added to ${result.itemName}` : "Already in the catalogue. Nothing was changed");
    router.push(slot && result.addedToItem ? `/projects/${slot.projectId}/schedule` : `/catalogue/${result.productId}`);
    router.refresh();
  });

  return (
    <div className="grid max-w-5xl gap-6">
      {found.existing ? (
        <p role="status" className="rise rounded-2xl bg-card px-6 py-4 text-sm ring-1 ring-foreground/[0.08]">
          This link is already in your catalogue as{" "}
          <Link href={`/catalogue/${found.existing.id}`} className="font-medium underline underline-offset-4">
            {found.existing.name}
          </Link>
          . Saving will not change it{slot ? ", but it can still be added to the project item" : ""}. To update its price, open it and choose Refresh From the Supplier Page.
        </p>
      ) : null}

      <Panel className="rise" title="Check What Was Found" description={`${methodText[found.method]} Change anything that is wrong, then save.`}>
        <FormProvider {...form}>
          <div className="@container">
            <form onSubmit={onSubmit} noValidate aria-label="Review product" className="grid gap-4">
              <fieldset className="grid gap-3">
                <legend className="mb-2 text-sm font-medium">Pictures to Keep</legend>
                {found.images.length ? (
                  <>
                    <ul aria-label="Pictures found on the page" className="grid grid-cols-2 gap-3 @md:grid-cols-3 @2xl:grid-cols-6">
                      {found.images.map((url, i) => {
                        const on = picked.includes(url);
                        const main = picked[0] === url;
                        return (
                          <li key={url} className={cn("relative rounded-xl bg-white p-2 ring-1 ring-foreground/[0.08]", on && "ring-2 ring-foreground")}>
                            <label className="block cursor-pointer">
                              {/* eslint-disable-next-line @next/next/no-img-element -- the supplier's picture, fetched by the platform for review before it is copied */}
                              <img src={previewImageSrc(url) ?? ""} alt={`Picture ${i + 1} from the page`} referrerPolicy="no-referrer" loading="lazy" className={cn("aspect-square w-full rounded-lg object-contain", !on && "opacity-40")} />
                              <span className="mt-2 flex items-center gap-2 text-sm text-neutral-900">
                                <input type="checkbox" className="size-4 accent-neutral-900" checked={on} onChange={() => toggle(url)} />
                                {main ? "Main Picture" : on ? "Keep" : "Leave Out"}
                              </span>
                            </label>
                            {on && !main ? (
                              <button type="button" className="mt-1 text-[13px] text-neutral-700 underline underline-offset-4" onClick={() => makeMain(url)} aria-label={`Make picture ${i + 1} the main picture`}>
                                Make Main
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                    <p className="text-[13px] text-muted-foreground">Ticked pictures are copied into your library when you save.</p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">No pictures were found on the page. You can add an image link on the product afterwards.</p>
                )}
              </fieldset>

              <div className="grid gap-x-6 gap-y-4 border-t border-border/70 pt-5 @lg:grid-cols-2">
                <SelectField<ClipInput> name="supplierId" label="Supplier" placeholder="Add a New Supplier" allowEmpty options={suppliers.map((s) => ({ value: s.id, label: s.name }))} hint={found.supplierId && supplierId === found.supplierId ? "Matched from the link's website" : undefined} />
                {supplierId ? <div className="hidden @lg:block" /> : <TextField<ClipInput> name="newSupplierName" label="New Supplier Name" maxLength={120} autoComplete="off" hint="Saved with the link's website" />}
              </div>
              <TextField<ClipInput> name="name" label="Product Name" maxLength={200} autoComplete="off" />
              <div className="grid gap-x-6 gap-y-4 @lg:grid-cols-2">
                <TextField<ClipInput> name="brand" label="Brand" tip="product.brand" maxLength={120} autoComplete="off" />
                <TextField<ClipInput> name="category" label="Category" tip="product.category" maxLength={120} placeholder="For example, Sofas" autoComplete="off" />
              </div>
              <div className="grid gap-x-6 gap-y-4 @xl:grid-cols-3">
                <TextField<ClipInput> name="sku" label="Product Code" maxLength={80} autoComplete="off" />
                <TextField<ClipInput> name="retail" label="Retail Price (AUD)" tip="product.retail" inputMode="decimal" autoComplete="off" hint={found.foreignPrice ? `The page shows ${found.foreignPrice}. Enter it in Australian dollars` : undefined} />
                <TextField<ClipInput> name="trade" label="Trade Price (AUD)" tip="product.trade" inputMode="decimal" autoComplete="off" hint="Leave empty to use the supplier's discount" />
              </div>
              <div className="grid gap-x-6 gap-y-4 @xl:grid-cols-3">
                <TextField<ClipInput> name="widthMm" label="Width (mm)" tip="product.size" inputMode="numeric" autoComplete="off" />
                <TextField<ClipInput> name="depthMm" label="Depth (mm)" inputMode="numeric" autoComplete="off" />
                <TextField<ClipInput> name="heightMm" label="Height (mm)" inputMode="numeric" autoComplete="off" />
              </div>
              <div className="grid gap-x-6 gap-y-4 @lg:grid-cols-2">
                <TextField<ClipInput> name="materials" label="Materials" maxLength={300} placeholder="For example, oak, linen" autoComplete="off" />
                <TextField<ClipInput> name="colour" label="Colour" maxLength={120} autoComplete="off" />
                <TextField<ClipInput> name="finish" label="Finish" maxLength={200} autoComplete="off" />
                <TextField<ClipInput> name="leadTime" label="Lead Time" maxLength={200} placeholder="For example, 8 to 10 weeks" autoComplete="off" />
              </div>
              <TextAreaField<ClipInput> name="description" label="Description" rows={4} />

              {found.documents.length ? (
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-medium">Specification Files to Attach</legend>
                  <ul className="grid gap-2">
                    {found.documents.map((d) => (
                      <li key={d.url}>
                        <label className="flex items-start gap-3 text-sm">
                          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={files.includes(d.url)} onChange={() => setFiles((list) => (list.includes(d.url) ? list.filter((u) => u !== d.url) : [...list, d.url]))} />
                          <span className="min-w-0">
                            <span className="block font-medium">{d.name}</span>
                            <span className="block truncate text-[13px] text-muted-foreground">{d.url}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              ) : null}

              <p className="break-all text-sm text-muted-foreground">
                Source link: <span className="text-foreground">{found.url}</span>
              </p>

              {slot ? (
                <label className="flex items-start gap-3 rounded-xl bg-background/70 px-5 py-4 text-sm ring-1 ring-foreground/[0.06]">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={addToItem} onChange={() => setAddToItem((v) => !v)} />
                  <span>
                    <span className="block font-medium">Also Add as an Option for {slot.itemName}</span>
                    <span className="block text-muted-foreground">
                      {slot.roomName}, {slot.projectName}
                    </span>
                  </span>
                </label>
              ) : null}

              <FormError message={formError} />
              <div className="flex flex-wrap items-center gap-5 border-t border-border/70 pt-6">
                <Button type="submit" size="lg" disabled={isSubmitting}>
                  {isSubmitting ? "Saving" : slot && addToItem ? "Save and Add to the Item" : "Save to the Catalogue"}
                </Button>
                <button type="button" className={quiet} onClick={onBack}>
                  Try Another Link
                </button>
              </div>
            </form>
          </div>
        </FormProvider>
      </Panel>
    </div>
  );
}
