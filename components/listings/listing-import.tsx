"use client";

import { upload } from "@vercel/blob/client";
import { FileText, ImageUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { discardListing, importListing, stageDomainListing, stageListingUpload, suggestListingItem } from "@/app/(app)/projects/listing-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { quiet, secondAction, textAction } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ListingItemTag, StagedListingItem } from "@/lib/db/schema/listings";
import { importSummaryText, listingLinkAdvice, MAX_LISTING_FILE_BYTES, MAX_LISTING_FILES, tagNames } from "@/lib/listings/tags";
import { cn } from "@/lib/utils";

export type StagedListing = { id: string; address: string | null; facts: string; items: StagedListingItem[] };
type Room = { id: string; name: string };
type Choice = { chosen: boolean; tag: ListingItemTag; roomId: string | null; inspiration: boolean };

const failure = "That did not work. Check your connection and try again.";
const accepted = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-[13px] pointer-coarse:h-11";

/** One line that says listing photos are only for the studio's design work. Shown wherever listing photos are handled. */
export function ListingPhotoNote({ className }: { className?: string }) {
  return <p className={cn(quiet, className)}>Listing photos are for your design work on this home only. Clients do not see them, and they are not added to presentations.</p>;
}

export function checkListingFile(file: { type: string; size: number }): string | null {
  if (!accepted.includes(file.type)) return "Use JPG, PNG or WebP photos, or a PDF floor plan";
  if (file.size > MAX_LISTING_FILE_BYTES) return "A file is larger than 25 MB. Try a smaller export";
  if (file.size === 0) return "A file is empty";
  return null;
}

const choiceFor = (item: StagedListingItem): Choice => ({ chosen: true, tag: item.tag, roomId: item.roomId, inspiration: false });

/**
 * A pasted listing link. A domain.com.au link is fetched through Domain's official API when the studio has a key.
 * Anything else is never fetched: one line points to the Web Clipper or an upload instead.
 */
function LinkStart({ projectId, domain, onStaged }: { projectId: string; domain: boolean; onStaged: (listing: StagedListing) => void }) {
  const id = useId();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [advice, setAdvice] = useState<"clipper_realestate" | "clipper_domain" | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAdvice(null);
    if (!url.trim()) return setError("Paste the listing link");
    const next = listingLinkAdvice(url, domain);
    if (next === "not_a_listing") return setError("Paste the link of one listing on realestate.com.au or domain.com.au");
    if (next !== "fetch") return setAdvice(next);
    setBusy(true);
    const result = await stageDomainListing(projectId, { url }).catch(() => null);
    setBusy(false);
    if (!result) return setError(failure);
    if (!result.ok) return setError("fieldErrors" in result ? (result.fieldErrors.url?.[0] ?? "Check the link and try again") : result.formError);
    if (result.skipped) toast.warning(result.skipped === 1 ? "1 file could not be downloaded" : `${result.skipped} files could not be downloaded`);
    onStaged(result.listing);
  }

  const message = error ?? (advice === "clipper_realestate" ? "realestate.com.au does not let other sites read its listings. Clip it with the Web Clipper while you view it, or upload the photos below." : advice === "clipper_domain" ? "Clip this listing with the Web Clipper while you view it, or upload the photos below." : "A realestate.com.au or domain.com.au listing");
  return (
    // The button sits right beside the field, the same height, with the hint under the field.
    <form onSubmit={submit} noValidate aria-label="Find a listing by its link" className="grid gap-x-2 sm:grid-cols-[minmax(0,34rem)_auto] sm:items-start sm:justify-start">
      <div className="grid min-w-0 content-start gap-0">
        <div className="flex min-h-6 items-center">
          <Label htmlFor={id}>Listing Link</Label>
        </div>
        <Input id={id} type="url" inputMode="url" placeholder="https://" autoComplete="off" maxLength={1000} value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={`${id}-msg`} className="h-10 bg-card text-[15px] md:text-[15px] pointer-coarse:h-11" />
        <p id={`${id}-msg`} role={error || advice ? "alert" : undefined} className={cn("pt-1 text-[13px] leading-4", error ? "font-medium text-destructive" : "text-muted-foreground")}>
          {message}
          {advice ? (
            <>
              {" "}
              <Link href="/catalogue/clipper" className="font-medium text-foreground underline underline-offset-4">
                Get the Web Clipper
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <Button type="submit" disabled={busy} className="mt-2 h-10 justify-self-start sm:mt-6 pointer-coarse:h-11">
        {busy ? "Fetching" : "Find Listing"}
      </Button>
    </form>
  );
}

/** The upload drop zone that starts a listing import. */
function UploadStart({ projectId, onStaged }: { projectId: string; onStaged: (listing: StagedListing) => void }) {
  const fileField = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const choose = (list: File[]) => {
    setFiles(list);
    setFormError(null);
    setFileError(list.length > MAX_LISTING_FILES ? `Upload up to ${MAX_LISTING_FILES} files at a time` : (list.map(checkListingFile).find(Boolean) ?? null));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!files.length) return setFileError("Choose the photos or floor plan to upload");
    if (fileError) return;
    try {
      setProgress("Preparing");
      const target = await getUploadPrefix(projectId);
      if (!target.ok) return setFormError(target.formError);
      const stored: { pathname: string; name: string }[] = [];
      for (const [i, file] of files.entries()) {
        setProgress(`Uploading ${i + 1} of ${files.length}`);
        const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const blob = await upload(`${target.uploadPrefix}listing/upload.${extension}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|listing`, contentType: file.type });
        stored.push({ pathname: blob.pathname, name: file.name.slice(0, 300) });
      }
      setProgress("Sorting");
      const result = await stageListingUpload(projectId, { files: stored });
      if (!result.ok) return setFormError(result.formError);
      if (result.skipped) toast.warning(result.skipped === 1 ? "1 file could not be used" : `${result.skipped} files could not be used`);
      onStaged(result.listing);
    } catch {
      setFormError(failure);
    } finally {
      setProgress(null);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Upload listing photos" className="grid gap-3">
      <div className="grid gap-1">
        <div className="flex min-h-6 items-center gap-1.5">
          <Label htmlFor={fileField}>Photos and Floor Plan</Label>
          <HelpTip tip="listing.upload" />
        </div>
        <label
          htmlFor={fileField}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            choose([...e.dataTransfer.files]);
          }}
          className={cn("flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed bg-background/60 px-4 py-6 text-center text-sm transition-colors", over ? "border-foreground/60" : "border-foreground/20 hover:border-foreground/40", fileError && "border-destructive")}
        >
          <ImageUp aria-hidden className="size-6 text-muted-foreground" strokeWidth={1.6} />
          <span className="font-medium">{files.length ? (files.length === 1 ? "1 file chosen" : `${files.length} files chosen`) : "Drag the files here, or click to choose"}</span>
          <span className="text-[13px] text-muted-foreground">The photos and floor plan the agent or client sent you</span>
        </label>
        <input
          id={fileField}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
          className="sr-only"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={`${fileField}-msg`}
          onChange={(e) => choose([...(e.target.files ?? [])])}
        />
        <p id={`${fileField}-msg`} role={fileError ? "alert" : undefined} className={fileError ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
          {fileError ?? `JPG, PNG, WebP or PDF, up to 25 MB each, ${MAX_LISTING_FILES} at a time`}
        </p>
      </div>
      <FormError message={formError} />
      <div>
        <Button type="submit" disabled={progress !== null}>
          {progress ?? "Upload and Sort"}
        </Button>
      </div>
    </form>
  );
}

