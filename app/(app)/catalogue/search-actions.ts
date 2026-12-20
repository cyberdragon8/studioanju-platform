"use server";

import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { chooseProductForPiece } from "@/app/(app)/projects/scheme-actions";
import { addOption, deleteSlot, removeOption, saveSlot, setSlotQuantity } from "@/app/(app)/projects/selection-actions";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { productTypeName } from "@/lib/catalogue/product-types";
import { catalogueSuggestionData, getProduct, listRules } from "@/lib/catalogue/queries";
import { buildCatalogueSuggestions } from "@/lib/catalogue/suggestions";
import { cachedRules } from "@/lib/catalogue/cached";
import { cachedSupplierLogos } from "@/lib/suppliers/logo";
import { leadTimeOf } from "@/lib/catalogue/alternatives";
import { budgetFit, clientPrice, fitHint, fitLines, sizeFit, type RoomRanking } from "@/lib/catalogue/room-fit";
import { formatDimensions } from "@/lib/catalogue/search-query";
import { retailPolicy } from "@/lib/selection/figures";
import { splitList } from "@/lib/search/suggest";
import { findAlternatives, type Alternatives } from "@/lib/catalogue/alternatives-query";
import type { Suggestion } from "@/lib/search/suggest";
import { productPicture } from "@/lib/catalogue/picture-src";
import { db } from "@/lib/db";
import { products, productVariants, projects, rooms, roomSlots, slotOptions } from "@/lib/db/schema";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { marginAtRetail, tradeCost } from "@/lib/pricing/trade";
import { formatSupplierPrice, isPriceOnApplication } from "@/lib/pricing/poa";

const uuid = z.uuid();
const fail = (formError: string) => ({ ok: false as const, formError });

export type QuickView = {
  id: string;
  name: string;
  detail: string;
  image: string | null;
  description: string | null;
  look: string | null;
  facts: { label: string; value: string }[];
  url: string | null;
  discontinued: boolean;
  variants: { id: string; name: string; sku: string | null; available: boolean; retail: string; cost: string | null; margin: string | null }[];
  /** Similar for Less and Similar, Shorter Lead Time. */
  alternatives: Alternatives;
};

// What the quick view slide-over shows. Trade cost and margin are only included for people allowed to see costs.
export async function getQuickView(productId: string) {
  const ctx = await requirePermission("suppliers.manage");
  const found = uuid.safeParse(productId).success ? await getProduct(ctx.studio.id, productId) : null;
  if (!found) return fail("That product is no longer in the catalogue.");
  const { product, supplier, variants } = found;
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [rules, alternatives] = await Promise.all([showCosts ? listRules(ctx.studio.id, supplier.id) : Promise.resolve([]), findAlternatives(ctx.studio.id, product.id).catch(() => ({ cheaper: [], faster: [] }))]);
  const mm = (value: number | null, word: string) => (value ? `${value.toLocaleString("en-AU")} mm ${word}` : null);
  const size = [mm(product.widthMm, "wide"), mm(product.depthMm, "deep"), mm(product.heightMm, "high")].filter(Boolean).join(", ");
  const view: QuickView = {
    id: product.id,
    name: product.name,
    detail: [supplier.name, product.brand, product.productType ? productTypeName(product.productType) : product.category].filter(Boolean).join(", "),
    image: productPicture(product, "tile")?.src ?? null,
    description: product.description,
    look: product.lookDescription,
    facts: [
      size ? { label: "Size", value: size } : null,
      product.colour ? { label: "Colour", value: product.colour } : null,
      product.materials ? { label: "Materials", value: product.materials } : null,
      product.styleTags?.length ? { label: "Style", value: product.styleTags.join(", ") } : null,
    ].filter((f): f is { label: string; value: string } => f !== null),
    url: product.url,
    discontinued: Boolean(product.discontinuedAt),
    alternatives,
    variants: variants.map((v) => {
      const cost = showCosts ? tradeCost({ retailCents: v.retailCents, tradeCents: v.tradeCents, brand: product.brand, category: product.category, supplierDiscountBps: supplier.defaultDiscountBps, rules }) : null;
      const margin = cost ? marginAtRetail(v.retailCents, cost.costCents) : null;
      return {
        id: v.id,
        name: v.name,
        sku: v.sku,
        available: v.available,
        retail: formatSupplierPrice(v.retailCents),
        priceOnApplication: isPriceOnApplication(v.retailCents),
        cost: cost?.costCents != null ? formatMoney(cost.costCents) : null,
        margin: margin ? `${formatMoney(margin.marginCents)} (${formatPercent(margin.marginBps)})` : null,
      };
    }),
  };
  return { ok: true as const, product: view };
}

