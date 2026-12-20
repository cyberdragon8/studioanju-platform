import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { pictureLink, pictureLinkKey } from "@/lib/catalogue/picture-links";
import { productPicture } from "@/lib/catalogue/picture-src";
import { db } from "@/lib/db";
import { floorPlans, presentations, products, productVariants, suppliers, type StyleProfileContent } from "@/lib/db/schema";
import { finishesForRender } from "@/lib/finishes/queries";
import { formatDimensions } from "@/lib/format";
import { listInspiration, getStyleProfile } from "@/lib/inspiration/queries";
import { listingsReady } from "@/lib/listings/ready";
import { listSitePhotos } from "@/lib/listings/store";
import { formatMoney } from "@/lib/pricing/money";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import type { RoomJourney } from "@/lib/projects/room-journey";
import { listRooms } from "@/lib/projects/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { listRenders } from "./generate";
import { START_LABELS, startOf, versionNumbers, type RenderSettings, type RenderStart, type StudioProduct } from "./studio";

// Everything the render studio page shows, gathered once on the server and handed to the page as plain data.

export type StudioPicture = { id: string; src: string; label: string };

export type StudioItem = StudioProduct & { materials: string | null; colour: string | null; sizeText: string | null };

export type StudioRoom = {
  id: string;
  name: string;
  size: string | null;
  selected: number;
  journey: RoomJourney | null;
  /** Site photos and room photos of this room. Ids of room photos in Inspiration are kept apart by `kind`. */
  photos: (StudioPicture & { kind: "site" | "photo" })[];
  /** 3D views captured before, each kept with the render it started. */
  views: StudioPicture[];
  styleWords: string[];
  profile: StyleProfileContent | null;
  profileFromProject: boolean;
  items: StudioItem[];
  finishes: string[];
};

export type StudioProductInfo = { variantId: string; productId: string; name: string; supplierName: string; price: string | null; thumb: string | null; hasPicture: boolean; label: string; materials: string | null; colour: string | null };

export type StudioRender = {
  id: string;
  roomId: string;
  status: "generating" | "ready" | "failed";
  error: string | null;
  createdAt: string;
  version: number;
  start: RenderStart;
  startLabel: string;
  notes: string | null;
  settings: RenderSettings | null;
  favourite: boolean;
  hasBase: boolean;
  isChange: boolean;
  src: string;
  srcSet: string | null;
  thumb: string;
  width: number | null;
  height: number | null;
  blur: string | null;
  original: string;
  contentType: string | null;
  references: { label: string; productName: string; supplierName: string | null; variantId: string | null; used: boolean; quantity: number }[];
};

export type RenderStudioData = {
  rooms: StudioRoom[];
  renders: StudioRender[];
  plans: StudioPicture[];
  inspiration: StudioPicture[];
  /** Photos of the home not yet sorted into a room, offered when a room has none of its own. */
  unsortedPhotos: (StudioPicture & { kind: "site" })[];
  viewHref: string | null;
  presentations: { id: string; title: string }[];
  products: Record<string, StudioProductInfo>;
};

const mm = (v: number | null) => (v ? `${v} mm` : null);
const sizeText = (o: { widthMm: number | null; depthMm: number | null; heightMm: number | null }) =>
  [mm(o.widthMm) && `${mm(o.widthMm)} wide`, mm(o.depthMm) && `${mm(o.depthMm)} deep`, mm(o.heightMm) && `${mm(o.heightMm)} high`].filter(Boolean).join(", ") || null;

