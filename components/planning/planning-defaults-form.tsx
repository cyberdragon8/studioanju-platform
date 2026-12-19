"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { savePlanningDefaults } from "@/app/(app)/settings/project-templates/actions";
import { genericFailure } from "@/components/form/field";
import { Input } from "@/components/ui/input";

/** The studio's default lead time, in weeks. */
export function PlanningDefaultsForm({ leadTimeDays }: { leadTimeDays: number }) {
  const router = useRouter();
  const id = useId();
  const [weeks, setWeeks] = useState(String(Math.round(leadTimeDays / 7)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      aria-label="Planning defaults"
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const result = await savePlanningDefaults({ leadTimeWeeks: weeks }).catch(() => null);
        setBusy(false);
        if (!result) return setError(genericFailure);
        if (!result.ok) return setError(result.formError);
        setError(null);
        toast.success("Default lead time saved");
        router.refresh();
      }}
    >
      <label htmlFor={id} className="grid gap-1 text-[13px] font-medium">
        Default Lead Time in Weeks
        <Input id={id} type="number" inputMode="numeric" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className="h-11 w-32 bg-background pointer-fine:h-10" />
      </label>
      <button type="submit" disabled={busy} className="inline-flex h-11 items-center rounded-md bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-60 pointer-fine:h-10">
        {busy ? "Saving..." : "Save"}
      </button>
      {error ? (
        <p id={`${id}-error`} role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
