import { CircleAlert } from "lucide-react";
import Link from "next/link";
import type { StyleProfileContent } from "@/lib/db/schema/inspiration";
import { PaletteStrip } from "@/components/inspiration/palette-strip";
import { secondAction } from "@/components/projects/workspace/ui";
import { cn } from "@/lib/utils";

const cardClass = "rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]";
const cardTitle = "mb-2.5 text-[13px] font-semibold text-foreground";

function Chips({ label, items, avoid }: { label: string; items: string[]; avoid?: boolean }) {
  return (
    <section aria-label={label} className={cardClass}>
      <p className={cardTitle}>{label}</p>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((item, i) => (
            <li key={`${item}-${i}`} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] ring-1", avoid ? "bg-clay/10 ring-clay/25" : "bg-muted ring-foreground/10")}>
              {avoid ? <CircleAlert aria-hidden className="size-3.5" strokeWidth={1.8} /> : null}
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None yet.</p>
      )}
    </section>
  );
}

/**
 * The style profile as the mood card in read mode. Inspiration is where it is changed; this view links there, so
 * the look is only ever edited in one place.
 */
export function StyleProfileSummary({ content, scopeName, fromProject, changeHref }: { content: StyleProfileContent | null; scopeName: string; fromProject: boolean; changeHref: string }) {
  const summary = content?.summary.trim() ?? "";
  const end = summary.search(/[.!?](\s|$)/);
  const lead = end < 0 ? summary : summary.slice(0, end + 1);
  const rest = end < 0 ? "" : summary.slice(end + 1).trim();
  return (
    <div className="grid gap-4" data-guide="moodboard.profile">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow mb-1.5">Style Profile</p>
          <h2 className="text-[1.35rem] leading-tight">{scopeName}</h2>
          {fromProject ? <p className="mt-1 text-[13px] text-muted-foreground">This room has no profile of its own, so the whole project&apos;s is shown.</p> : null}
        </div>
        <Link href={changeHref} className={secondAction}>
          Change on Inspiration
        </Link>
      </div>
      {content ? (
        <>
          {content.palette.length ? <PaletteStrip palette={content.palette} /> : null}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="grid gap-4">
              <section aria-label="Design direction" className={cardClass}>
                <p className={cardTitle}>Design Direction</p>
                {summary ? (
                  <div className="max-w-prose">
                    <p className="font-heading text-[1.2rem] leading-snug">{lead}</p>
                    {rest ? <p className="mt-1.5 text-[15px] leading-relaxed text-foreground/85">{rest}</p> : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">None yet.</p>
                )}
              </section>
              <Chips label="Style Keywords" items={content.keywords} />
            </div>
            <div className="grid gap-4">
              <Chips label="Materials and Finishes" items={content.materials} />
              <Chips label="Things to Avoid" items={content.avoid} avoid />
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No style profile yet. Draft one on Inspiration from the brief and the pictures.</p>
      )}
    </div>
  );
}
