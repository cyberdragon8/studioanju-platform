import { BellRing, Heart, LayoutGrid, LayoutTemplate, Scissors } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const views = [
  { key: "all", href: "/catalogue", label: "All Products", icon: LayoutGrid },
  { key: "favourites", href: "/catalogue/favourites", label: "Favourites and Collections", icon: Heart },
  { key: "templates", href: "/catalogue/templates", label: "Room Templates", icon: LayoutTemplate },
  { key: "alerts", href: "/catalogue/alerts", label: "Price and Stock Alerts", icon: BellRing },
  { key: "clipper", href: "/catalogue/clipper", label: "Web Clipper", icon: Scissors },
] as const;

export type CatalogueView = (typeof views)[number]["key"];

/**
 * The catalogue's views as one tab bar, the same on each of its pages. Anything passed in sits at the end.
 * `alerts` is how many price and stock alerts are open, shown as a small count on their tab when there are any.
 */
export function CatalogueTabs({ current, alerts, children }: { current: CatalogueView; alerts?: number; children?: ReactNode }) {
  return (
    <div className="rise mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border">
      <nav aria-label="Catalogue views" data-guide="catalogue.views" className="-mb-px flex flex-wrap gap-x-6 text-sm">
        {views.map(({ key, href, label, icon: Icon }) => (
          <Link
            key={key}
            href={href}
            data-guide={key === "clipper" ? "catalogue.clipper" : undefined}
            aria-current={key === current ? "page" : undefined}
            className="inline-flex h-11 items-center gap-2 border-b-2 border-transparent text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-brand aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            <Icon aria-hidden className="size-4" strokeWidth={1.7} />
            {label}
            {key === "alerts" && alerts ? (
              <span data-guide="catalogue.alert-count" title={`${alerts} open ${alerts === 1 ? "alert" : "alerts"} to check`} className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clay/12 px-1.5 text-[12px] font-medium leading-none text-clay">
                {alerts > 99 ? "99+" : alerts}
                <span className="sr-only"> open</span>
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
