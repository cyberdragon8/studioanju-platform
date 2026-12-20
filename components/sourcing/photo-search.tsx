"use client";

import { upload } from "@vercel/blob/client";
import { Camera } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { findSimilarToPhoto, refinePhotoSearch, type PhotoSource } from "@/app/(app)/catalogue/similar-actions";
import { registerImageUpload } from "@/app/(app)/projects/inspiration-actions";
import { Sheet } from "@/components/finishes/sheet";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import type { SimilarView } from "@/lib/sourcing/similar-view";
import { SimilarFilterFields, type SimilarFilterValues } from "./similar-filters";
import { SimilarResults, type SimilarTarget } from "./similar-results";

// Photos are made smaller in the browser before they are sent. The look of a piece does not need more than this.
const MAX_EDGE = 1024;

async function shrink(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  // A white ground, so a cut-out with a clear background does not turn black as a JPG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/jpeg", 0.85));
}

type Read = { vector: number[]; imageVector: number[] | null; source: PhotoSource; summary: string };

/**
 * Find Similar from a photo: choose, take or paste a picture and see the closest products from the studio's suppliers.
 * The photo is looked at once and is not kept, unless it is saved to a project's Inspiration.
 */
export function PhotoSearch({
  types,
  suppliers,
  target,
  inspiration,
  inline,
}: {
  types: { key: string; name: string }[];
  suppliers: { id: string; name: string }[];
  target?: SimilarTarget | null;
  /** When opened from a project, the photo can be kept as inspiration there. */
  inspiration?: { projectId: string; uploadPrefix: string } | null;
  /** Show the search on the page itself rather than behind a button. */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [results, setResults] = useState<SimilarView[] | null>(null);
  const [saved, setSaved] = useState(false);
  const photo = useRef<Blob | null>(null);
  const filterForm = useRef<HTMLFormElement>(null);
  const fileId = useId();

  const filterValues = (): SimilarFilterValues => (filterForm.current ? (Object.fromEntries(new FormData(filterForm.current)) as SimilarFilterValues) : {});

  const search = useCallback(async (file: Blob) => {
    setError(null);
    setBusy(true);
    setResults(null);
    setRead(null);
    setSaved(false);
    try {
      const small = await shrink(file);
      photo.current = small;
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(small);
      });
      const data = new FormData();
      data.set("photo", small, "photo.jpg");
      data.set("filter", JSON.stringify(filterValues()));
      const result = await findSimilarToPhoto(data);
      if (!result.ok) return setError(result.formError);
      setRead({ vector: result.vector, imageVector: result.imageVector, source: result.source, summary: result.summary });
      setResults(result.results);
    } catch {
      setError("That photo could not be read. Try a JPG or PNG.");
    } finally {
      setBusy(false);
    }
  }, []);

  // Pasting a picture anywhere on the page starts a search with it.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (!file) return;
      event.preventDefault();
      setOpen(true);
      void search(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [search]);

  async function refine(event: React.FormEvent) {
    event.preventDefault();
    if (!read) return;
    setBusy(true);
    const result = await refinePhotoSearch({ vector: read.vector, imageVector: read.imageVector, source: read.source, filter: filterValues() }).catch(() => null);
    setBusy(false);
    if (!result?.ok) return setError(result?.formError ?? genericFailure);
    setError(null);
    setResults(result.results);
  }

  async function keep() {
    if (!inspiration || !photo.current) return;
    setBusy(true);
    try {
      const blob = await upload(`${inspiration.uploadPrefix}inspiration/photo-search.jpg`, photo.current, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${inspiration.projectId}|image`, contentType: "image/jpeg" });
      const result = await registerImageUpload({ projectId: inspiration.projectId, pathname: blob.pathname, kind: "upload", roomId: "", title: "Photo Search" });
      if (!result.ok) return void toast.error(result.formError);
      setSaved(true);
      toast.success("Saved to the project's Inspiration");
    } catch {
      toast.error(genericFailure);
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <div className="grid gap-6">
      <div className="grid gap-3 rounded-2xl border border-dashed border-foreground/20 bg-background/60 p-5 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-5">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- a preview of the photo just chosen, held only in this browser
          <img src={preview} alt="The photo being matched" className="size-28 rounded-xl bg-white object-cover ring-1 ring-foreground/10" />
        ) : (
          <span aria-hidden className="flex size-28 items-center justify-center rounded-xl bg-card text-muted-foreground ring-1 ring-foreground/10">
            <Camera className="size-7" strokeWidth={1.5} />
          </span>
        )}
        <div className="grid gap-2">
          <label htmlFor={fileId} className="text-sm font-medium">
            Photo to Match
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            className="block w-full text-sm file:mr-3 file:h-11 file:cursor-pointer file:rounded-md file:border-0 file:bg-foreground file:px-5 file:text-sm file:font-medium file:text-background"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void search(file);
              e.target.value = "";
            }}
          />
          <p className="text-[13px] text-muted-foreground">Choose a photo, take one on a phone, or paste a picture you have copied. It is looked at once and not kept.</p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {busy && !results ? (
        <p role="status" className="text-sm text-muted-foreground">
          Looking at the photo
        </p>
      ) : null}

      {read ? (
        <>
          <p className="text-[15px] leading-relaxed">
            <span className="font-medium">What the photo shows.</span> {read.summary}
          </p>
          {inspiration ? (
            <div>
              <Button type="button" variant="outline" size="sm" className="pointer-coarse:h-11" disabled={busy || saved} onClick={keep}>
                {saved ? "Saved to Inspiration" : "Add as Inspiration"}
              </Button>
            </div>
          ) : null}
          <form ref={filterForm} onSubmit={refine} aria-label="Filter photo matches" className="grid gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.06]">
            <SimilarFilterFields values={{}} types={types} suppliers={suppliers} narrow={!inline} />
            <div>
              <Button type="submit" variant="outline" disabled={busy} className="pointer-coarse:h-11">
                {busy ? "Searching" : "Apply Filters"}
              </Button>
            </div>
          </form>
        </>
      ) : null}

      {results ? (
        results.length ? (
          <SimilarResults results={results} target={target} label="Products that match the photo" narrow={!inline} />
        ) : (
          <p className="text-muted-foreground">Nothing in the catalogue matches with those filters. Try removing a filter.</p>
        )
      ) : null}
    </div>
  );

  if (inline) return body;

  return (
    <>
      <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => setOpen(true)}>
        <Camera aria-hidden className="size-4" />
        Find Similar From a Photo
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} eyebrow="Find Similar" title="Match a Photo">
        {body}
      </Sheet>
    </>
  );
}
