"use client";

import { upload } from "@vercel/blob/client";
import { FileUp, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { registerPlanUpload } from "@/app/(app)/projects/plan-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { planNameFromFile } from "@/lib/plans/naming";
import { cn } from "@/lib/utils";
import { canvasToPng, MAX_PREVIEW_PAGES, openPdf, type OpenPdf } from "./pdf-pages";

const types = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 25 * 1024 * 1024;
const failure = "That did not work. Check your connection and try again.";
// The chosen page of a PDF is sent as a picture this many pixels wide: sharp enough to read every label.
const PAGE_WIDTH = 2400;

export function checkPlanFile(file: { type: string; size: number }): string | null {
  if (!types.includes(file.type)) return "Upload a PDF, JPG, PNG or WebP";
  if (file.size > MAX_BYTES) return "That file is larger than 25 MB. Try a smaller export";
  if (file.size === 0) return "That file is empty";
  return null;
}

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

type Preview = { kind: "image"; url: string } | { kind: "pdf"; pages: number; thumbs: string[]; page: string | null } | { kind: "pdf-plain"; url: string } | null;

/**
 * Upload a Plan: a large drop zone, a preview of the picture or the PDF before anything is sent, a page picker for a
 * PDF with several pages, and a plan name worked out from the file. The chosen PDF page is sent as a sharp picture,
 * so the plan can be shown under the redrawn one when checking it.
 */
export function PlanUpload({ projectId }: { projectId: string }) {
  const router = useRouter();
  const nameId = useId();
  const fileId = useId();
  const input = useRef<HTMLInputElement>(null);
  const pdf = useRef<OpenPdf | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview>(null);
  const [page, setPage] = useState(1);
  const [name, setName] = useState("");
  const [named, setNamed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ label: string; share: number } | null>(null);

  // Each new file gets a number, so a slow PDF from an earlier choice cannot overwrite the preview of a later one.
  const attempt = useRef(0);
  const objectUrl = useRef<string | null>(null);
  const forget = () => {
    pdf.current?.close();
    pdf.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
  };

  // Shows the chosen picture, or opens a chosen PDF and draws a small picture of each page.
  function previewOf(chosen: File | null) {
    const mine = ++attempt.current;
    forget();
    if (!chosen || checkPlanFile(chosen)) return setPreview(null);
    if (chosen.type !== "application/pdf") {
      objectUrl.current = URL.createObjectURL(chosen);
      return setPreview({ kind: "image", url: objectUrl.current });
    }
    setPreview({ kind: "pdf", pages: 0, thumbs: [], page: null });
    openPdf(chosen)
      .then(async (doc) => {
        if (mine !== attempt.current) return doc.close();
        pdf.current = doc;
        const thumbs: string[] = [];
        for (let n = 1; n <= Math.min(doc.pages, MAX_PREVIEW_PAGES); n++) {
          thumbs.push((await doc.draw(n, 180)).toDataURL("image/png"));
          if (mine !== attempt.current) return;
          setPreview({ kind: "pdf", pages: doc.pages, thumbs: [...thumbs], page: null });
        }
      })
      .catch(() => {
        // The browser could not read it here, so the whole PDF is shown and sent as it is.
        if (mine !== attempt.current) return;
        objectUrl.current = URL.createObjectURL(chosen);
        setPreview({ kind: "pdf-plain", url: objectUrl.current });
      });
  }

  // The chosen page, larger.
  const pageCount = preview?.kind === "pdf" ? preview.pages : 0;
  useEffect(() => {
    let cancelled = false;
    const doc = pdf.current;
    if (!doc || !pageCount) return;
    doc
      .draw(page, 1100)
      .then((canvas) => {
        if (!cancelled) setPreview((p) => (p?.kind === "pdf" ? { ...p, page: canvas.toDataURL("image/png") } : p));
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [page, pageCount]);

  useEffect(
    () => () => {
      pdf.current?.close();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  function choose(chosen: File | null) {
    setFormError(null);
    setFile(chosen);
    setPage(1);
    previewOf(chosen);
    const problem = chosen ? checkPlanFile(chosen) : null;
    setFileError(problem);
    if (chosen && !problem && !named) {
      setName(planNameFromFile(chosen.name));
      setNameError(null);
    }
  }

  function pickPage(n: number) {
    setPage(n);
    if (file && !named) setName(planNameFromFile(file.name, pageCount > 1 ? n : undefined));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    const nameProblem = trimmed.length < 2 ? "Give the plan a name, like Ground Floor" : null;
    const fileProblem = file ? checkPlanFile(file) : "Choose a plan to upload";
    setNameError(nameProblem);
    setFileError(fileProblem);
    if (nameProblem || fileProblem || !file) return;
    try {
      let body: Blob = file;
      let contentType = file.type;
      let extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
      if (pdf.current && file.type === "application/pdf") {
        setProgress({ label: `Preparing page ${page}`, share: 0 });
        const png = await canvasToPng(await pdf.current.draw(page, PAGE_WIDTH)).catch(() => null);
        if (png && png.size > 0 && png.size <= MAX_BYTES) {
          body = png;
          contentType = "image/png";
          extension = "png";
        }
      }
      setProgress({ label: "Uploading", share: 0 });
      const target = await getUploadPrefix(projectId);
      if (!target.ok) return setFormError(target.formError);
      const blob = await upload(`${target.uploadPrefix}plans/plan.${extension}`, body, {
        access: "private",
        handleUploadUrl: "/api/uploads",
        clientPayload: `${projectId}|plan`,
        contentType,
        onUploadProgress: ({ percentage }) => setProgress({ label: `Uploading ${Math.round(percentage)}%`, share: percentage / 100 }),
      });
      setProgress({ label: "Starting to Read", share: 1 });
      const result = await registerPlanUpload({ projectId, name: trimmed, pathname: blob.pathname });
      if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the plan name and try again.");
      router.push(`/projects/${projectId}/plans/${result.planId}`);
      router.refresh();
    } catch {
      setFormError(failure);
    } finally {
      setProgress(null);
    }
  }

  const busy = progress !== null;
  const shown = preview?.kind === "image" ? preview.url : preview?.kind === "pdf" ? (preview.page ?? preview.thumbs[page - 1] ?? null) : null;

  return (
    <form onSubmit={submit} noValidate aria-label="Upload a floor plan" className="grid gap-4" data-guide="plans.upload">
      <input
        ref={input}
        id={fileId}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-invalid={fileError ? true : undefined}
        aria-describedby={`${fileId}-msg`}
        onChange={(e) => choose(e.target.files?.[0] ?? null)}
      />
      {!file || fileError ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            choose(e.dataTransfer.files?.[0] ?? null);
          }}
          className={cn(
            "relative grid min-h-60 place-items-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
            dragging ? "border-foreground bg-foreground/[0.04]" : fileError ? "border-destructive/60 bg-destructive/[0.03]" : "border-foreground/20 bg-background/50 hover:border-foreground/40",
          )}
        >
          <div className="grid justify-items-center gap-3">
            <span aria-hidden className="flex size-14 items-center justify-center rounded-2xl bg-foreground text-background shadow-[var(--shadow-soft)]">
              <FileUp className="size-6" strokeWidth={1.6} />
            </span>
            <p className="font-heading text-xl leading-tight sm:text-2xl">{dragging ? "Let Go to Add the Plan" : "Drop the Floor Plan Here"}</p>
            <p className="max-w-sm text-sm text-muted-foreground">A PDF from the builder or agent, or a clear photo of the plan. You will see it before anything is sent.</p>
            <div className="mt-1 flex items-center gap-2">
              <Button type="button" variant="outline" className="h-11 bg-card px-5" onClick={() => input.current?.click()}>
                Choose a File
              </Button>
              <Label htmlFor={fileId} className="sr-only">
                Plan File
              </Label>
              <HelpTip tip="plan.upload" />
            </div>
            <p id={`${fileId}-msg`} role={fileError ? "alert" : undefined} className={fileError ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
              {fileError ?? "PDF, JPG, PNG or WebP, up to 25 MB. One level per plan works best"}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <figure className="relative grid min-h-64 place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-foreground/10">
            {preview?.kind === "pdf-plain" ? (
              <object data={`${preview.url}#toolbar=0&view=Fit`} type="application/pdf" aria-label="Preview of the PDF" className="h-[26rem] w-full" />
            ) : shown ? (
              // eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser from the chosen file
              <img src={shown} alt={pageCount > 1 ? `Page ${page} of the plan` : "Preview of the plan"} className="max-h-[26rem] w-full object-contain p-3" />
            ) : (
              <p role="status" className="animate-pulse text-sm text-[#5f574e] motion-reduce:animate-none">
                Opening the PDF
              </p>
            )}
            <figcaption className="absolute bottom-2 left-2 rounded-md bg-[#1c1a18]/80 px-2 py-0.5 text-xs text-white">{pageCount > 1 ? `Page ${page} of ${pageCount}` : "Preview"}</figcaption>
          </figure>
          <div className="grid content-start gap-3">
            <div className="rounded-xl bg-background/70 p-3 ring-1 ring-foreground/[0.08]">
              <p className="truncate text-sm font-medium" title={file.name}>
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {file.type === "application/pdf" ? "PDF" : file.type.replace("image/", "").toUpperCase()}, {sizeText(file.size)}
              </p>
              <button type="button" className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-sm underline underline-offset-4" onClick={() => input.current?.click()} disabled={busy}>
                <RefreshCw aria-hidden className="size-3.5" /> Choose Another File
              </button>
            </div>
            {pageCount > 1 ? (
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Choose the Page With the Plan</legend>
                <div className="grid grid-cols-3 gap-2">
                  {(preview?.kind === "pdf" ? preview.thumbs : []).map((thumb, i) => (
                    <button
                      key={`page-${i + 1}`}
                      type="button"
                      aria-pressed={page === i + 1}
                      aria-label={`Page ${i + 1}`}
                      onClick={() => pickPage(i + 1)}
                      className={cn("overflow-hidden rounded-lg bg-white ring-1 transition", page === i + 1 ? "ring-2 ring-foreground" : "ring-foreground/15 hover:ring-foreground/40")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser from the chosen file */}
                      <img src={thumb} alt="" className="aspect-[3/4] w-full object-contain" />
                      <span className="block bg-muted/60 py-0.5 text-[11px] text-foreground">{i + 1}</span>
                    </button>
                  ))}
                </div>
                {pageCount > MAX_PREVIEW_PAGES ? <p className="text-xs text-muted-foreground">The first {MAX_PREVIEW_PAGES} pages are shown.</p> : null}
              </fieldset>
            ) : null}
          </div>
        </div>
      )}

      <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,20rem)_auto] sm:items-start">
        <div className="grid gap-1">
          <Label htmlFor={nameId}>Plan Name</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={80}
            placeholder="For example, Ground Floor"
            className="bg-card"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={`${nameId}-msg`}
            onChange={(e) => {
              setName(e.target.value);
              setNamed(true);
            }}
          />
          <p id={`${nameId}-msg`} role={nameError ? "alert" : undefined} className={nameError ? "min-h-5 text-[13px] font-medium text-destructive" : "min-h-5 text-[13px] text-muted-foreground"}>
            {nameError ?? (file && !named && name ? "Named from the file. Change it if you like." : "")}
          </p>
        </div>
        <div className="grid gap-1.5 sm:pt-6">
          <Button type="submit" disabled={busy} className="h-11 px-6 text-[15px]">
            {progress?.label ?? "Upload and Read Plan"}
          </Button>
          {progress ? (
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-foreground transition-[width] duration-300" style={{ width: `${Math.max(6, progress.share * 100)}%` }} />
            </div>
          ) : null}
        </div>
      </div>
      <FormError message={formError} />
    </form>
  );
}
