import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { HelpIcon } from "./help-icon";
import { helpIcon } from "./icons";

export type ScreenMapItem = { name: string; text: string; icon?: string; href?: string };

/** A grid of cards, one for each area of the app, each with an icon chip and a line on what it is for. */
export function ScreenMap({ items, label = "Areas of Studio Anju" }: { items: ScreenMapItem[]; label?: string }) {
  return (
    <div className="@container my-7">
      <div role="list" aria-label={label} className="grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3">
        {items.map((item) => {
          const body = (
            <>
              {helpIcon(item.icon) ? (
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                  <HelpIcon name={item.icon} className="size-5" />
                </span>
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="font-heading text-[1.2rem] leading-tight text-foreground">{item.name}</span>
                  {item.href ? <ArrowUpRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand" /> : null}
                </span>
                <span className="mt-1 block text-sm leading-snug text-muted-foreground">{item.text}</span>
              </span>
            </>
          );
          const box = "flex h-full gap-3.5 rounded-2xl bg-background p-4 ring-1 ring-foreground/[0.07]";
          return (
            <div role="listitem" key={item.name}>
              {item.href ? (
                <Link href={item.href} className={cn(box, "card-link group !no-underline hover:ring-brand/40")}>
                  {body}
                </Link>
              ) : (
                <div className={box}>{body}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
