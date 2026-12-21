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
import { StuckButton } from "@/components/learn/stuck-button";
import { ProductFacts } from "@/components/catalogue/product-facts";
import { ProductGallery } from "@/components/catalogue/product-gallery";
import { AboutThisPiece, pill, PriceSparkline, ProductRow, SupplierCard, UsedInProjects } from "@/components/catalogue/product-detail-sections";
import { routeHelp } from "@/content/help/registry";
import { leadDaysFromText } from "@/lib/catalogue/alternatives";
import { dimensionsText, leadTimeText, pricePoints, profileRows, scaleNote, updatedText, type DetailVariant } from "@/lib/catalogue/product-detail";
import { alsoFromSupplier, lastSupplierUpdate, loadGallery, loadProfile, shopTheLook, usedInProjects } from "@/lib/catalogue/product-page";
import { wholeSummary } from "@/lib/catalogue/profile";
import { isFlat } from "@/lib/plans/layout";
import { loadSupplierAddresses } from "@/lib/suppliers/address";
import { supplierLocation } from "@/lib/suppliers/location";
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
import { findProduct, recordTitle } from "@/lib/metadata/records";
import { formatTimestamp } from "@/lib/format";
import { formatMoney, formatPercent, moneyInputValue } from "@/lib/pricing/money";
import { basisLabels, marginAtRetail, tradeCost } from "@/lib/pricing/trade";
import { cn } from "@/lib/utils";
import { formatSupplierPrice, isPriceOnApplication } from "@/lib/pricing/poa";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";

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
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const canAdd = can(actor, "projects.manage");
  const canSeeCosts = can(actor, "projects.view_costs");
  const [rules, similar, alternatives, projects, starred, collections, memberOf, [clip], logos, addresses, gallery, profile, updatedAt, lookPieces, sameSupplier, uses] = await Promise.all([
    listRules(ctx.studio.id, supplier.id),
    moreLikeThis(ctx.studio.id, product.id, 8).catch(() => []),
    // The rows below the facts are extras, so the page still opens if any of them cannot be found.
    findAlternatives(ctx.studio.id, product.id).catch(() => ({ cheaper: [], faster: [] })),
    listProjectsForPicker(ctx.studio.id),
    isFavourite(ctx.studio.id, product.id),
    listCollections(ctx.studio.id),
    collectionsOf(ctx.studio.id, product.id),
    db
      .select({ via: productClips.via, addedByName: productClips.addedByName, leadTime: productClips.leadTime })
      .from(productClips)
      .where(and(eq(productClips.studioId, ctx.studio.id), eq(productClips.productId, product.id)))
      .limit(1),
    loadSupplierLogos(ctx.studio.id, [supplier.id]),
    loadSupplierAddresses(ctx.studio.id, [supplier.id]).catch(() => null),
    loadGallery(ctx.studio.id, product),
    loadProfile(ctx.studio.id, product.id),
    lastSupplierUpdate(ctx.studio.id, supplier.id),
    shopTheLook(ctx.studio.id, product.id),
    alsoFromSupplier(ctx.studio.id, supplier.id, product.id),
    canAdd ? usedInProjects(ctx.studio.id, product.id) : Promise.resolve([]),
  ]);

  // Pictures are only shown from our stored copy. Any not copied yet are queued for copying.
  queuePictureCopies(ctx.studio.id, [product, ...similar]);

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
  // Add to Room sits where it is seen without scrolling: under the key facts on a wide screen, and as a bar fixed to
  // the bottom on a phone.
  const addProduct = canAdd && !product.discontinuedAt ? { id: product.id, name: product.name, productType: product.productType ?? null, variants: variants.map((v) => ({ id: v.id, name: v.name, retail: formatSupplierPrice(v.retailCents) })) } : null;
  const variantName = (id: string) => variants.find((v) => v.id === id)?.name ?? "";

  // Each option with its cost worked out on the server, so the key facts can switch between them without asking again.
  const costs = new Map(variants.map((v) => [v.id, tradeCost({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules })]));
  const detailVariants: DetailVariant[] = variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, available: v.available, retailCents: v.retailCents, costCents: canSeeCosts ? (costs.get(v.id)?.costCents ?? null) : null }));
  const placeable = profile ? profile.placeable : product.placeable;
  const leadDays = leadDaysFromText(clip?.leadTime) ?? supplier.leadTimeDays ?? null;
  const location = addresses ? supplierLocation(addresses[supplier.id]) : null;
  const typeName = product.productType ? productTypeName(product.productType) : product.category;
  // Ask Supplier opens the stock check for this supplier on the latest project using the product, or else an email.
  const askHref = canAdd && uses[0] ? `/projects/${uses[0].projectId}/orders#supplier-${supplier.id}` : supplier.orderEmail ? `mailto:${supplier.orderEmail}?subject=${encodeURIComponent(`Stock and price: ${product.name}${variants[0]?.sku ? ` (${variants[0].sku})` : ""}`)}` : null;
  const lineVariant = variants.find((v) => pricePoints(history, v.id).length > 1) ?? null;
  const article = routeHelp["/catalogue/[productId]"];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: product.name }]} />
        <div data-guide="page.actions" className="rise mb-6 flex items-center gap-3 text-sm">
          {article ? <StuckButton article={article} /> : null}
        </div>
      </div>

      {product.discontinuedAt ? (
        <p role="alert" className="rise mb-6 rounded-2xl bg-destructive/10 px-6 py-4 font-medium text-destructive">
          The supplier stopped listing this product on {formatTimestamp(product.discontinuedAt)}. Check with them before using it.
        </p>
      ) : null}

      {addProduct ? <PhoneAddToRoomBar product={addProduct} /> : null}

      <div className="grid items-start gap-6 sm:gap-8 lg:grid-cols-12">
        <div className="rise min-w-0 lg:sticky lg:top-8 lg:col-span-7">
          <ProductGallery items={gallery} name={product.name} />
        </div>

        <div className="grid min-w-0 content-start gap-6 sm:gap-8 lg:col-span-5">
          <ProductFacts
            heading={
              <div data-guide="page.title" className="grid gap-3">
                <Link href={`/suppliers/${supplier.id}`} className="inline-flex items-center gap-2 self-start text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                  {logos ? <SupplierLogo name={supplier.name} mark={logos[supplier.id] ?? { src: null, background: null }} size={24} /> : null}
                  {supplier.name}
                </Link>
                <h1 className="text-[2.25rem] leading-[1.05] break-words sm:text-[2.75rem]">{product.name}</h1>
                {[product.brand && product.brand !== supplier.name ? product.brand : null, typeName].filter(Boolean).length ? <p className="text-[15px] text-muted-foreground">{[product.brand && product.brand !== supplier.name ? product.brand : null, typeName].filter(Boolean).join(", ")}</p> : null}
              </div>
            }
            variants={detailVariants}
            canSeeCosts={canSeeCosts}
            dimensions={dimensionsText(product)}
            scale={scaleNote(product, placeable, isFlat(`${product.productType ?? ""} ${product.name}`))}
            leadTime={leadTimeText(clip?.leadTime, leadDays)}
            discontinued={Boolean(product.discontinuedAt)}
            actions={
              <>
                <FavouriteButton productId={product.id} name={product.name} on={starred} variant="button" />
                <Link href={`/catalogue/similar?product=${product.id}`} className={pill}>
                  Find Similar
                </Link>
                {lookPieces.length ? (
                  <a href="#shop-the-look" className={pill}>
                    Shop the Look
                  </a>
                ) : null}
                <RequestSampleButton source={{ productId: product.id }} description="Fabric or finish sample" title={product.name} projects={projects} />
              </>
            }
          />
          {collections.length ? <CollectionPicker productId={product.id} collections={collections.map((c) => ({ id: c.id, name: c.name }))} memberOf={[...memberOf]} /> : null}
          {addProduct ? <AddToRoomCard product={addProduct} className="max-sm:hidden" /> : null}
        </div>
      </div>

      <div className="mt-10 grid gap-6 sm:mt-12 sm:gap-8">
        <AboutThisPiece summary={wholeSummary(profile?.summary) || null} rows={profileRows(profile)} />

        <SupplierCard
          supplier={{
            id: supplier.id,
            name: supplier.name,
            mark: logos ? (logos[supplier.id] ?? { src: null, background: null }) : null,
            location,
            website: supplier.website,
            discount: canSeeCosts && supplier.defaultDiscountBps > 0 ? `${formatPercent(supplier.defaultDiscountBps)} off retail` : null,
            leadTime: leadTimeText(null, supplier.leadTimeDays),
            freight: supplier.freightNote,
            contactName: supplier.contactName,
            email: supplier.orderEmail,
            phone: supplier.phone,
            updated: updatedAt ? updatedText(updatedAt) : null,
          }}
          askHref={askHref}
          productUrl={product.url}
        />

        {alternatives.cheaper.length || alternatives.faster.length ? (
          <div className="rise rounded-2xl bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8">
            <SimilarRows alternatives={alternatives} canAddToRoom={canAdd} />
          </div>
        ) : null}

        <ProductRow
          title="Similar"
          description="The closest looks in your catalogue, matched on pictures, description and words."
          products={similar}
          guide="catalogue.product-similar"
          action={
            <Link href={`/catalogue/similar?product=${product.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
              See All and Filter
            </Link>
          }
        />
        <ProductRow id="shop-the-look" title="Shop the Look" description="Other kinds of pieces with the same look, to finish the room." products={lookPieces} guide="catalogue.product-look" />
        <ProductRow
          title="Also From This Supplier"
          products={sameSupplier}
          action={
            <Link href={`/catalogue?supplier=${supplier.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
              See All
            </Link>
          }
        />
        <UsedInProjects uses={uses} />

        <Panel
          className="rise"
          title={
            <span className="flex items-center gap-2">
              Prices and Margin <HelpTip tip="product.cost" />
            </span>
          }
          description="Every option, with how its cost is worked out. Set prices by hand here."
        >
          <ul className="grid gap-5 lg:grid-cols-2">
            {variants.map((v) => {
              const cost = costs.get(v.id)!;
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

        {history.length ? (
          <Panel className="rise overflow-hidden" title="Price History" flush>
            {lineVariant ? (
              <div className="px-6 pt-1 pb-5 sm:px-8">
                <PriceSparkline points={pricePoints(history, lineVariant.id)} option={variants.length > 1 ? lineVariant.name : null} />
              </div>
            ) : null}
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

        <dl aria-label="Catalogue record" className="rise grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8 lg:grid-cols-4">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
              <dd className="mt-1 text-[15px] font-medium">{f.value}</dd>
              <dd className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{f.detail}</dd>
            </div>
          ))}
        </dl>
      </div>

      <ProductSource studioId={ctx.studio.id} productId={product.id} productName={product.name} url={product.url} />

      <Panel className="rise mt-6 sm:mt-8" title="Details">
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
    </>
  );
}