/** The picker grid: every photo and floor plan with its tag, a room for interiors, and Use as Inspiration. */
export function ListingPicker({ projectId, rooms, listing, onDone, onDiscarded }: { projectId: string; rooms: Room[]; listing: StagedListing; onDone: (summary: { photos: number; floorPlans: number; inspiration: number }) => void; onDiscarded: () => void }) {
  const [items, setItems] = useState(listing.items);
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(listing.items.map((i) => [i.key, choiceFor(i)])));
  const touched = useRef(new Set<string>());
  const [sorting, setSorting] = useState<{ done: number; total: number } | null>(() => {
    const total = listing.items.filter((i) => !i.suggested).length;
    return total ? { done: 0, total } : null;
  });
  const [busy, setBusy] = useState<"import" | "discard" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Each photo not yet looked at is looked at, four at a time. The designer can change anything meanwhile: a photo
  // they have already changed keeps their choice.
  useEffect(() => {
    const waiting = listing.items.filter((i) => !i.suggested);
    if (!waiting.length) return;
    let cancelled = false;
    let done = 0;
    const queue = [...waiting];
    const worker = async () => {
      for (let item = queue.shift(); item && !cancelled; item = queue.shift()) {
        const result = await suggestListingItem(projectId, listing.id, item.key).catch(() => null);
        if (cancelled) return;
        if (result?.ok) {
          const next = result.item;
          setItems((list) => list.map((i) => (i.key === next.key ? next : i)));
          if (!touched.current.has(next.key)) setChoices((c) => ({ ...c, [next.key]: { ...c[next.key], tag: next.tag, roomId: next.roomId } }));
        }
        setSorting({ done: ++done, total: waiting.length });
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]).then(() => {
      if (!cancelled) setSorting(null);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, listing.id, listing.items]);

  const set = (key: string, change: Partial<Choice>) => {
    touched.current.add(key);
    setChoices((c) => ({ ...c, [key]: { ...c[key], ...change } }));
  };
  const chosen = items.filter((i) => choices[i.key]?.chosen);
  const allOn = chosen.length === items.length;

  async function runImport() {
    setFormError(null);
    if (!chosen.length) return setFormError("Choose at least one photo or floor plan to import");
    setBusy("import");
    const result = await importListing(projectId, listing.id, { choices: chosen.map((i) => ({ key: i.key, ...choices[i.key] })) }).catch(() => null);
    setBusy(null);
    if (!result) return setFormError(failure);
    if (!result.ok) return setFormError(result.formError);
    onDone(result.summary);
  }

  async function runDiscard() {
    setBusy("discard");
    const result = await discardListing(projectId, listing.id).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setFormError(result?.formError ?? failure);
    onDiscarded();
  }

  return (
    <div className="grid gap-4" data-guide="photos.picker">
      {listing.address || listing.facts ? (
        <div>
          {listing.address ? <p className="font-medium">{listing.address}</p> : null}
          {listing.facts ? <p className={quiet}>{listing.facts}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-sm font-medium" aria-live="polite">
          {chosen.length} of {items.length} chosen
        </p>
        <button type="button" className={textAction} onClick={() => setChoices((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, chosen: !allOn }])))}>
          {allOn ? "Select None" : "Select All"}
        </button>
        {sorting ? (
          <p role="status" className={quiet}>
            Sorting photos, {sorting.done} of {sorting.total}
          </p>
        ) : null}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((item, n) => {
          const c = choices[item.key];
          const pdf = item.contentType === "application/pdf";
          const looksLike = c.tag === "interior" && !c.roomId && item.roomLabel ? item.roomLabel : null;
          return (
            <li key={item.key} className={cn("grid content-start gap-2 rounded-xl p-2 ring-1 transition-shadow", c.chosen ? "ring-foreground/40" : "ring-foreground/10 opacity-70")}>
              <label className="relative block cursor-pointer overflow-hidden rounded-lg bg-muted">
                <input type="checkbox" className="absolute left-2 top-2 z-10 size-5 accent-[var(--foreground)]" checked={c.chosen} aria-label={`Import file ${n + 1}`} onChange={() => set(item.key, { chosen: !c.chosen })} />
                {pdf ? (
                  <span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                    <FileText aria-hidden className="size-8" strokeWidth={1.4} />
                    <span className="text-[13px]">PDF Floor Plan</span>
                  </span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                  <img src={`/api/listings/${listing.id}/file?key=${encodeURIComponent(item.key)}`} alt={item.caption ?? `Listing photo ${n + 1}`} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover" />
                )}
              </label>
              <select aria-label={`Tag for file ${n + 1}`} value={c.tag} disabled={pdf} onChange={(e) => set(item.key, { tag: e.target.value as ListingItemTag, roomId: e.target.value === "interior" ? c.roomId : null })} className={selectClass}>
                {(["exterior", "interior", "floor_plan"] as const).map((t) => (
                  <option key={t} value={t}>
                    {tagNames[t]}
                  </option>
                ))}
              </select>
              {c.tag === "interior" ? (
                <select aria-label={`Room for file ${n + 1}`} value={c.roomId ?? ""} onChange={(e) => set(item.key, { roomId: e.target.value || null })} className={selectClass}>
                  <option value="">No Room</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ) : null}
              {looksLike ? <p className={quiet}>Looks like: {looksLike}</p> : null}
              {c.tag !== "floor_plan" ? (
                <label className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={c.inspiration} onChange={() => set(item.key, { inspiration: !c.inspiration, chosen: true })} />
                  Use as Inspiration
                </label>
              ) : (
                <p className={quiet}>Sent to Floor Plans to be read</p>
              )}
            </li>
          );
        })}
      </ul>
      <ListingPhotoNote />
      <FormError message={formError} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={runImport} disabled={busy !== null}>
          {busy === "import" ? "Importing" : chosen.length === 1 ? "Import 1 File" : `Import ${chosen.length} Files`}
        </Button>
        <button type="button" className={secondAction} onClick={runDiscard} disabled={busy !== null}>
          {busy === "discard" ? "Discarding" : "Discard All"}
        </button>
      </div>
    </div>
  );
}

