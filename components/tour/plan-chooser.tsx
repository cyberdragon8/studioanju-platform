"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { choosePlan } from "@/app/(app)/projects/tour-actions";
import { FormError } from "@/components/form/field";

// Which floor plan the tour is built from, when the project has more than one.
export function PlanChooser({ projectId, planId, plans, disabled }: { projectId: string; planId: string; plans: { id: string; name: string }[]; disabled: boolean }) {
  const router = useRouter();
  const field = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <label htmlFor={field} className="text-sm font-medium">
        Floor Plan
      </label>
      <select
        id={field}
        value={planId}
        disabled={disabled}
        onChange={async (e) => {
          if (!confirm("Build the tour from this plan instead? Pictures made from the current plan will be removed.")) return;
          const result = await choosePlan(projectId, e.target.value).catch(() => null);
          if (!result?.ok) return setError(result?.formError ?? "That did not work. Check your connection and try again.");
          router.refresh();
        }}
        className="h-10 min-w-48 rounded-md border border-input bg-card px-3 text-sm"
      >
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <FormError message={error} />
    </div>
  );
}
