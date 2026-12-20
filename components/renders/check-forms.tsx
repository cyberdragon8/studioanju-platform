"use client";

import { Eraser, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { redrawPiece, redrawWithoutExtras } from "@/app/(app)/projects/render-actions";
import { Button } from "@/components/ui/button";

const failure = "That did not work. Check your connection and try again.";
type Result = { ok: true; renderId: string } | { ok: false; formError?: string } | null;

function useRedraw(projectId: string, open: "render" | "stay") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<Result>, done: string) => {
    setBusy(true);
    const result = await action().catch(() => null);
    setBusy(false);
    if (!result?.ok) return void toast.error((result && !result.ok && result.formError) || failure);
    toast.success(done);
    // On a render's own page the new version opens. On a scheme the page shows its latest render as it is made.
    if (open === "render") router.push(`/projects/${projectId}/renders/${result.renderId}`);
    else router.refresh();
  };
  return { busy, run };
}

/** Redraws one piece the check found does not match its product. */
export function RedrawPiece({ projectId, renderId, variantId, label, open = "stay" }: { projectId: string; renderId: string; variantId: string; label: string; open?: "render" | "stay" }) {
  const { busy, run } = useRedraw(projectId, open);
  return (
    <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={`Redraw ${label}`} onClick={() => run(() => redrawPiece(projectId, renderId, variantId), `Redrawing the ${label.toLowerCase()}. This takes about a minute.`)}>
      <RefreshCw aria-hidden strokeWidth={1.8} />
      {busy ? "Starting" : "Redraw"}
    </Button>
  );
}

/** Takes out everything the check found that is not one of the products. */
export function RedrawWithoutExtras({ projectId, renderId, open = "stay" }: { projectId: string; renderId: string; open?: "render" | "stay" }) {
  const { busy, run } = useRedraw(projectId, open);
  return (
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => redrawWithoutExtras(projectId, renderId), "Taking out the extras. This takes about a minute.")}>
      <Eraser aria-hidden strokeWidth={1.8} />
      {busy ? "Starting" : "Redraw Without Extras"}
    </Button>
  );
}
