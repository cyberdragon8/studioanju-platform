import { ArrowDown, ArrowRight } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { HelpIcon } from "./help-icon";
import { helpIcon } from "./icons";

export type FlowStep = { title: string; text?: string; icon?: string; href?: string };

// Long flows are laid out in rows of three or four so each card keeps a readable width.
function rows(steps: FlowStep[]) {
  const n = steps.length;
  const per = n <= 4 ? n : n % 3 === 0 || n === 5 ? 3 : 4;
  const out: { step: FlowStep; index: number }[][] = [];
  steps.forEach((step, index) => {
    if (index % per === 0) out.push([]);
    out[out.length - 1].push({ step, index });
  });
  return { rows: out, per };
}

function StepCard({ step, index }: { step: FlowStep; index: number }) {
  const body = (
    <>
      <span className="flex items-center gap-2.5">
        {helpIcon(step.icon) ? (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
            <HelpIcon name={step.icon} className="size-[18px]" />
          </span>
        ) : null}
        <span className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Step {index + 1}</span>
      </span>
      <span className="mt-3 block font-heading text-[1.2rem] leading-tight text-foreground">{step.title}</span>
      {step.text ? <span className="mt-1.5 block text-sm leading-snug text-muted-foreground">{step.text}</span> : null}
    </>
  );
  const box = "flex h-full flex-col rounded-2xl bg-background p-4 ring-1 ring-foreground/[0.07]";
  return (
    <div role="listitem" className="min-w-0 flex-1">
      {step.href ? (
        <Link href={step.href} className={cn(box, "card-link group !no-underline hover:ring-brand/40")}>
          {body}
        </Link>
      ) : (
        <div className={box}>{body}</div>
      )}
    </div>
  );
}

/**
 * A process drawn as cards joined by arrows. Left to right on wide screens, top to bottom on phones. The cards
 * are a real ordered list, so screen readers hear each step in turn.
 */
export function Flow({ steps, label = "Process", className = "my-7" }: { steps: FlowStep[]; label?: string; className?: string }) {
  const { rows: grouped, per } = rows(steps);
  return (
    <div className={cn("@container", className)}>
      <div role="list" aria-label={label} className="flex flex-col gap-2">
        {grouped.map((row, r) => (
          <Fragment key={r}>
            {r > 0 ? (
              <div aria-hidden className="flex justify-center text-brand/60 @xl:justify-end @xl:pr-[12%]">
                <ArrowDown className="size-4" strokeWidth={1.8} />
              </div>
            ) : null}
            <div role="none" className="flex flex-col gap-2 @xl:flex-row @xl:items-stretch">
              {row.map(({ step, index }, i) => (
                <Fragment key={index}>
                  {i > 0 ? (
                    <div aria-hidden className="flex w-4 shrink-0 items-center justify-center self-center text-brand/60 @xl:self-auto">
                      <ArrowRight className="size-4 rotate-90 @xl:rotate-0" strokeWidth={1.8} />
                    </div>
                  ) : null}
                  <StepCard step={step} index={index} />
                </Fragment>
              ))}
              {/* Keeps cards in a short last row the same width as the rows above. */}
              {Array.from({ length: per - row.length }, (_, k) => (
                <Fragment key={`gap-${k}`}>
                  <div aria-hidden className="hidden w-4 shrink-0 @xl:block" />
                  <div aria-hidden className="hidden flex-1 @xl:block" />
                </Fragment>
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
