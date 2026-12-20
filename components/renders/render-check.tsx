import { CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import { mismatchText, summariseCheck } from "@/lib/renders/check-rules";
import type { RenderCheckView } from "@/lib/renders/checks";
import { cn } from "@/lib/utils";
import { RedrawPiece, RedrawWithoutExtras } from "./check-forms";

// The product check on a finished render, for studio screens only. Colour is carried by the words and an icon.

/** One line: "All 10 pieces match" in sage, "2 pieces don't match" in clay, or that it is still checking. */
export function CheckStatus({ check, checking, className }: { check: RenderCheckView | null; checking: boolean; className?: string }) {
  if (checking) {
    return (
      <p role="status" className={cn("inline-flex items-center gap-1.5 text-[13px] text-muted-foreground", className)}>
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" strokeWidth={2} />
        Checking against the products
      </p>
    );
  }
  if (!check) return null;
  if (check.status === "failed") return <p className={cn("text-[13px] text-muted-foreground", className)}>Not checked. The check could not be made.</p>;
  if (!check.result) return null;
  const summary = summariseCheck(check.result);
  const Icon = summary.tone === "good" ? CircleCheck : TriangleAlert;
  return (
    <div className={cn("grid gap-0.5 text-[13px]", className)}>
      <p className={cn("inline-flex items-center gap-1.5 font-medium", summary.tone === "good" ? "text-sage" : summary.tone === "warn" ? "text-clay" : "text-muted-foreground")}>
        <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2.2} />
        {summary.text}
      </p>
      {summary.extras ? <p className="text-clay">{summary.extras}</p> : null}
    </div>
  );
}

/** Each piece that does not match, with Redraw, and the extras, with Redraw Without Extras. */
export function CheckDetails({ projectId, renderId, check, open = "stay", canRedraw = true }: { projectId: string; renderId: string; check: RenderCheckView | null; open?: "render" | "stay"; canRedraw?: boolean }) {
  if (!check?.result) return null;
  const { mismatched } = summariseCheck(check.result);
  const extras = check.result.extras;
  if (!mismatched.length && !extras.length) return null;
  return (
    <div className="grid gap-3">
      {mismatched.length ? (
        <ul aria-label="Pieces that don't match" className="grid gap-2">
          {mismatched.map((p) => (
            <li key={`${p.variantId ?? p.label}`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 rounded-lg bg-clay/[0.06] px-3 py-2.5 ring-1 ring-inset ring-clay/15">
              <span className="min-w-0 flex-1 text-[13px] leading-snug">
                <span className="flex items-start gap-1.5 font-medium text-clay">
                  <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" strokeWidth={2.2} />
                  {mismatchText(p)}
                </span>
                {p.reason ? <span className="mt-0.5 block text-muted-foreground">{p.reason}</span> : null}
              </span>
              {canRedraw && p.variantId ? <RedrawPiece projectId={projectId} renderId={renderId} variantId={p.variantId} label={p.label} open={open} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {extras.length && canRedraw ? (
        <div>
          <RedrawWithoutExtras projectId={projectId} renderId={renderId} open={open} />
        </div>
      ) : null}
    </div>
  );
}
