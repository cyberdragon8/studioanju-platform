"use client";

import { upload } from "@vercel/blob/client";
import { House, PencilRuler, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { createBlankPlan, deletePlan, registerPlanUpload, restorePlanVersion, retryPlanExtraction } from "@/app/(app)/projects/plan-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { ListingImport } from "@/components/listings/listing-import";
import type { ImportLead } from "@/lib/listings/one-click";
import { MethodTiles, type MethodTile } from "@/components/projects/workspace/method-tiles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const types = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const failure = "That did not work. Check your connection and try again.";

export function checkPlanFile(file: { type: string; size: number }): string | null {
  if (!types.includes(file.type)) return "Upload a PDF, JPG, PNG or WebP";
  if (file.size > 25 * 1024 * 1024) return "That file is larger than 25 MB. Try a smaller export";
  if (file.size === 0) return "That file is empty";
  return null;
}

type PlanMethod = "upload" | "draw" | "listing";
const planTiles: MethodTile<PlanMethod>[] = [
  { id: "upload", title: "Upload a Plan", line: "A PDF or photo of the plan, redrawn for you to check.", icon: Upload },
  { id: "draw", title: "Draw It Yourself", line: "Start from a blank plan and draw the walls.", icon: PencilRuler },
  { id: "listing", title: "From a Listing", line: "The floor plan and photos from a property listing.", icon: House },
];

export function NewPlan({ projectId, rooms = [], listings = false, domain = false, lead }: { projectId: string; rooms?: { id: string; name: string }[]; listings?: boolean; domain?: boolean; lead?: ImportLead }) {
  const router = useRouter();
  const nameId = useId();
  const fileId = useId();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [mode, setMode] = useState<PlanMethod>("upload");

  const checkName = () => {
    const problem = name.trim().length < 2 ? "Give the plan a name, like Ground Floor" : null;
    setNameError(problem);
    return !problem;
  };
  const open = (planId: string) => {
    router.push(`/projects/${projectId}/plans/${planId}`);
    router.refresh();
  };

  async function submitUpload(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const nameOk = checkName();
    const fileProblem = file ? checkPlanFile(file) : "Choose a plan to upload";
    setFileError(fileProblem);
    if (!nameOk || fileProblem || !file) return;
    try {
      setProgress("Preparing");
      const target = await getUploadPrefix(projectId);
      if (!target.ok) return setFormError(target.formError);
      const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
      setProgress("Uploading");
      const blob = await upload(`${target.uploadPrefix}plans/plan.${extension}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|plan`, contentType: file.type, onUploadProgress: ({ percentage }) => setProgress(`Uploading ${Math.round(percentage)}%`) });
      setProgress("Saving");
      const result = await registerPlanUpload({ projectId, name: name.trim(), pathname: blob.pathname });
      if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the plan name and try again.");
      open(result.planId);
    } catch {
      setFormError(failure);
    } finally {
      setProgress(null);
    }
  }

  async function drawBlank() {
    setFormError(null);
    if (!checkName()) return;
    const result = await createBlankPlan(projectId, name.trim()).catch(() => null);
    if (!result) return setFormError(failure);
    if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the plan name and try again.");
    open(result.planId);
  }

  return (
    <div className="grid max-w-3xl gap-4">
    <MethodTiles
      label="How to add the plan"
      tiles={listings ? planTiles : planTiles.filter((t) => t.id !== "listing")}
      value={mode}
      onChange={(m) => {
        setMode(m);
        setFormError(null);
      }}
    />
    {mode === "listing" ? (
      <ListingImport projectId={projectId} rooms={rooms} domain={domain} lead={lead} start={<p className="text-sm text-muted-foreground">Floor plans are read and redrawn here. The photos go to Site Photos, sorted by room.</p>} />
    ) : (
    <form
      onSubmit={(e) => {
        if (mode === "draw") {
          e.preventDefault();
          void drawBlank();
        } else void submitUpload(e);
      }}
      noValidate
      aria-label="Add a floor plan"
      className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]"
    >
      <div className="grid content-start gap-1">
        <div className="flex min-h-6 items-center">
          <Label htmlFor={nameId}>Plan Name</Label>
        </div>
        <Input id={nameId} value={name} maxLength={80} placeholder="For example, Ground Floor" className="bg-card" aria-invalid={nameError ? true : undefined} aria-describedby={`${nameId}-msg`} onChange={(e) => setName(e.target.value)} onBlur={() => name && checkName()} />
        <div className="min-h-5">
          {nameError ? (
            <p id={`${nameId}-msg`} role="alert" className="text-[13px] font-medium text-destructive">
              {nameError}
            </p>
          ) : null}
        </div>
      </div>
      {mode === "upload" ? (
      <div className="grid content-start gap-1">
        <div className="flex min-h-6 items-center gap-1.5">
          <Label htmlFor={fileId}>Plan File</Label>
          <HelpTip tip="plan.upload" />
        </div>
        <input
          id={fileId}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={`${fileId}-msg`}
          className="block w-full rounded-xl border border-dashed border-foreground/20 bg-background/60 p-1.5 text-sm text-muted-foreground transition-colors file:mr-3 file:h-9 file:rounded-md file:border-0 file:bg-primary file:px-5 file:text-sm file:font-medium file:text-primary-foreground hover:border-foreground/40 aria-invalid:border-destructive"
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            setFileError(chosen ? checkPlanFile(chosen) : null);
          }}
        />
        <p id={`${fileId}-msg`} role={fileError ? "alert" : undefined} className={fileError ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>
          {fileError ?? "PDF, JPG, PNG or WebP, up to 25 MB. One level per plan works best"}
        </p>
      </div>
      ) : null}
      <div className="sm:col-span-2">
        <FormError message={formError} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="submit" disabled={progress !== null}>
          {mode === "draw" ? "Start Drawing" : (progress ?? "Upload and Read Plan")}
        </Button>
      </div>
    </form>
    )}
    </div>
  );
}

