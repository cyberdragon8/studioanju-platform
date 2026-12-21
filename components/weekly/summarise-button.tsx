"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { summariseThisWeek } from "@/app/(app)/projects/weekly-actions";
import { genericFailure } from "@/components/form/field";
import { smallAction } from "@/components/projects/workspace/ui";

/**
 * Writes up this week so far for one project, replacing any summary already made for this week. A small outlined
 * button: Summarise This Week, or Refresh once this week has a summary.
 */
export function SummariseButton({ projectId, refresh }: { projectId: string; refresh?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={smallAction}
      disabled={busy}
      aria-busy={busy}
      onClick={async () => {
        setBusy(true);
        const result = await summariseThisWeek(projectId).catch(() => null);
        setBusy(false);
        if (!result || !result.ok) return void toast.error(result?.formError ?? genericFailure);
        toast.success("This week is summarised");
        router.refresh();
      }}
    >
      <RefreshCw aria-hidden className={busy ? "motion-safe:animate-spin" : undefined} />
      {busy ? "Summarising" : refresh ? "Refresh" : "Summarise This Week"}
    </button>
  );
}
