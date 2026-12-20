"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setProjectTrendMode } from "@/app/(app)/settings/trends/actions";
import { genericFailure } from "@/components/form/field";
import type { ProjectTrendMode } from "@/lib/db/schema/trends";
import { cn } from "@/lib/utils";

const options: { value: ProjectTrendMode; label: string; line: string }[] = [
  { value: "default", label: "Studio Default", line: "Follow Settings, Trends." },
  { value: "on", label: "On", line: "Use the approved brief for this project." },
  { value: "off", label: "Off", line: "Timeless picks, no trends." },
];

/**
 * A project's own trend choice, on its Details page. Studio admins change it; everyone else sees it. Studio screens
 * only: clients never see trends.
 */
export function ProjectTrendModeCard({ projectId, mode, canChange, studioLine }: { projectId: string; mode: ProjectTrendMode; canChange: boolean; studioLine: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(mode);
  const [busy, setBusy] = useState(false);
  return (
    <section id="details-trends" aria-labelledby="project-trends-title" data-guide="project.trends" className="rise mt-6 max-w-3xl rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6">
      <h2 id="project-trends-title" className="font-sans text-base font-semibold leading-6">
        Trends for This Project
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{studioLine}</p>
      <fieldset className="mt-4" disabled={!canChange || busy}>
        <legend className="sr-only">Trends for this project</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {options.map((o) => {
            const active = current === o.value;
            return (
              <label
                key={o.value}
                className={cn(
                  "relative flex cursor-pointer items-start rounded-xl bg-card px-4 py-3 text-sm ring-1 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[:disabled]:cursor-default",
                  active ? "ring-2 ring-foreground/70" : "ring-foreground/12 hover:ring-foreground/30",
                )}
              >
                <input
                  type="radio"
                  name="project-trend-mode"
                  value={o.value}
                  checked={active}
                  className="sr-only"
                  onChange={async () => {
                    const before = current;
                    setCurrent(o.value);
                    setBusy(true);
                    const result = await setProjectTrendMode(projectId, o.value).catch(() => null);
                    setBusy(false);
                    if (!result?.ok) {
                      setCurrent(before);
                      return void toast.error(result && "formError" in result ? result.formError : genericFailure);
                    }
                    toast.success("Saved");
                    router.refresh();
                  }}
                />
                <span className="min-w-0 pr-5">
                  <span className="block font-medium">{o.label}</span>
                  <span className="block text-muted-foreground">{o.line}</span>
                </span>
                {active ? <Check aria-hidden className="absolute top-3 right-3 size-4" strokeWidth={2} /> : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!canChange ? <p className="mt-3 text-[13px] text-muted-foreground">Set by a studio admin.</p> : null}
    </section>
  );
}
