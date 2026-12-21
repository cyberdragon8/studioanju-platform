import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CataloguePicture } from "@/components/catalogue/catalogue-picture";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { Panel } from "@/components/ui/panel";
import { aboutGroups, sparkline, type AttributeRow, type PricePoint } from "@/lib/catalogue/product-detail";
import type { UsedIn } from "@/lib/catalogue/product-page";
import { productPicture } from "@/lib/catalogue/picture-src";
import { productTypeName } from "@/lib/catalogue/product-types";
import type { ProductCard } from "@/lib/catalogue/queries";
import { formatMoney } from "@/lib/pricing/money";
import { formatPriceRange } from "@/lib/pricing/poa";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";

// The full width parts of a catalogue product's page: About This Piece, The Supplier, rows of other products, Used
// In Projects and the price line. Server rendered; the gallery and the key facts are client parts of their own.

const small = "text-[13px] text-muted-foreground";
export const pill = "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-card px-4 text-sm font-medium transition-colors hover:bg-muted pointer-coarse:min-h-11";

/** About This Piece: the designer summary, then what is known about the piece in three groups of tidy rows. */
export function AboutThisPiece({ summary, rows }: { summary: string | null; rows: AttributeRow[] }) {
  const groups = aboutGroups(rows);
  const empty = !summary && !groups.length;
  return (
    <Panel className="rise" title="About This Piece" data-guide="catalogue.product-about">
      {empty ? (
        <p className="text-sm text-muted-foreground">Details are being prepared.</p>
      ) : (
        <div className="grid gap-8">
          {summary ? <p className="max-w-[68ch] font-sans text-[15px] leading-relaxed text-pretty">{summary}</p> : null}
          {groups.length ? (
            <div className={cn("grid items-start gap-x-10 gap-y-8", groups.length > 1 && "md:grid-cols-2", groups.length > 2 && "xl:grid-cols-3")}>
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`about-${g.key}`} className="min-w-0">
                  <h3 id={`about-${g.key}`} className="eyebrow">
                    {g.title}
                  </h3>
                  <dl className="mt-3 divide-y divide-border/70 border-t border-border/70">
                    {g.rows.map((row) => (row.kind === "swatches" ? <SwatchRow key={row.key} label={row.label} swatches={row.swatches} /> : <FactRow key={row.key} row={row} />))}
                  </dl>
                </section>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/** One label and value, side by side, the label in a fixed column so every row in a group lines up. */
function FactRow({ row }: { row: Exclude<AttributeRow, { kind: "swatches" }> }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-x-4 py-3">
      <dt className="text-[13px] leading-6 text-muted-foreground">{row.label}</dt>
      <dd className="text-[15px] leading-6 break-words">
        {row.kind === "text" ? (
          row.text
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {row.chips.map((c) => (
              <li key={c} className="rounded-full bg-muted px-2.5 py-0.5 text-[13px] leading-5 text-foreground">
                {c}
              </li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );
}

/** The palette: a row of rounded swatches, each named under it. */
function SwatchRow({ label, swatches }: { label: string; swatches: { hex: string; name: string }[] }) {
  return (
    <div className="py-3">
      <dt className="text-[13px] leading-6 text-muted-foreground">{label}</dt>
      <dd className="mt-2.5">
        <ul className="flex flex-wrap gap-x-3 gap-y-4">
          {swatches.map((s) => (
            <li key={s.hex} className="grid w-16 justify-items-center gap-1.5 text-center">
              <span aria-hidden className="size-11 rounded-xl ring-1 ring-inset ring-foreground/[0.12]" style={{ backgroundColor: s.hex }} />
              <span className="text-[12px] leading-tight break-words text-foreground/80">{s.name || "Colour"}</span>
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

export type SupplierCardData = {
  id: string;
  name: string;
  mark: SupplierMark | null;
  location: string | null;
  website: string | null;
  discount: string | null;
  leadTime: string | null;
  freight: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  updated: string | null;
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

// An email address that wraps at the @ when it must, rather than in the middle of a word.
const emailLines = (email: string) => {
  const at = email.indexOf("@");
  return at > 0 ? (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  ) : (
    email
  );
};

// Columns for the supplier's facts, so a short list makes one even row and a long one wraps into rows of four.
const FACT_COLUMNS = ["", "sm:grid-cols-2", "sm:grid-cols-2 lg:grid-cols-3", "sm:grid-cols-2 lg:grid-cols-4"] as const;

/** The Supplier: who sells the piece, the studio's terms with them, and the ways to reach them. */
export function SupplierCard({ supplier, askHref, productUrl }: { supplier: SupplierCardData; askHref: string | null; productUrl: string | null }) {
  type Fact = { label: string; value: ReactNode };
  // "Online" means no address is saved, so it sits under the name rather than as a Location.
  const place = supplier.location && supplier.location !== "Online" ? supplier.location : null;
  const facts = ([
    supplier.website ? { label: "Website", value: <a href={supplier.website} target="_blank" rel="noreferrer noopener" className="break-words underline underline-offset-4">{hostOf(supplier.website)}</a> } : null,
    place ? { label: "Location", value: place } : null,
    supplier.discount ? { label: "Trade Discount", value: supplier.discount } : null,
    supplier.leadTime ? { label: "Usual Lead Time", value: supplier.leadTime } : null,
    supplier.freight ? { label: "Freight and Minimum Order", value: supplier.freight } : null,
    supplier.contactName ? { label: "Contact", value: supplier.contactName } : null,
    supplier.email ? { label: "Email", value: <a href={`mailto:${supplier.email}`} className="break-words underline underline-offset-4">{emailLines(supplier.email)}</a> } : null,
    supplier.phone ? { label: "Phone", value: <a href={`tel:${supplier.phone.replace(/\s+/g, "")}`} className="underline underline-offset-4">{supplier.phone}</a> } : null,
    supplier.updated ? { label: "Catalogue Updated", value: supplier.updated } : null,
  ] as (Fact | null)[]).filter((f): f is Fact => Boolean(f));
  return (
    <Panel className="rise" title="The Supplier" data-guide="catalogue.product-supplier">
      <div className="grid gap-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-4">
            <SupplierLogo name={supplier.name} mark={supplier.mark} size={56} />
            <div className="min-w-0">
              <Link href={`/suppliers/${supplier.id}`} className="text-xl leading-tight font-medium break-words hover:underline hover:underline-offset-4">
                {supplier.name}
              </Link>
              {supplier.location && !place ? <p className={small}>Online</p> : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/suppliers/${supplier.id}`} className={pill}>
              Open Supplier
            </Link>
            {askHref ? (
              <a href={askHref} rel="noreferrer noopener" className={pill}>
                Ask Supplier
              </a>
            ) : null}
            {productUrl ? (
              <a href={productUrl} target="_blank" rel="noreferrer noopener" className={pill}>
                Supplier&apos;s Page for This Product
                <ArrowUpRight aria-hidden className="size-4" />
              </a>
            ) : null}
          </div>
        </div>
        {facts.length ? (
          <dl className={cn("grid gap-3", FACT_COLUMNS[Math.min(facts.length, 4) - 1])}>
            {facts.map((f) => (
              <div key={f.label} className="min-w-0 rounded-xl bg-muted/60 px-4 py-3.5">
                <dt className={small}>{f.label}</dt>
                <dd className="mt-1 text-[15px] break-words">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </Panel>
  );
}

/** A row of product tiles, such as Shop the Look or Also From This Supplier. Left out when empty. */
export function ProductRow({ id, title, description, products, action, guide }: { id?: string; title: string; description?: string; products: ProductCard[]; action?: ReactNode; guide?: string }) {
  if (!products.length) return null;
  return (
    <Panel id={id} className="rise scroll-mt-8" title={title} description={description} action={action} data-guide={guide}>
      <ul aria-label={title} className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
        {products.map((p) => {
          const picture = productPicture(p, "tile");
          return (
            <li key={p.id}>
              <Link href={`/catalogue/${p.id}`} className="group block">
                {picture ? (
                  <CataloguePicture picture={picture} alt="" className="aspect-square w-full rounded-2xl bg-white object-contain p-3 ring-1 ring-foreground/[0.06] transition-transform duration-500 group-hover:-translate-y-0.5" />
                ) : (
                  <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">No Picture</span>
                )}
                <span className="mt-2 block text-sm font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{p.name}</span>
                <span className="block truncate text-sm text-muted-foreground">{[p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", ")}</span>
                <span className="block text-sm">{formatPriceRange(p.minRetailCents, p.maxRetailCents, p.variantCount)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Used In Projects: each item on a project that has this product as an option, chosen ones marked. Studio only. */
export function UsedInProjects({ uses }: { uses: UsedIn[] }) {
  if (!uses.length) return null;
  return (
    <Panel className="rise" title="Used In Projects" description="Items on your projects that have this product as an option." data-guide="catalogue.product-used-in" flush>
      <ul aria-label="Used In Projects" className="divide-y divide-border/70">
        {uses.map((u, i) => (
          <li key={`${u.projectId}-${u.itemName}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 py-3.5 sm:px-8">
            <div className="min-w-0">
              <Link href={`/projects/${u.projectId}/schedule`} className="font-medium hover:underline hover:underline-offset-4">
                {u.projectName}
              </Link>
              <p className={small}>
                {u.roomName}, {u.itemName}
                {u.option && u.option !== "Standard" ? `, ${u.option}` : ""}
              </p>
            </div>
            <span className={cn("text-[13px]", u.selected ? "font-medium" : "text-muted-foreground")}>{u.selected ? "Selected" : "An option"}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const W = 320;
const H = 72;
const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" });

/** A small line of one option's retail price over time, with the first and latest prices named. Left out under two prices. */
export function PriceSparkline({ points, option }: { points: PricePoint[]; option: string | null }) {
  const xy = sparkline(points, W, H);
  if (!xy.length) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const change = last.cents - first.cents;
  return (
    <figure data-guide="catalogue.product-price-line" className="grid gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">Retail Price Over Time{option && option !== "Standard" ? `, ${option}` : ""}</span>
        <span className="text-muted-foreground">{change === 0 ? "No change overall" : `${change > 0 ? "Up" : "Down"} ${formatMoney(Math.abs(change))} since ${dayFormat.format(first.at)}`}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Retail price from ${formatMoney(first.cents)} on ${dayFormat.format(first.at)} to ${formatMoney(last.cents)} on ${dayFormat.format(last.at)}`} className="h-20 w-full max-w-xl overflow-visible text-foreground">
        <line x1={0} x2={W} y1={H - 1} y2={H - 1} className="stroke-border" strokeWidth={1} />
        <polyline points={xy.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {xy.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r={10} fill="transparent">
              <title>{`${dayFormat.format(points[i].at)}: ${formatMoney(points[i].cents)}`}</title>
            </circle>
            {i === 0 || i === xy.length - 1 ? <circle cx={p.x} cy={p.y} r={4} className="fill-card" stroke="currentColor" strokeWidth={2} /> : null}
          </g>
        ))}
      </svg>
      <div className="flex max-w-xl justify-between text-[13px] text-muted-foreground">
        <span>{formatMoney(first.cents)}</span>
        <span>{formatMoney(last.cents)}</span>
      </div>
    </figure>
  );
}