// Suggestions for the catalogue's search box as you type: product types with counts, suppliers, brands, colours,
// materials and up to five products by name, each with its client price, facts and availability, and for people
// who see costs, its cost and margin. With a room, each product also says whether it fits and is within budget.
// With only, just colours or just materials, for those filter fields. One trip to the database either way.
export async function catalogueSuggestions(input: unknown, only?: unknown, room?: unknown): Promise<Suggestion[]> {
  const ctx = await requirePermission("suppliers.manage");
  if (typeof input !== "string") return [];
  const query = input.replace(/\s+/g, " ").trim().slice(0, 60);
  if (query.length < 2) return [];
  const kind = only === "colour" || only === "material" ? only : undefined;
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const forRoom = suggestionRoomSchema.safeParse(room);
  // The rules and logos are kept between searches (cached per studio), so the suggestions still make one trip to the database.
  const [data, rules, logos] = await Promise.all([
    catalogueSuggestionData(ctx.studio.id, query, kind),
    kind ? Promise.resolve([]) : cachedRules(ctx.studio.id),
    kind ? Promise.resolve(null) : cachedSupplierLogos(ctx.studio.id).catch(() => null),
  ]);
  const ranking: RoomRanking | null = forRoom.success && forRoom.data ? { ...forRoom.data, rules, closeness: new Map(), fitsOnly: false } : null;
  const policy = ranking?.policy ?? retailPolicy;
  const all = buildCatalogueSuggestions(
    {
      ...data,
      products: data.products.map((p) => {
        const own = rules.filter((r) => r.supplierId === p.supplierId);
        const row = { ...p, minRetailCents: p.price == null ? null : Number(p.price), minTradeCents: p.minTradeCents == null ? null : Number(p.minTradeCents) };
        const cost = tradeCost({ retailCents: row.minRetailCents, tradeCents: row.minTradeCents, brand: p.brand, category: p.category, supplierDiscountBps: p.supplierDiscountBps, rules: own }).costCents;
        const sell = clientPrice(row, own, policy);
        const margin = sell != null && cost != null && sell > 0 ? Math.round(((sell - cost) * 10000) / sell) : null;
        const lead = leadTimeOf({ noted: p.notedLeadTime, supplierDays: p.supplierLeadDays });
        const finish = splitList(p.colour)[0] ?? splitList(p.materials)[0] ?? null;
        return {
          id: p.id,
          name: p.name,
          image: productPicture(p, "tile")?.src ?? null,
          imageUrl: p.imageUrl,
          supplierName: p.supplierName,
          productType: p.productType,
          supplierLogo: logos?.[p.supplierId] ?? null,
          price: sell,
          widthMm: p.widthMm,
          depthMm: p.depthMm,
          heightMm: p.heightMm,
          facts: [p.productType ? productTypeName(p.productType) : p.category, formatDimensions(p.widthMm, p.depthMm, p.heightMm), finish].filter((f): f is string => Boolean(f)),
          availability: p.discontinued
            ? { text: "Discontinued", good: false }
            : !p.available
              ? { text: "Out of stock", good: false }
              : lead.inStock
                ? { text: "In stock", good: true }
                : lead.leadDays != null
                  ? { text: `${Math.max(1, Math.ceil(lead.leadDays / 7))} ${Math.ceil(lead.leadDays / 7) === 1 ? "week" : "weeks"}`, good: true }
                  : null,
          cost: showCosts && cost != null ? `cost ${formatMoney(cost)}${margin != null ? ` · ${formatPercent(margin)} margin` : ""}` : null,
          fit: ranking ? fitLines({ size: sizeFit(p, ranking.size, fitHint(p)), budget: budgetFit(sell, ranking.budget) }, formatMoney) : [],
        };
      }),
    },
    query,
  );
  return kind ? all.filter((s) => s.id.startsWith(`${kind}:`)).map((s) => ({ ...s, group: undefined })) : all;
}

