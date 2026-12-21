import type { Metadata } from "next";
import { Heart } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { cookies } from "next/headers";
import { AddProductsMenu } from "@/components/catalogue/add-products-menu";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { SupplierUpdates } from "@/components/catalogue/supplier-updates";
import { CatalogueBrowser } from "@/components/catalogue/browser";
import { CatalogueFilters } from "@/components/catalogue/filters";
import { PageHeader } from "@/components/shell/page-header";
import { PhotoSearch } from "@/components/sourcing/photo-search";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { cachedMarginSettings, cachedProductTypes, cachedRules, cachedSupplierOptions } from "@/lib/catalogue/cached";
import { PRODUCT_TYPES } from "@/lib/catalogue/product-types";
import { countWithoutSizes, listProducts } from "@/lib/catalogue/queries";
import { db } from "@/lib/db";
import { rooms, roomSlots } from "@/lib/db/schema";
import { pieceToFind } from "@/lib/schemes/queries";
import { cachedSupplierLogos } from "@/lib/suppliers/logo";
import { loadUpdateStatus } from "@/lib/scraping/updates";
import { countOpenAlertsForStudio } from "@/lib/sourcing/alerts-server";
import { startSearch } from "@/lib/catalogue/search";
import { loadRoomContext, styleClosenessFor } from "@/lib/catalogue/room-context";
import type { RoomRanking } from "@/lib/catalogue/room-fit";
import { RoomContextBar } from "@/components/catalogue/room-context-bar";
import { COST_SORTS, DEFAULT_PAGE_SIZE, hasSize, isAddedKey, isPageSize, isShape, isSortKey, parseCmField, parseView, VIEW_COOKIE, type SizeLimits, type SortKey } from "@/lib/catalogue/search-query";
import { catalogueFacets } from "@/lib/catalogue/facet-queries";
import { formatList, parseList, priceFromParams } from "@/lib/catalogue/facets";
import { catalogueMarginTargetBps } from "@/lib/pricing/guardrail";
import { BlendedResults, CatalogueResults, type ResultsView } from "./results";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Catalogue" };

type Search = {
  q?: string;
  supplier?: string;
  type?: string;
  status?: string;
  colour?: string;
  material?: string;
  min?: string;
  max?: string;
  // Include Price on Application products when a price range is set.
  poa?: string;
  shape?: string;
  wmin?: string;
  wmax?: string;
  dmin?: string;
  dmax?: string;
  hmin?: string;
  hmax?: string;
  sort?: string;
  page?: string;
  per?: string;
  added?: string;
  updated?: string;
  fav?: string;
  // From Find a Product on a scheme: the piece to choose a product for.
  piece?: string;
  scheme?: string;
  project?: string;
  // From Browse the Catalogue on an item in Selections: the room and item to add products to.
  room?: string;
  slot?: string;
  // Searching for a room from anywhere: ?project=&room=&item=, the item being optional.
  item?: string;
  // Show Only What Fits, when searching for a room.
  fits?: string;
  // From the supplier update summary: open See Details. Kept out of every other link on the page.
  updates?: string;
};

// Size fields are in centimetres in the address and millimetres in the query. A range typed backwards is swapped.
const sizeRange = (lo: string | undefined, hi: string | undefined) => {
  const a = parseCmField(lo?.slice(0, 8));
  const b = parseCmField(hi?.slice(0, 8));
  return a != null && b != null && a > b ? { min: b, max: a } : { min: a, max: b };
};

