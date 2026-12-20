import { Check } from "lucide-react";

export type CompareSide = { title: string; points: string[]; caption?: string };

function Side({ side, accent }: { side: CompareSide; accent?: boolean }) {
  return (
    <section aria-label={side.title} className={accent ? "rounded-2xl bg-brand/[0.05] p-5 ring-1 ring-brand/25" : "rounded-2xl bg-background p-5 ring-1 ring-foreground/[0.07]"}>
      <div className="font-heading text-[1.3rem] leading-tight text-foreground">{side.title}</div>
      {side.caption ? <div className="mt-1 text-sm text-muted-foreground">{side.caption}</div> : null}
      <div role="list" className="mt-4 flex flex-col gap-2.5">
        {side.points.map((point) => (
          <div role="listitem" key={point} className="flex gap-2.5 text-[15px] leading-snug text-foreground/85">
            <Check aria-hidden className={accent ? "mt-0.5 size-4 shrink-0 text-brand" : "mt-0.5 size-4 shrink-0 text-muted-foreground"} strokeWidth={2} />
            <span>{point}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Two options side by side, for example two ways to start a render or what clients see and never see. */
export function Compare({ left, right }: { left: CompareSide; right: CompareSide }) {
  return (
    <div className="@container my-7">
      <div className="grid gap-3 @lg:grid-cols-2">
        <Side side={left} />
        <Side side={right} accent />
      </div>
    </div>
  );
}