// Refreshes the page every few seconds while the plan is being read.
export function PlanWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function PlanRetry({ projectId, planId }: { projectId: string; planId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await retryPlanExtraction(projectId, planId).catch(() => null);
        if (!result?.ok) toast.error("Could not start again. Try once more.");
        router.refresh();
        setPending(false);
      }}
    >
      {pending ? "Starting" : "Try Again"}
    </Button>
  );
}

export function DeletePlan({ projectId, planId }: { projectId: string; planId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="text-sm underline underline-offset-4" onClick={() => setConfirming(true)}>
        Delete This Plan
      </button>
    );
  }
  return (
    <span className="flex items-center gap-5 text-sm">
      <button
        type="button"
        className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 pointer-coarse:h-11 dark:text-[#1c1a18]"
        onClick={async () => {
          const result = await deletePlan(projectId, planId).catch(() => null);
          if (!result?.ok) return void toast.error("The plan could not be deleted. Try again.");
          toast.success("Plan deleted");
          router.push(`/projects/${projectId}/plans`);
          router.refresh();
        }}
      >
        Confirm Delete
      </button>
      <button type="button" className="underline underline-offset-4" onClick={() => setConfirming(false)}>
        Keep
      </button>
    </span>
  );
}

export function PlanVersions({ projectId, planId, versions }: { projectId: string; planId: string; versions: { id: string; label: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <ul aria-label="Earlier versions" className="divide-y divide-border/70">
      {versions.map((v) => (
        <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-2.5 text-sm">
          <span>Saved {v.label}</span>
          <button
            type="button"
            className="text-sm underline underline-offset-4 disabled:text-muted-foreground"
            disabled={busy !== null}
            onClick={async () => {
              setBusy(v.id);
              const result = await restorePlanVersion(projectId, planId, v.id).catch(() => null);
              setBusy(null);
              if (!result?.ok) return void toast.error(result?.formError ?? "That version could not be restored. Try again.");
              toast.success("Version restored");
              // A new address remounts the editor with the restored drawing. A save never does, so work in progress is kept.
              router.replace(`?restored=${Date.now()}`, { scroll: false });
              router.refresh();
            }}
          >
            {busy === v.id ? "Restoring" : "Restore This Version"}
          </button>
        </li>
      ))}
    </ul>
  );
}
