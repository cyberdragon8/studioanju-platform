import { ArrowUpRight } from "lucide-react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AddToRoomCard, PhoneAddToRoomBar } from "@/components/catalogue/add-to-room";
import { ProductForm, VariantPriceForm } from "@/components/catalogue/product-form";
import { ProductSource } from "@/components/clipper/product-source";
import { RequestSampleButton } from "@/components/finishes/sample-request-form";
import { HelpTip } from "@/components/help-tip";
import { PageHeader } from "@/components/shell/page-header";
import { CollectionPicker, FavouriteButton } from "@/components/sourcing/favourite-button";
import { Panel, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { and, eq } from "drizzle-orm";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { loadSupplierLogos } from "@/lib/suppliers/logo";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { db } from "@/lib/db";
import { productClips } from "@/lib/db/schema";
import { productTypeName } from "@/lib/catalogue/product-types";
import { listRules } from "@/lib/catalogue/queries";
import { moreLikeThis } from "@/lib/catalogue/search";
import { findAlternatives } from "@/lib/catalogue/alternatives-query";
import { SimilarRows } from "@/components/catalogue/similar-rows";
import { listProjectsForPicker } from "@/lib/finishes/queries";
import { collectionsOf, isFavourite, listCollections } from "@/lib/sourcing/queries";
import { productPicture } from "@/lib/catalogue/picture-src";
import { CataloguePicture } from "@/components/catalogue/catalogue-picture";
import { findProduct, recordTitle } from "@/lib/metadata/records";
import { formatTimestamp } from "@/lib/format";
import { formatMoney, formatPercent, moneyInputValue } from "@/lib/pricing/money";
import { basisLabels, marginAtRetail, tradeCost } from "@/lib/pricing/trade";
import { cn } from "@/lib/utils";
import { formatPriceRange, formatSupplierPrice, isPriceOnApplication } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ productId: string }> }): Promise<Metadata> {
  return recordTitle("suppliers.manage", (await params).productId, findProduct, (found) => found.product.name, "Product");
}

const sourceText = { manual: "entered by hand", csv: "from a price list", scrape: "from the supplier's website" };
const addedHow = { manual: "Added by hand", csv: "From a price list", scrape: "By supplier import" };

