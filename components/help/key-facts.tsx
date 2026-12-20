import { cn } from "@/lib/utils";

export type KeyFact = { label: string; value: string };

/** A strip of two to four short facts, each a small label over a large figure or word. */
export function KeyFacts({ items }: { items: KeyFact[] }) {
  const cols = items.length === 3 ? "@md:grid-cols-3" : items.length >= 4 ? "grid-cols-2 @2xl:grid-cols-4" : "grid-cols-2";
  return (
    <div className="@container my-7">
      <dl className={cn("grid gap-px overflow-hidden rounded-2xl bg-border ring-1 ring-foreground/[0.06]", cols)}>
        {items.map((item) => (
          <div key={item.label} className="flex flex-col gap-2 bg-background p-4 sm:p-5">
            <dt className="text-sm leading-snug text-muted-foreground">{item.label}</dt>
            <dd className="font-heading text-[1.65rem] leading-none text-foreground">{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