// The room the catalogue is searching for, as the page sent it to the browser: sizes, budget left and pricing.
const mm = z.number().int().min(0).max(1_000_000).nullable();
const suggestionRoomSchema = z
  .object({
    size: z.object({ lengthMm: mm, widthMm: mm, heightMm: mm }),
    budget: z.object({ remainingCents: z.number().int().min(-1_000_000_000).max(1_000_000_000), includesGst: z.boolean(), quantity: z.number().int().min(1).max(200) }).nullable(),
    policy: z.object({ policy: z.enum(["retail", "markup", "discount"]), adjustBps: z.number().int().min(0).max(100_000) }),
  })
  .nullable()
  .optional();

// Projects to add a product to, most recently worked on first.
export async function listAddTargets() {
  const ctx = await requirePermission("projects.manage");
  const rows = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.studioId, ctx.studio.id), ne(projects.stage, "complete")))
    .orderBy(desc(projects.updatedAt))
    .limit(100);
  return { ok: true as const, projects: rows };
}

// The rooms of a project with the items each already needs.
export async function listProjectRooms(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(projectId).success) return fail("That project no longer exists.");
  const roomRows = await db
    .select({ id: rooms.id, name: rooms.name })
    .from(rooms)
    .where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId)))
    .orderBy(asc(rooms.sortOrder), asc(rooms.createdAt));
  const slots = roomRows.length
    ? await db
        .select({ id: roomSlots.id, roomId: roomSlots.roomId, name: roomSlots.name, category: roomSlots.category })
        .from(roomSlots)
        .where(and(eq(roomSlots.studioId, ctx.studio.id), eq(roomSlots.projectId, projectId)))
        .orderBy(asc(roomSlots.sortOrder), asc(roomSlots.createdAt))
    : [];
  return { ok: true as const, rooms: roomRows.map((r) => ({ ...r, slots: slots.filter((s) => s.roomId === r.id).map(({ id, name, category }) => ({ id, name, category })) })) };
}

const addToRoomSchema = z
  .object({
    projectId: z.uuid("Choose a project"),
    roomId: z.uuid("Choose a room"),
    variantId: z.uuid("Choose an option"),
    slotId: z.union([z.uuid(), z.literal("")]),
    newItemName: z.string().trim().max(80, "Keep the name under 80 characters"),
  })
  .refine((v) => v.slotId || v.newItemName.length >= 2, { path: ["newItemName"], message: "Enter what is needed, like Armchair" });

// Adds a product option to an item in a room, making the item first when it is new. The same steps as
// adding an option by hand on the Selections page, so it shows there as an option to consider.
export async function addToRoom(input: unknown) {
  const parsed = addToRoomSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const { projectId, roomId, variantId, newItemName } = parsed.data;
  let slotId = parsed.data.slotId;
  if (!slotId) {
    const created = await saveSlot(projectId, roomId, null, { name: newItemName, searchTerms: "", quantity: "1", notes: "", clientPrice: "" });
    // A new item has no client price yet, so the margin check never stops it.
    if (!created.ok && "marginWarning" in created) return fail("The item could not be added. Try again.");
    if (!created.ok) return "fieldErrors" in created ? { ok: false as const, fieldErrors: { newItemName: created.fieldErrors.name } } : created;
    if (!("id" in created) || !created.id) return fail("The item could not be added. Try again.");
    slotId = created.id;
  } else {
    // The item must belong to the chosen room.
    const ctx = await requirePermission("projects.manage");
    const [slot] = await db
      .select({ id: roomSlots.id })
      .from(roomSlots)
      .where(and(eq(roomSlots.studioId, ctx.studio.id), eq(roomSlots.projectId, projectId), eq(roomSlots.roomId, roomId), eq(roomSlots.id, slotId)))
      .limit(1);
    if (!slot) return fail("That item is no longer in this room.");
  }
  const added = await addOption(projectId, slotId, variantId);
  if (!added.ok) return added;
  return { ok: true as const, slotId };
}

// The option to add when none was picked: one in stock with a price first, then in stock, then any.
async function defaultVariant(studioId: string, productId: string) {
  const [row] = await db
    .select({ id: productVariants.id, name: products.name })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(productVariants.studioId, studioId), eq(productVariants.productId, productId)))
    .orderBy(desc(productVariants.available), sql`${productVariants.retailCents} is null`, asc(productVariants.updatedAt))
    .limit(1);
  return row ?? null;
}