async function CataloguePage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requirePermission("suppliers.manage");
  const [{ updates: updatesParam, ...search }, jar] = await Promise.all([searchParams, cookies()]);
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const showCosts = can(actor, "projects.view_costs");
  // How this person last had the catalogue set out. The address wins when it names an order or a page size.
  const remembered = parseView(jar.get(VIEW_COOKIE)?.value);
  const allowed = (value: unknown): value is SortKey => isSortKey(value) && (showCosts || !COST_SORTS.includes(value));
  const supplierId = z.uuid().safeParse(search.supplier).success ? search.supplier : undefined;
  // Came from Find a Product on a scheme: name the piece, and offer Use for This Piece on each product.
  const uuid = z.uuid();
  const pieceTarget =
    can(actor, "projects.manage") && uuid.safeParse(search.piece).success && uuid.safeParse(search.scheme).success && uuid.safeParse(search.project).success
      ? await pieceToFind(ctx.studio.id, search.project!, search.scheme!, search.piece!)
      : null;
  const forPiece = pieceTarget ? { projectId: search.project!, schemeId: search.scheme!, pieceId: search.piece!, pieceName: pieceTarget.name, roomName: pieceTarget.roomName } : null;
  // Came from an item in Selections: the + on each product adds it to that item in one click. ?item= names it too.
  const slotParam = search.slot ?? search.item;
  const slotTarget =
    !forPiece && can(actor, "projects.manage") && uuid.safeParse(slotParam).success && uuid.safeParse(search.room).success && uuid.safeParse(search.project).success
      ? ((
          await db
            .select({ slotName: roomSlots.name, roomName: rooms.name })
            .from(roomSlots)
            .innerJoin(rooms, eq(roomSlots.roomId, rooms.id))
            .where(and(eq(roomSlots.studioId, ctx.studio.id), eq(roomSlots.projectId, search.project!), eq(roomSlots.roomId, search.room!), eq(roomSlots.id, slotParam!)))
            .limit(1)
        )[0] ?? null)
      : null;
  const forSlot = slotTarget ? { projectId: search.project!, roomId: search.room!, slotId: slotParam!, roomName: slotTarget.roomName, slotName: slotTarget.slotName } : null;
  // Searching for a room: from an item in Selections, a scheme piece, or ?project=&room=&item=. Each room is read
  // with the studio's id, so another studio's room is never found.
  const roomTarget = forSlot
    ? { projectId: forSlot.projectId, roomId: forSlot.roomId, slotId: forSlot.slotId }
    : forPiece && pieceTarget
      ? { projectId: forPiece.projectId, roomId: pieceTarget.roomId, slotId: null, quantity: pieceTarget.quantity }
      : can(actor, "projects.manage") && uuid.safeParse(search.project).success && uuid.safeParse(search.room).success
        ? { projectId: search.project!, roomId: search.room!, slotId: null }
        : null;
  const roomContext = roomTarget ? await loadRoomContext(ctx.studio.id, roomTarget) : null;
  const fitsOnly = Boolean(roomContext) && search.fits === "1";
  const q = search.q?.trim().slice(0, 100) ?? "";
  const filter = {
    supplierId,
    productType: search.type?.slice(0, 40),
    status: search.status === "discontinued" ? ("discontinued" as const) : ("current" as const),
    // Comma separated lists of colour families, known materials and custom values (lib/catalogue/facets.ts).
    colour: formatList(parseList(search.colour?.slice(0, 600))),
    material: formatList(parseList(search.material?.slice(0, 600))),
    ...priceFromParams(search.min, search.max),
    includePoa: search.poa === "1",
    shape: isShape(search.shape) ? search.shape : null,
    size: { width: sizeRange(search.wmin, search.wmax), depth: sizeRange(search.dmin, search.dmax), height: sizeRange(search.hmin, search.hmax) } satisfies SizeLimits,
    favouritesOnly: search.fav === "1",
    added: isAddedKey(search.added) ? search.added : null,
    updatedRecently: search.updated === "7d",
    // With no order named: the closest matches for a search or for a room, otherwise the remembered order, or the newest products first.
    sort: allowed(search.sort) ? search.sort : q || roomContext ? ("best" as const) : allowed(remembered.sort) ? remembered.sort : ("newest" as const),
    page: Math.max(1, Math.floor(Number(search.page)) || 1),
    pageSize: isPageSize(Number(search.per)) ? Number(search.per) : (remembered.per ?? DEFAULT_PAGE_SIZE),
  };
  // For a room, the discount rules price each product for the budget, and the nearest looks to the room's style score
  // its look. Both are read before the products, since Best Match orders by them.
  const [roomRules, closeness] = roomContext ? await Promise.all([cachedRules(ctx.studio.id), styleClosenessFor(ctx.studio.id, roomContext.styleVector)]) : [[], new Map<string, number>()];
  const room: RoomRanking | null = roomContext ? { size: roomContext.size, budget: roomContext.budget, policy: roomContext.policy, rules: roomRules, closeness, fitsOnly } : null;
  const ranked = { ...filter, room };
  // The lists for the filters, the discount rules and the margin figure are cached per studio (lib/catalogue/cached.ts).
  // A search shows its text matches first, and blends in look-alike matches when the words' vector arrives.
  const [suppliers, categories, rules, marginSettings, found, logos, updates, openAlerts] = await Promise.all([
    cachedSupplierOptions(ctx.studio.id),
    cachedProductTypes(ctx.studio.id),
    cachedRules(ctx.studio.id),
    // Margins are only shown to people who see costs, so only they need the studio's margin figure.
    showCosts ? cachedMarginSettings(ctx.studio.id) : Promise.resolve(null),
    q ? startSearch(ctx.studio.id, { ...ranked, q }) : listProducts(ctx.studio.id, ranked).then((first) => ({ first: { ...first, parsed: null }, blended: null })),
    // Each supplier's logo, a small tile beside its name on the cards. Null until logos are set up.
    cachedSupplierLogos(ctx.studio.id),
    // The latest supplier update round, for the banner at the top. A problem reading it never stops the catalogue.
    loadUpdateStatus(ctx.studio.id).catch(() => null),
    // Open price and stock alerts, counted on their tab.
    countOpenAlertsForStudio(ctx.studio.id).catch(() => 0),
  ]);
  // Cards whose picture has not been copied yet show a placeholder. Ask the pipeline to copy those pictures.
  queuePictureCopies(ctx.studio.id, found.first.rows);
  // How many products a size field leaves out for having no size on file. Only without words, where it is exact.
  // It follows the results in, so the products never wait for the count.
  // How many products each Colour and Material choice would show with the other filters. Sent on to the filter bar
  // unawaited, so the results never wait for the counts.
  const { supplierId: sid, productType, status, colour, material, minCents, maxCents, includePoa, shape, size, favouritesOnly, added, updatedRecently } = filter;
  const facets = suppliers.length ? catalogueFacets(ctx.studio.id, { supplierId: sid, productType, status, colour, material, minCents, maxCents, includePoa, shape, size, favouritesOnly, added, updatedRecently, q }) : null;
  const withoutSizes = !q && hasSize(filter.size) ? countWithoutSizes(ctx.studio.id, filter) : null;
  const typeOptions = PRODUCT_TYPES.filter((t) => categories.includes(t.key)).map((t) => ({ key: t.key, name: t.name }));
  const supplierOptions = suppliers.map((s) => ({ id: s.id, name: s.name }));
  // The same address with Favourites Only switched the other way, back on the first page.
  const favLink = (() => {
    const params = new URLSearchParams(Object.entries(search).filter(([key, v]) => v && key !== "page" && key !== "fav") as [string, string][]);
    if (!filter.favouritesOnly) params.set("fav", "1");
    const query = params.toString();
    return query ? `/catalogue?${query}` : "/catalogue";
  })();
  const results: ResultsView = {
    q,
    pageSize: filter.pageSize,
    showCosts,
    canAddToRoom: can(actor, "projects.manage"),
    rules,
    // A card's margin stands out only when it falls below the studio's "warn below" figure, or 25% when none is set.
    targetMarginBps: catalogueMarginTargetBps(marginSettings),
    productTypeChosen: Boolean(filter.productType),
    shapeChosen: Boolean(filter.shape),
    sizeFiltered: hasSize(filter.size),
    suggestions: PRODUCT_TYPES.filter((t) => categories.includes(t.key) && t.placeable).slice(0, 6).map((t) => ({ key: t.key, name: t.name })),
    forPiece,
    forSlot,
    logos,
    room,
  };
  // The same address without the room, or with Show Only What Fits switched the other way, back on the first page.
  const roomLinks = (() => {
    if (!roomContext) return null;
    const ROOM_KEYS = ["project", "room", "item", "slot", "piece", "scheme", "fits", "page"];
    const keep = (drop: string[]) => new URLSearchParams(Object.entries(search).filter(([key, v]) => v && !drop.includes(key)) as [string, string][]);
    const href = (params: URLSearchParams) => (params.toString() ? `/catalogue?${params}` : "/catalogue");
    const fits = keep(["fits", "page"]);
    if (!fitsOnly) fits.set("fits", "1");
    return { clear: href(keep(ROOM_KEYS)), fits: href(fits) };
  })();
  // Each search gets its own boundary, so a new search shows its text matches at once rather than waiting for the blend.
  const searchKey = JSON.stringify(search);
  const sizeNote = withoutSizes ? (
    <Suspense key={searchKey} fallback={null}>
      <WithoutSizes count={withoutSizes} />
    </Suspense>
  ) : null;

  return (
    <>
      <PageHeader title="Catalogue" intro="Every product from your suppliers, with what it costs you and what you keep." route="/catalogue">
        {suppliers.length ? <PhotoSearch types={typeOptions} suppliers={supplierOptions} /> : null}
        <AddProductsMenu />
      </PageHeader>

      {suppliers.length === 0 ? (
        <div className="rise border border-border bg-card p-8">
          <h2 className="text-2xl">Add a Supplier First</h2>
          <p className="mt-2 max-w-xl text-muted-foreground">Products belong to a supplier, so their trade discount can be applied.</p>
          <Link href="/suppliers/new" className="mt-6 inline-block bg-primary px-5 py-2.5 text-primary-foreground">
            Add Supplier
          </Link>
        </div>
      ) : (
        <CatalogueBrowser>
          {updates ? <SupplierUpdates initial={updates} canManage={can(actor, "studio.manage_team")} variant="banner" initialOpen={updatesParam === "open"} /> : null}
          {forPiece && pieceTarget ? (
            <div role="note" data-guide="catalogue.find-for-piece" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              <p className="text-[15px] leading-relaxed">
                Finding a product for <span className="font-medium">{pieceTarget.name}</span> in the {pieceTarget.schemeName} scheme. Open a product with Quick View, then choose Use for This Piece.
              </p>
              <Link href={`/projects/${forPiece.projectId}/schemes/${forPiece.schemeId}`} className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 hover:bg-muted pointer-coarse:h-11">
                Back to the Scheme
              </Link>
            </div>
          ) : null}
          {forSlot ? (
            <div role="note" data-guide="catalogue.add-for-item" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              <p className="text-[15px] leading-relaxed">
                Adding products to <span className="font-medium">{forSlot.slotName}</span> in the {forSlot.roomName}. Choose the plus on any product to add it in one click.
              </p>
              <Link href={`/projects/${forSlot.projectId}/schedule`} className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 hover:bg-muted pointer-coarse:h-11">
                Back to Selections
              </Link>
            </div>
          ) : null}
          {/* Where to look: the whole catalogue, or the studio's saved favourites, templates and alerts. Favourites Only
              is a switch on this view, so it sits apart at the end. */}
          <CatalogueTabs current="all" alerts={openAlerts}>
            <Link
              href={favLink}
              role="switch"
              aria-checked={filter.favouritesOnly}
              data-guide="catalogue.favourites-only"
              className="mb-2 inline-flex h-8 items-center gap-2 rounded-md px-3 text-[13px] ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-checked:ring-brand/60 aria-checked:text-foreground pointer-coarse:h-11"
            >
              <Heart aria-hidden className={filter.favouritesOnly ? "size-3.5 fill-brand text-brand" : "size-3.5 text-muted-foreground"} strokeWidth={1.8} />
              Favourites Only
            </Link>
          </CatalogueTabs>
          <CatalogueFilters
            suppliers={supplierOptions}
            types={typeOptions}
            sort={filter.sort}
            canSeeCosts={showCosts}
            room={roomContext ? { size: roomContext.size, budget: roomContext.budget, policy: roomContext.policy } : null}
            forSlot={forSlot}
            forPiece={forPiece}
            facets={facets}
            forRoom={roomContext && !forSlot && !forPiece ? { projectId: roomContext.projectId, roomId: roomContext.roomId, roomName: roomContext.roomName } : null}
          />
          {roomContext && roomLinks ? <RoomContextBar context={roomContext} fitsOnly={fitsOnly} clearHref={roomLinks.clear} fitsHref={roomLinks.fits} /> : null}
          {found.blended ? (
            <Suspense key={searchKey} fallback={<CatalogueResults result={found.first} view={results} refining />}>
              <BlendedResults blended={found.blended} first={found.first} view={results} />
            </Suspense>
          ) : (
            <CatalogueResults result={found.first} view={results} sizeNote={sizeNote} />
          )}
        </CatalogueBrowser>
      )}
    </>
  );
}

/** "12 products have no size on file.", once counted. */
async function WithoutSizes({ count }: { count: Promise<number> }) {
  const n = await count.catch(() => 0);
  return n ? ` ${n === 1 ? "1 product has" : `${n.toLocaleString("en-AU")} products have`} no size on file.` : null;
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof CataloguePage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="grid" />}>
      <CataloguePage {...props} />
    </Suspense>
  );
}