/** The whole import: start (upload), the picker, then the summary. */
export function ListingImport({ projectId, rooms, staged, start, domain = false }: { projectId: string; rooms: Room[]; staged?: StagedListing | null; start?: React.ReactNode; domain?: boolean }) {
  const router = useRouter();
  const [listing, setListing] = useState<StagedListing | null>(staged ?? null);
  const [summary, setSummary] = useState<{ photos: number; floorPlans: number; inspiration: number } | null>(null);

  if (summary) {
    return (
      <div role="status" className="grid gap-3" data-guide="photos.summary">
        <p className="text-[15px] font-medium">{importSummaryText(summary)}.</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {summary.photos ? (
            <Link href={`/projects/${projectId}/photos`} className={textAction}>
              Open Site Photos
            </Link>
          ) : null}
          {summary.floorPlans ? (
            <Link href={`/projects/${projectId}/plans`} className={textAction}>
              Open Floor Plans
            </Link>
          ) : null}
          <button type="button" className={textAction} onClick={() => setSummary(null)}>
            Import Another
          </button>
        </div>
      </div>
    );
  }

  if (listing) {
    return (
      <ListingPicker
        projectId={projectId}
        rooms={rooms}
        listing={listing}
        onDone={(s) => {
          setListing(null);
          setSummary(s);
          // A listing opened from the Web Clipper has its id in the address. It is done now, so the address is tidied.
          if (window.location.search) router.replace(window.location.pathname, { scroll: false });
          router.refresh();
        }}
        onDiscarded={() => {
          setListing(null);
          toast.success("Listing discarded");
          router.refresh();
        }}
      />
    );
  }

  return (
    <div className="grid gap-4">
      {start}
      <LinkStart projectId={projectId} domain={domain} onStaged={setListing} />
      <UploadStart projectId={projectId} onStaged={setListing} />
      <ListingPhotoNote />
    </div>
  );
}
