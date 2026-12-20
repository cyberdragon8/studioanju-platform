"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { upload } from "@vercel/blob/client";
import { House, Link2, PenLine, Pin, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { addBoard, generateConcepts, previewLink, registerImageUpload, saveLinkImages } from "@/app/(app)/projects/inspiration-actions";
import { applyServerErrors, FormError, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { ListingImport } from "@/components/listings/listing-import";
import type { ImportLead } from "@/lib/listings/one-click";
import { MethodTiles, type MethodTile } from "@/components/projects/workspace/method-tiles";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { checkImageUpload } from "@/lib/inspiration/image-type";
import { cn } from "@/lib/utils";
import { boardSchema, conceptSchema, linkSchema, type BoardInput, type ConceptInput, type LinkInput } from "@/lib/validation/inspiration";
import { previewImageSrc } from "@/lib/catalogue/picture-address";

type Room = { id: string; name: string };
type Props = { projectId: string; rooms: Room[]; roomId: string };
type PanelProps = Props & { listings?: boolean; domain?: boolean; lead?: ImportLead };
type Result = { ok: true } | { ok: false; fieldErrors: Record<string, string[] | undefined> } | { ok: false; formError: string };

const failure = "That did not work. Check your connection and try again.";
const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";

function RoomSelect({ id, rooms, value, onChange }: { id: string; rooms: Room[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1">
      <div className="flex min-h-6 items-center gap-1.5">
        <Label htmlFor={id}>For</Label>
        <HelpTip tip="inspiration.room" />
      </div>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">Whole Project</option>
        {rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function LinkTab({ projectId, rooms, roomId, onDone }: Props & { onDone: () => void }) {
  const roomField = useId();
  const [room, setRoom] = useState(roomId);
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ pageUrl: string; title: string; images: string[] } | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const form = useForm<LinkInput>({ resolver: zodResolver(linkSchema), mode: "onTouched", defaultValues: { url: "" } });

  const find = form.handleSubmit(async (values) => {
    setFormError(null);
    setPreview(null);
    const result = await previewLink(projectId, values).catch(() => null);
    if (!result) return setFormError(failure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<LinkInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    setPreview(result);
    setChosen(result.images.slice(0, 1));
  });

  async function save() {
    if (!preview) return;
    if (!chosen.length) return setFormError("Choose at least one image to save");
    setSaving(true);
    setFormError(null);
    const result = await saveLinkImages(projectId, { pageUrl: preview.pageUrl, title: preview.title, roomId: room, images: chosen }).catch(() => null);
    setSaving(false);
    if (!result) return setFormError(failure);
    if (!result.ok) return setFormError("formError" in result ? result.formError : "Choose between 1 and 8 images.");
    toast.success(result.saved === 1 ? "1 image saved" : `${result.saved} images saved`, { description: result.skipped ? `${result.skipped} could not be downloaded from that site.` : undefined });
    setPreview(null);
    form.reset();
    onDone();
  }

  return (
    <div className="grid gap-3">
      <FormProvider {...form}>
        {/* The button sits right beside the field, the same height, with the hint under the field. The label row
            above the field is 24px high (min-h-6), so the button is moved down by the same. */}
        <form onSubmit={find} noValidate aria-label="Add from a link" className="grid gap-x-2 sm:grid-cols-[minmax(0,34rem)_auto] sm:items-start sm:justify-start">
          <TextField<LinkInput> name="url" label="Web Page Link" tip="inspiration.link" size="lg" type="url" inputMode="url" placeholder="https://" autoComplete="off" hint="A shop, blog or magazine page with pictures" />
          <Button type="submit" disabled={form.formState.isSubmitting} className="h-10 justify-self-start sm:mt-6 pointer-coarse:h-11">
            {form.formState.isSubmitting ? "Looking" : "Find Images"}
          </Button>
        </form>
      </FormProvider>

      {preview ? (
        <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">{preview.title ? `From "${preview.title}". ` : ""}Tick the images to save, up to 8.</p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {preview.images.map((src, i) => {
              const on = chosen.includes(src);
              return (
                <li key={src}>
                  <label className={cn("relative block cursor-pointer overflow-hidden rounded-xl ring-2 ring-offset-2 ring-offset-card transition-shadow", on ? "ring-foreground" : "ring-transparent hover:ring-foreground/20")}>
                    <input
                      type="checkbox"
                      className="absolute left-2.5 top-2.5 size-5 accent-[var(--foreground)]"
                      checked={on}
                      aria-label={`Save image ${i + 1}`}
                      onChange={() => setChosen((c) => (on ? c.filter((x) => x !== src) : c.length < 8 ? [...c, src] : c))}
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element -- an image on another site, fetched by the platform for the preview */}
                    <img src={previewImageSrc(src) ?? ""} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_auto] sm:items-end">
            <RoomSelect id={roomField} rooms={rooms} value={room} onChange={setRoom} />
            <div>
              <Button type="button" onClick={save} disabled={saving}>
                {saving ? "Saving" : chosen.length === 1 ? "Save 1 Image" : `Save ${chosen.length} Images`}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <FormError message={formError} />
    </div>
  );
}

function UploadTab({ projectId, rooms, roomId, onDone }: Props & { onDone: () => void }) {
  const fileField = useId();
  const kindField = useId();
  const roomField = useId();
  const [room, setRoom] = useState(roomId);
  const [kind, setKind] = useState<"upload" | "photo">("upload");
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!files.length) return setFileError("Choose one or more images to upload");
    if (fileError) return;
    try {
      setProgress("Preparing");
      const target = await getUploadPrefix(projectId);
      if (!target.ok) return setFormError(target.formError);
      let saved = 0;
      for (const [i, file] of files.entries()) {
        setProgress(`Uploading ${i + 1} of ${files.length}`);
        const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "img";
        const blob = await upload(`${target.uploadPrefix}inspiration/upload.${extension}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|image`, contentType: file.type });
        const result = await registerImageUpload({ projectId, pathname: blob.pathname, kind, roomId: room, title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) });
        if (result.ok) saved++;
        else setFormError(result.formError);
      }
      if (saved) {
        toast.success(saved === 1 ? "1 image uploaded" : `${saved} images uploaded`);
        setFiles([]);
        setInputKey((k) => k + 1);
        onDone();
      }
    } catch {
      setFormError(failure);
    } finally {
      setProgress(null);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Upload images" className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor={fileField}>Images</Label>
        <input
          key={inputKey}
          id={fileField}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={`${fileField}-msg`}
          className="block w-full rounded-xl border border-dashed border-foreground/20 bg-background/60 p-3 text-sm text-muted-foreground transition-colors file:mr-4 file:h-9 file:rounded-md file:border-0 file:bg-primary file:px-5 file:text-sm file:font-medium file:text-primary-foreground hover:border-foreground/40 aria-invalid:border-destructive"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            setFiles(chosen);
            setFileError(chosen.length > 10 ? "Upload up to 10 images at a time" : (chosen.map(checkImageUpload).find(Boolean) ?? null));
          }}
        />
        <p id={`${fileField}-msg`} role={fileError ? "alert" : undefined} className={fileError ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
          {fileError ?? "JPG, PNG, WebP or GIF, up to 15 MB each, 10 at a time"}
        </p>
      </div>
      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <div className="flex min-h-6 items-center gap-1.5">
            <Label htmlFor={kindField}>These Are</Label>
            <HelpTip tip="inspiration.photo" />
          </div>
          <select id={kindField} value={kind} onChange={(e) => setKind(e.target.value as "upload" | "photo")} className={selectClass}>
            <option value="upload">Inspiration Images</option>
            <option value="photo">Photos of the Room as It Is Now</option>
          </select>
        </div>
        <RoomSelect id={roomField} rooms={rooms} value={room} onChange={setRoom} />
      </div>
      <FormError message={formError} />
      <div>
        <Button type="submit" disabled={progress !== null}>
          {progress ?? "Upload"}
        </Button>
      </div>
    </form>
  );
}

function BoardTab({ projectId, rooms, roomId, onDone }: Props & { onDone: () => void }) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<BoardInput>({ resolver: zodResolver(boardSchema), mode: "onTouched", defaultValues: { url: "", roomId } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await addBoard(projectId, values).catch(() => null);
    if (!result) return setFormError(failure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<BoardInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    if (result.warning) toast.warning("Board linked, but no pins were imported", { description: result.warning });
    else toast.success(result.added === 1 ? "Board linked and 1 pin imported" : `Board linked and ${result.added} pins imported`);
    form.reset({ url: "", roomId: values.roomId });
    onDone();
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Link a Pinterest board" className="grid gap-1">
        <TextField<BoardInput> name="url" label="Pinterest Board Link" tip="inspiration.pinterest" type="url" inputMode="url" placeholder="https://www.pinterest.com.au/name/board-name/" autoComplete="off" hint="The board must be public. New pins are brought in every night" />
        <div className="max-w-64">
          <SelectField<BoardInput> name="roomId" label="For" placeholder="Whole Project" allowEmpty options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
        </div>
        <FormError message={formError} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Importing Pins" : "Link Board"}
          </Button>
          {form.formState.isSubmitting ? (
            <p role="status" className="text-sm text-muted-foreground">
              This can take up to a minute.
            </p>
          ) : null}
        </div>
      </form>
    </FormProvider>
  );
}

function DescribeTab({ projectId, rooms, roomId, onDone }: Props & { onDone: () => void }) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ConceptInput>({ resolver: zodResolver(conceptSchema), mode: "onTouched", defaultValues: { prompt: "", roomId, count: "2" } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = (await generateConcepts(projectId, values).catch(() => null)) as (Result & { count?: number }) | null;
    if (!result) return setFormError(failure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<ConceptInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success(result.count === 1 ? "1 concept image made" : `${result.count} concept images made`);
    form.reset({ prompt: "", roomId: values.roomId, count: values.count });
    onDone();
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Describe a look" className="grid gap-1">
        <TextAreaField<ConceptInput> name="prompt" label="Describe the Look" tip="inspiration.describe" rows={3} className="min-h-20" hint="The saved style profile is added automatically" />
        <div className="grid max-w-md gap-3 sm:grid-cols-2">
          <SelectField<ConceptInput> name="roomId" label="For" placeholder="Whole Project" allowEmpty options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
          <SelectField<ConceptInput> name="count" label="How Many" placeholder="Choose" options={[{ value: "1", label: "1 Image" }, { value: "2", label: "2 Images" }, { value: "3", label: "3 Images" }]} />
        </div>
        <FormError message={formError} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Making Images" : "Make Concept Images"}
          </Button>
          {form.formState.isSubmitting ? (
            <p role="status" className="text-sm text-muted-foreground">
              This can take up to a minute.
            </p>
          ) : null}
        </div>
      </form>
    </FormProvider>
  );
}

type Method = "link" | "upload" | "pinterest" | "describe" | "listing";
const tabs: MethodTile<Method>[] = [
  { id: "link", title: "From a Link", line: "Paste a web page and pick its pictures.", icon: Link2 },
  { id: "upload", title: "Upload Photos", line: "Add pictures from your computer or phone.", icon: Upload },
  { id: "pinterest", title: "Pinterest Board", line: "Bring in every pin from a public board.", icon: Pin },
  { id: "describe", title: "Describe a Look", line: "Write a few words and get concept images.", icon: PenLine },
  { id: "listing", title: "Property Listing", line: "Photos and plans of the client's home for sale.", icon: House },
];

export function AddInspiration({ listings, domain, lead, ...props }: PanelProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Method>("link");
  const onDone = () => router.refresh();
  // The listing tile shows only once Site Photos is switched on.
  const shown = listings ? tabs : tabs.filter((t) => t.id !== "listing");

  return (
    <div className="max-w-4xl">
      <MethodTiles label="Ways to add inspiration" tiles={shown} value={tab} onChange={setTab} className="mb-5" />
      <div role="tabpanel" aria-label={shown.find((t) => t.id === tab)?.title} className="max-w-3xl">
        {tab === "link" ? <LinkTab {...props} onDone={onDone} /> : null}
        {tab === "upload" ? <UploadTab {...props} onDone={onDone} /> : null}
        {tab === "pinterest" ? <BoardTab {...props} onDone={onDone} /> : null}
        {tab === "describe" ? <DescribeTab {...props} onDone={onDone} /> : null}
        {tab === "listing" && listings ? (
          <ListingImport
            projectId={props.projectId}
            rooms={props.rooms}
            domain={domain}
            lead={lead}
            start={<p className="text-sm text-muted-foreground">Listing photos are photos of the client&apos;s own home. They go to Site Photos, sorted by room. Tick Use as Inspiration on any the client liked.</p>}
          />
        ) : null}
      </div>
    </div>
  );
}
