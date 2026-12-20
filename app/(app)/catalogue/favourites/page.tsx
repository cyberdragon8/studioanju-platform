import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { FavouritesBoard } from "@/components/sourcing/favourites-board";
import { requirePermission } from "@/lib/auth/session";
import { productTypeName } from "@/lib/catalogue/product-types";
import { formatDimensions } from "@/lib/catalogue/search-query";
import { productPicture } from "@/lib/catalogue/picture-src";
import { formatMoney } from "@/lib/pricing/money";
import { getCollection, listCollections, listFavouriteCards } from "@/lib/sourcing/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Favourites" };

export default async function FavouritesPage({ searchParams }: { searchParams: Promise<{ collection?: string }> }) {
  const ctx = await requirePermission("suppliers.manage");
  const { collection } = await searchParams;
  const current = z.uuid().safeParse(collection).success ? await getCollection(ctx.studio.id, collection!) : null;
  const [collections, cards] = await Promise.all([listCollections(ctx.studio.id), listFavouriteCards(ctx.studio.id, current?.id ?? null)]);

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Favourites" }]} />
      <div>
        <PageHeader eyebrow="Sourcing" title="Favourites" intro="The products your studio comes back to. Star a product anywhere in the catalogue, and group favourites into collections." route="/catalogue/favourites">
          <Link href="/catalogue?fav=1" className="underline underline-offset-4">
            Search Within Favourites
          </Link>
        </PageHeader>
        <CatalogueTabs current="favourites" />
      </div>
      <FavouritesBoard
        current={current ? { id: current.id, name: current.name } : null}
        collections={collections.map((c) => ({ id: c.id, name: c.name, products: Number(c.products) }))}
        cards={cards.map((p) => ({
          id: p.id,
          name: p.name,
          image: productPicture(p, "thumb"),
          detail: [p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", "),
          size: formatDimensions(p.widthMm, p.depthMm, p.heightMm),
          price: p.minRetailCents == null ? null : `${p.variantCount > 1 && p.maxRetailCents !== p.minRetailCents ? "From " : ""}${formatMoney(p.minRetailCents)}`,
          discontinued: Boolean(p.discontinuedAt),
          collectionIds: p.collectionIds,
        }))}
      />
    </>
  );
}