export default async function ProductPage({ params }: { params: Promise<{ productId: string }> }) {
  const ctx = await requirePermission("suppliers.manage");
  const { productId } = await params;
  const found = z.uuid().safeParse(productId).success ? await findProduct(ctx.studio.id, productId) : null;
  if (!found) notFound();
  const { product, supplier, variants, history } = found;
  const [rules, similar, alternatives, projects, starred, collections, memberOf, [clip], logos] = await Promise.all([
    listRules(ctx.studio.id, supplier.id),
    moreLikeThis(ctx.studio.id, product.id, 8),
    // The two rows are extras, so the page still opens if they cannot be found.
    findAlternatives(ctx.studio.id, product.id).catch(() => ({ cheaper: [], faster: [] })),
    listProjectsForPicker(ctx.studio.id),
    isFavourite(ctx.studio.id, product.id),
    listCollections(ctx.studio.id),
    collectionsOf(ctx.studio.id, product.id),
    db.select({ via: productClips.via, addedByName: productClips.addedByName }).from(productClips).where(and(eq(productClips.studioId, ctx.studio.id), eq(productClips.productId, product.id))).limit(1),
    loadSupplierLogos(ctx.studio.id, [supplier.id]),
  ]);

  // The record's dates. A change to an option's price, stock or name counts as an update to the product.
  const lastUpdated = new Date(Math.max(product.updatedAt.getTime(), ...variants.map((v) => v.updatedAt.getTime())));
  // A price is recorded when an option is first priced and each time it changes, so a record with an older one
  // before it for the same option is a change. History is newest first.
  const priceChange = history.flatMap((h, i) => {
    const before = history.slice(i + 1).find((o) => o.variantId === h.variantId);
    return before ? [{ at: h.capturedAt, variantId: h.variantId, ...(before.retailCents !== h.retailCents ? { from: before.retailCents, to: h.retailCents, kind: "" } : { from: before.tradeCents, to: h.tradeCents, kind: " trade" }) }] : [];
  })[0];
  const facts = [
    { label: "Added", value: formatTimestamp(product.createdAt), detail: clip ? `${clip.via === "clipper" ? "With the Web Clipper" : "From a link"}, by ${clip.addedByName}` : addedHow[product.source] },
    { label: "Last Updated", value: formatTimestamp(lastUpdated), detail: lastUpdated.getTime() - product.createdAt.getTime() > 86_400_000 ? "Details, price or stock" : "Not changed since it was added" },
    priceChange
      ? { label: "Last Price Change", value: formatTimestamp(priceChange.at), detail: `${formatSupplierPrice(priceChange.from)} to ${formatSupplierPrice(priceChange.to)}${priceChange.kind}${variants.length > 1 ? `, ${variants.find((v) => v.id === priceChange.variantId)?.name ?? ""}` : ""}` }
      : { label: "Last Price Change", value: "None", detail: "The price has not changed since it was added" },
    { label: "Last Checked by an Import", value: product.lastSeenAt ? formatTimestamp(product.lastSeenAt) : "Never", detail: product.lastSeenAt ? (product.source === "scrape" ? "Seen on the supplier's website" : "Seen in an import or a refresh") : "No import has read this product" },
  ];
  const canAdd = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage");
  // Add to Room sits where it is seen without scrolling: atop the right column on a wide screen, above the picture
  // on an iPad, and as a bar fixed to the bottom on a phone.
  const addProduct = canAdd && !product.discontinuedAt ? { id: product.id, name: product.name, productType: product.productType ?? null, variants: variants.map((v) => ({ id: v.id, name: v.name, retail: formatSupplierPrice(v.retailCents) })) } : null;
  const variantName = (id: string) => variants.find((v) => v.id === id)?.name ?? "";
  // The 1600 and 2400 pixel copies, the browser choosing by screen size and pixel density, fetched ahead of everything else.
  const mainPicture = productPicture(product, "detail");

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: product.name }]} />
      <div>
        <PageHeader
          title={product.name}
          intro={
            <>
              {logos ? <SupplierLogo name={supplier.name} mark={logos[supplier.id] ?? { src: null, background: null }} size={20} className="relative -top-px mr-2" /> : null}
              {[supplier.name, product.brand, product.category].filter(Boolean).join(", ")}
            </>
          }
          route="/catalogue/[productId]"
        >
          <FavouriteButton productId={product.id} name={product.name} on={starred} variant="button" />
          <Link href={`/catalogue/similar?product=${product.id}`} className="inline-flex h-10 items-center rounded-md border border-input bg-card px-5 font-medium transition-colors hover:bg-muted pointer-coarse:h-11">
            Find Similar
          </Link>
          <RequestSampleButton source={{ productId: product.id }} description="Fabric or finish sample" title={product.name} projects={projects} />
          {product.url ? (
            <a href={product.url} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-input bg-card px-5 font-medium transition-colors hover:bg-muted">
              Open on Supplier Site
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          ) : null}
        </PageHeader>
      </div>

      {collections.length ? (
        <div className="rise -mt-6 mb-8">
          <CollectionPicker productId={product.id} collections={collections.map((c) => ({ id: c.id, name: c.name }))} memberOf={[...memberOf]} />
        </div>
      ) : null}

      {product.discontinuedAt ? (
        <p role="alert" className="rise mb-8 rounded-2xl bg-destructive/10 px-6 py-4 font-medium text-destructive">
          The supplier stopped listing this product on {formatTimestamp(product.discontinuedAt)}. Check with them before using it.
        </p>
      ) : null}

      <dl aria-label="Catalogue record" className="rise mb-6 grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:mb-8 sm:px-8 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
            <dd className="mt-1 text-[15px] font-medium">{f.value}</dd>
            <dd className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{f.detail}</dd>
          </div>
        ))}
      </dl>

      {addProduct ? (
        <>
          <AddToRoomCard product={addProduct} className="mb-6 hidden sm:grid lg:hidden" />
          <PhoneAddToRoomBar product={addProduct} />
        </>
      ) : null}
      <div className="grid items-start gap-6 sm:gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <figure className="rise lg:sticky lg:top-8">
          {mainPicture ? (
            <CataloguePicture picture={mainPicture} alt={product.name} priority sizes="(min-width: 1024px) 52vw, 100vw" className="aspect-square w-full rounded-2xl bg-white object-contain p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-10" />
          ) : (
            <div className="flex aspect-square items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#ebe7df,#d9d2c5)] text-sm text-muted-foreground">No image</div>
          )}
          {product.imageBlobPathname || product.imageUrl ? (
            <figcaption className="mt-4 px-1 text-sm leading-relaxed text-muted-foreground">{product.imageBlobPathname ? "The picture is stored in your library." : "The picture is shown from the supplier's site until a copy is stored."}</figcaption>
          ) : null}
        </figure>

        <div className="grid min-w-0 content-start gap-6 sm:gap-8">
          {addProduct ? <AddToRoomCard product={addProduct} className="max-lg:hidden" /> : null}
          <Panel
            className="rise"
            title={
              <span className="flex items-center gap-2">
                Prices and Margin <HelpTip tip="product.cost" />
              </span>
            }
          >
            <ul className="grid gap-5">
              {variants.map((v) => {
                const cost = tradeCost({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules });
                const margin = marginAtRetail(v.retailCents, cost.costCents);
                return (
                  <li key={v.id} className="@container rounded-xl bg-background/60 p-5 ring-1 ring-foreground/[0.06]">
                    <p className="font-medium">
                      {v.name}
                      {v.sku ? <span className="font-normal text-muted-foreground">, code {v.sku}</span> : null}
                      {v.available ? null : <span className="font-normal text-destructive">, out of stock</span>}
                    </p>
                    <dl className="mt-4 grid gap-4 text-sm @md:grid-cols-3">
                      <div>
                        <dt className="text-muted-foreground">Retail</dt>
                        <dd className={cn("mt-1 font-heading leading-none", isPriceOnApplication(v.retailCents) ? "text-xl" : "text-[1.75rem]")}>{formatSupplierPrice(v.retailCents)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Costs You</dt>
                        <dd className={cn("mt-1 font-heading leading-none", cost.costCents == null ? "text-xl" : "text-[1.75rem]")}>{formatSupplierPrice(cost.costCents)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Margin at Retail</dt>
                        <dd className="mt-1 font-heading text-[1.75rem] leading-none text-brand">{margin ? `${formatMoney(margin.marginCents)} (${formatPercent(margin.marginBps)})` : "Not set"}</dd>
                      </div>
                    </dl>
                    <p className="mb-5 mt-3 text-sm text-muted-foreground">
                      Cost based on: {basisLabels[cost.basis]}
                      {cost.discountBps ? `, ${formatPercent(cost.discountBps)} off retail` : ""}. Prices include GST.
                    </p>
                    <div className="border-t border-border/70 pt-5">
                      <VariantPriceForm productId={product.id} variantId={v.id} label={v.name} initial={{ retail: moneyInputValue(v.retailCents), trade: moneyInputValue(v.tradeCents) }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>
      </div>

      <ProductSource studioId={ctx.studio.id} productId={product.id} productName={product.name} url={product.url} />

      <div className="mt-6 grid gap-6 sm:mt-8 sm:gap-8">
        {alternatives.cheaper.length || alternatives.faster.length ? (
          <div className="rise rounded-2xl bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8">
            <SimilarRows alternatives={alternatives} canAddToRoom={canAdd} />
          </div>
        ) : null}
        {similar.length ? (
          <Panel
            className="rise"
            title="More Like This"
            description="The closest looks in your catalogue, matched from the product photos."
            action={
              <Link href={`/catalogue/similar?product=${product.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
                See All and Filter
              </Link>
            }
          >
            <ul aria-label="More Like This" className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
              {similar.map((p) => (
                <li key={p.id}>
                  <Link href={`/catalogue/${p.id}`} className="group block">
                    {productPicture(p, "tile") ? (
                      <CataloguePicture picture={productPicture(p, "tile")!} alt="" className="aspect-square w-full rounded-2xl bg-white object-contain p-3 ring-1 ring-foreground/[0.06] transition-transform duration-500 group-hover:-translate-y-0.5" />
                    ) : (
                      <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">No image</span>
                    )}
                    <span className="mt-2 block text-sm font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{p.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{[p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", ")}</span>
                    <span className="block text-sm">{formatPriceRange(p.minRetailCents, p.maxRetailCents, p.variantCount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <Panel className="rise" title="Details">
          <ProductForm
            productId={product.id}
            suppliers={[{ id: supplier.id, name: supplier.name }]}
            initial={{
              supplierId: supplier.id,
              name: product.name,
              brand: product.brand ?? "",
              category: product.category ?? "",
              description: product.description ?? "",
              url: product.url ?? "",
              imageUrl: product.imageUrl ?? "",
              widthMm: product.widthMm == null ? "" : String(product.widthMm),
              depthMm: product.depthMm == null ? "" : String(product.depthMm),
              heightMm: product.heightMm == null ? "" : String(product.heightMm),
              materials: product.materials ?? "",
              colour: product.colour ?? "",
              sku: "",
              retail: "",
              trade: "",
            }}
          />
        </Panel>

        {history.length ? (
          <Panel className="rise overflow-hidden" title="Price History" flush>
            <div className="overflow-x-auto">
              <table className={cn("w-full min-w-[36rem] text-left text-sm", stackTable)}>
                <thead className={stackHead}>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Option</th>
                    <th scope="col">Retail</th>
                    <th scope="col">Trade Price</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody className={stackBody}>
                  {history.map((h) => (
                    <tr key={h.id} className={cn(stackRow, "max-sm:grid-cols-3")}>
                      <td className={cn(stackCell, "font-medium max-sm:col-span-2")}>{formatTimestamp(h.capturedAt)}</td>
                      <td className={cn(stackCell, "max-sm:text-right")}>{variantName(h.variantId)}</td>
                      <td data-label="Retail" className={stackCaption}>{formatSupplierPrice(h.retailCents)}</td>
                      <td data-label="Trade Price" className={stackCaption}>{h.tradeCents == null ? "By discount" : formatSupplierPrice(h.tradeCents)}</td>
                      <td data-label="Source" className={cn(stackCaption, "text-muted-foreground")}>{sourceText[h.source]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