const quickAddSchema = z
  .object({
    projectId: z.uuid("Choose a project"),
    roomId: z.uuid("Choose a room"),
    productId: z.uuid(),
    variantId: z.union([z.uuid(), z.literal("")]),
    slotId: z.union([z.uuid(), z.literal("")]),
    newItemName: z.string().trim().max(80, "Keep the name under 80 characters"),
    quantity: z.coerce.number().int().min(1, "Enter a quantity of 1 or more").max(200, "Enter a quantity up to 200"),
  })
  .refine((v) => v.slotId || v.newItemName.length >= 2, { path: ["newItemName"], message: "Enter what is needed, like Armchair" });

/**
 * Adds a product to a room in one go, from the catalogue's quick add, Quick View and the product page. The same
 * steps as Add to Room: a new item is made first when needed, then the product is added to it as an option.
 * The quantity is how many the item needs: it is set on a new item, and on an existing item when more than one.
 * Returns what Undo needs to take the add back.
 */
export async function quickAddToRoom(input: unknown) {
  const parsed = quickAddSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const ctx = await requirePermission("projects.manage");
  const { projectId, roomId, productId, quantity } = parsed.data;
  const [room] = await db
    .select({ id: rooms.id, name: rooms.name })
    .from(rooms)
    .where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId), eq(rooms.id, roomId)))
    .limit(1);
  if (!room) return fail("That room is no longer in this project.");
  const variant = parsed.data.variantId ? { id: parsed.data.variantId } : await defaultVariant(ctx.studio.id, productId);
  if (!variant) return fail("That product is no longer in the catalogue.");

  let slotId = parsed.data.slotId;
  let createdSlot = false;
  if (!slotId) {
    const created = await saveSlot(projectId, roomId, null, { name: parsed.data.newItemName, searchTerms: "", quantity: String(quantity), notes: "", clientPrice: "" });
    if (!created.ok && "marginWarning" in created) return fail("The item could not be added. Try again.");
    if (!created.ok) return "fieldErrors" in created ? { ok: false as const, fieldErrors: { newItemName: created.fieldErrors.name } } : created;
    if (!("id" in created) || !created.id) return fail("The item could not be added. Try again.");
    slotId = created.id;
    createdSlot = true;
  } else {
    const [slot] = await db
      .select({ id: roomSlots.id })
      .from(roomSlots)
      .where(and(eq(roomSlots.studioId, ctx.studio.id), eq(roomSlots.projectId, projectId), eq(roomSlots.roomId, roomId), eq(roomSlots.id, slotId)))
      .limit(1);
    if (!slot) return fail("That item is no longer in this room.");
    if (quantity > 1) {
      const set = await setSlotQuantity(projectId, slotId, quantity);
      if (!set.ok) return set;
    }
  }
  const option = () => db.select({ id: slotOptions.id }).from(slotOptions).where(and(eq(slotOptions.studioId, ctx.studio.id), eq(slotOptions.slotId, slotId), eq(slotOptions.variantId, variant.id))).limit(1);
  const [already] = await option();
  const added = await addOption(projectId, slotId, variant.id);
  if (!added.ok) return added;
  const [made] = already ? [null] : await option();
  return { ok: true as const, roomName: room.name, slotId, createdSlot, optionId: made?.id ?? null };
}

/** Takes back a quick add: removes the item it made, or the option it added to an existing item. */
export async function undoQuickAdd(input: { projectId: string; slotId: string; createdSlot: boolean; optionId: string | null }) {
  if (!uuid.safeParse(input.projectId).success || !uuid.safeParse(input.slotId).success) return fail("That add can no longer be undone.");
  if (input.createdSlot) return deleteSlot(input.projectId, input.slotId);
  if (input.optionId && uuid.safeParse(input.optionId).success) return removeOption(input.projectId, input.slotId, input.optionId);
  return { ok: true as const };
}

/** One click from Find a Product on a scheme: uses this product's usual option for the piece. */
export async function chooseCatalogueProductForPiece(target: { projectId: string; schemeId: string; pieceId: string }, productId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(productId).success) return fail("That product is no longer in the catalogue.");
  const variant = await defaultVariant(ctx.studio.id, productId);
  if (!variant) return fail("That product is no longer in the catalogue.");
  return chooseProductForPiece(target.projectId, target.schemeId, target.pieceId, variant.id);
}