export async function loadRenderStudio(studioId: string, projectId: string): Promise<RenderStudioData> {
  const [roomRows, schedule, renderRows, inspiration, journeys, sitePhotos, planRows, projectProfile, presentationRows] = await Promise.all([
    listRooms(studioId, projectId),
    loadSchedule(studioId, projectId),
    listRenders(studioId, projectId),
    listInspiration(studioId, projectId),
    loadRoomJourneys(studioId, projectId),
    listingsReady().then((ready) => (ready ? listSitePhotos(studioId, projectId) : [])),
    db
      .select({ id: floorPlans.id, name: floorPlans.name, contentType: floorPlans.sourceContentType, status: floorPlans.status, geometry: floorPlans.geometry })
      .from(floorPlans)
      .where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.projectId, projectId)))
      .orderBy(asc(floorPlans.createdAt)),
    getStyleProfile(studioId, projectId, null),
    db.select({ id: presentations.id, title: presentations.title }).from(presentations).where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, projectId))).orderBy(desc(presentations.updatedAt)),
  ]);

  // Picture links for every product a room shows or a render used.
  const selectedOptions = schedule.rooms.flatMap((room) => room.slots.flatMap((slot) => slot.options.filter((o) => o.selected && o.available && !o.discontinued).map((o) => ({ room, slot, option: o }))));
  const usedVariants = new Set<string>();
  for (const r of renderRows) {
    for (const ref of r.references) if (ref.variantId) usedVariants.add(ref.variantId);
    for (const id of r.settings?.extras ?? []) usedVariants.add(id);
    if (r.settings?.swap?.toVariantId) usedVariants.add(r.settings.swap.toVariantId);
  }
  for (const o of selectedOptions) usedVariants.add(o.option.variantId);
  const productRows = usedVariants.size
    ? await db
        .select({
          variantId: productVariants.id,
          retailCents: productVariants.retailCents,
          id: products.id,
          name: products.name,
          category: products.category,
          materials: products.materials,
          colour: products.colour,
          imageUrl: products.imageUrl,
          imageBlobPathname: products.imageBlobPathname,
          imageThumbPathname: products.imageThumbPathname,
          imageWidth: products.imageWidth,
          imageHeight: products.imageHeight,
          imageBlur: products.imageBlur,
          imageColour: products.imageColour,
          supplierName: suppliers.name,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
        .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, [...usedVariants])))
    : [];
  const key = pictureLinkKey();
  const now = Date.now();
  const productInfo: Record<string, StudioProductInfo> = {};
  for (const p of productRows) {
    productInfo[p.variantId] = {
      variantId: p.variantId,
      productId: p.id,
      name: p.name,
      supplierName: p.supplierName,
      price: p.retailCents == null ? null : formatMoney(p.retailCents),
      thumb: productPicture(p, "tile", key, now)?.src ?? null,
      hasPicture: Boolean(p.imageBlobPathname),
      label: p.category ?? p.name,
      materials: p.materials,
      colour: p.colour,
    };
  }

  const versions = versionNumbers(renderRows);
  const sitePhotoSrc = (id: string) => `/api/site-photos/${id}/image`;
  const inspirationSrc = (id: string) => `/api/inspiration/${id}/image`;

  const rooms: StudioRoom[] = await Promise.all(
    roomRows.map(async (room) => {
      const slots = schedule.rooms.find((r) => r.id === room.id)?.slots ?? [];
      const items: StudioItem[] = slots.flatMap((slot) => {
        const option = slot.options.find((o) => o.selected && o.available && !o.discontinued);
        if (!option) return [];
        const info = productInfo[option.variantId];
        return [
          {
            key: slot.id,
            slotId: slot.id,
            variantId: option.variantId,
            productId: option.productId,
            label: slot.name,
            name: option.productName,
            supplierName: option.supplierName,
            quantity: slot.quantity,
            hasPicture: Boolean(option.imageBlobPathname),
            thumb: info?.thumb ?? option.imageUrl,
            materials: info?.materials ?? null,
            colour: info?.colour ?? null,
            sizeText: sizeText(option),
          },
        ];
      });
      const [own, finishes] = await Promise.all([getStyleProfile(studioId, projectId, room.id), finishesForRender(studioId, projectId, room.id).catch(() => [] as string[])]);
      const profile = own?.content ?? projectProfile?.content ?? null;
      const views = new Map<string, StudioPicture>();
      for (const r of renderRows) {
        if (r.roomId !== room.id || !r.basePathname || startOf(r) !== "view" || views.has(r.basePathname)) continue;
        views.set(r.basePathname, { id: r.id, src: `/api/renders/${r.id}/image?which=base`, label: `3D View, ${new Date(r.createdAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}` });
      }
      return {
        id: room.id,
        name: room.name,
        size: formatDimensions(room.lengthMm, room.widthMm, room.heightMm),
        selected: items.length,
        journey: journeys.get(room.id) ?? null,
        photos: [
          ...sitePhotos.filter((p) => p.tag === "interior" && p.roomId === room.id).map((p, n) => ({ id: p.id, kind: "site" as const, src: sitePhotoSrc(p.id), label: p.caption ?? `${room.name} ${n + 1}` })),
          ...inspiration.filter((i) => i.source === "photo" && i.roomId === room.id).map((i, n) => ({ id: i.id, kind: "photo" as const, src: inspirationSrc(i.id), label: i.title ?? `Room Photo ${n + 1}` })),
        ],
        views: [...views.values()].slice(0, 12),
        styleWords: profile ? [...profile.keywords, ...profile.materials].slice(0, 12) : [],
        profile,
        profileFromProject: !own && Boolean(projectProfile),
        items,
        finishes,
      };
    }),
  );

  const renders: StudioRender[] = renderRows.map((r) => {
    const original = `/api/renders/${r.id}/image`;
    const large = pictureLink(r.largePathname, key, now);
    const medium = pictureLink(r.mediumPathname, key, now);
    const thumb = pictureLink(r.thumbPathname, key, now);
    const offers = [medium && `${medium} 1600w`, large && `${large} 2400w`].filter(Boolean);
    const start = startOf(r);
    return {
      id: r.id,
      roomId: r.roomId,
      status: r.status,
      error: r.error,
      createdAt: r.createdAt.toISOString(),
      version: versions.get(r.id) ?? 1,
      start,
      startLabel: r.settings?.swap ? "Product Swapped" : r.editOfPathname ? "One Item Changed" : START_LABELS[start],
      notes: r.notes,
      settings: r.settings ?? null,
      favourite: r.favourite,
      hasBase: Boolean(r.basePathname),
      isChange: Boolean(r.editOfPathname),
      src: large ?? original,
      srcSet: offers.length > 1 ? offers.join(", ") : null,
      thumb: thumb ?? original,
      width: r.width,
      height: r.height,
      blur: r.blur,
      original,
      contentType: r.resultContentType,
      references: r.references.map((ref) => ({ label: ref.label, productName: ref.productName, supplierName: ref.supplierName ?? null, variantId: ref.variantId ?? null, used: ref.used, quantity: ref.quantity ?? 1 })),
    };
  });

  const imagePlans = planRows.filter((p) => p.contentType?.startsWith("image/") && p.contentType !== "image/gif");
  const viewPlan = planRows.find((p) => (p.status === "ready" || p.status === "draft") && p.geometry.walls.length > 0);

  return {
    rooms,
    renders,
    plans: imagePlans.map((p) => ({ id: p.id, src: `/api/plans/${p.id}/source`, label: p.name })),
    inspiration: inspiration
      .filter((i) => i.source !== "photo" && i.contentType !== "image/gif")
      .slice(0, 24)
      .map((i, n) => ({ id: i.id, src: inspirationSrc(i.id), label: i.title ?? `Inspiration ${n + 1}` })),
    unsortedPhotos: sitePhotos.filter((p) => p.tag === "interior" && !p.roomId).map((p, n) => ({ id: p.id, kind: "site" as const, src: sitePhotoSrc(p.id), label: p.caption ?? `Unsorted Photo ${n + 1}` })),
    viewHref: viewPlan ? `/projects/${projectId}/plans/${viewPlan.id}/view` : null,
    presentations: presentationRows,
    products: productInfo,
  };
}
