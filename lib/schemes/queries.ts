import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { projectPictures, projects, renders, rooms, roomSchemes, schemePieceOptions, schemePieces, suppliers } from "@/lib/db/schema";
import { againstBudget, type OptionFigures } from "@/lib/selection/figures";
import { checkPending, loadChecks, type RenderCheckView } from "@/lib/renders/checks";
import { candidatesByVariant, loadPricingRules, type Pricing, type SchemeCandidate } from "./candidates";
import { renderIsStale } from "./compare";
import { loadSupplierAddresses } from "@/lib/suppliers/address";
import { supplierLocation } from "@/lib/suppliers/location";
import { matchSpots, type Spot } from "./item-labels";
import { schemeItems, type SchemeItem } from "./scheme-items";
import type { MixPiece, SupplierFacts } from "./supplier-mix";
import { schemeTrendNotesFor } from "@/lib/trends/queries";
import { safeError } from "@/lib/log/safe-error";

// What the scheme screens show. Every query is scoped to the studio.

export type SchemePieceView = {
  id: string;
  variantId: string | null;
  name: string;
  productType: string;
  quantity: number;
  locked: boolean;
  reason: string | null;
  product: SchemeCandidate | null;
  alternatives: (SchemeCandidate & { reason: string | null; fitScore: number })[];
};

export type SchemeTotals = { sellCents: number; costCents: number; marginExGstCents: number; againstBudgetCents: number; empty: number };

export type SchemeView = {
  id: string;
  batchId: string;
  projectId: string;
  roomId: string;
  position: number;
  name: string;
  description: string | null;
  palette: { hex: string; name: string }[];
  materials: string[];
  direction: string | null;
  status: "proposing" | "ready" | "failed" | "chosen" | "set_aside";
  error: string | null;
  // Where the work is up to while proposing, re-picking or rendering. Empty once it is done.
  progress: string | null;
  createdAt: Date;
  pieces: SchemePieceView[];
  totals: SchemeTotals;
  // The latest render. stale is set when it was made from different pieces than the scheme has now. check is the
  // product check made after it, and checking says it is still running.
  render: { id: string; status: "generating" | "ready" | "failed"; stale: boolean; check: RenderCheckView | null; checking: boolean } | null;
  // The studio's note on the approved trends the scheme leans to, when trends were on as it was made. Never to clients.
  trendNote: string | null;
};

async function pricingFor(studioId: string, projectId: string): Promise<{ pricing: Pricing; gstInclusive: boolean }> {
  const [[project], rules] = await Promise.all([
    db.select({ sellPolicy: projects.sellPolicy, sellAdjustBps: projects.sellAdjustBps, gstInclusive: projects.gstInclusive }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1),
    loadPricingRules(studioId),
  ]);
  const policy = project?.sellPolicy === "markup" || project?.sellPolicy === "discount" ? project.sellPolicy : "retail";
  return { pricing: { rules, policy: { policy, adjustBps: project?.sellAdjustBps ?? 0 } }, gstInclusive: project?.gstInclusive ?? true };
}

const add = (totals: SchemeTotals, f: OptionFigures, quantity: number, gstInclusive: boolean) => {
  // A Price on Application product has no known price, so it stays out of the totals. pricedCount flags it.
  if (f.sellCents == null || f.costCents == null) return;
  totals.sellCents += (f.sellCents ?? 0) * quantity;
  totals.costCents += (f.costCents ?? 0) * quantity;
  totals.marginExGstCents += (f.marginExGstCents ?? 0) * quantity;
  totals.againstBudgetCents += f.sellCents != null ? againstBudget(f.sellCents, gstInclusive) * quantity : 0;
};

async function build(studioId: string, schemes: (typeof roomSchemes.$inferSelect)[], withAlternatives: boolean): Promise<SchemeView[]> {
  if (!schemes.length) return [];
  const ids = schemes.map((s) => s.id);
  const [pieces, renderRows, { pricing, gstInclusive }, trendNotes] = await Promise.all([
    db.select().from(schemePieces).where(and(eq(schemePieces.studioId, studioId), inArray(schemePieces.schemeId, ids))).orderBy(asc(schemePieces.sortOrder)),
    db
      .select({ id: renders.id, schemeId: renders.schemeId, status: renders.status, references: renders.references })
      .from(renders)
      .where(and(eq(renders.studioId, studioId), inArray(renders.schemeId, ids)))
      .orderBy(desc(renders.createdAt)),
    pricingFor(studioId, schemes[0].projectId),
    schemeTrendNotesFor(studioId, ids),
  ]);
  // Only each scheme's latest render is shown, so only its check is read.
  const latestRenders = ids.flatMap((id) => {
    const r = renderRows.find((x) => x.schemeId === id);
    return r?.status === "ready" ? [r.id] : [];
  });
  const checks = await loadChecks(studioId, latestRenders);
  const options = withAlternatives && pieces.length
    ? await db.select().from(schemePieceOptions).where(and(eq(schemePieceOptions.studioId, studioId), inArray(schemePieceOptions.pieceId, pieces.map((p) => p.id)))).orderBy(desc(schemePieceOptions.fitScore))
    : [];
  const products = await candidatesByVariant(studioId, [...pieces.flatMap((p) => (p.variantId ? [p.variantId] : [])), ...options.map((o) => o.variantId)], pricing);

  return schemes.map((s) => {
    const totals: SchemeTotals = { sellCents: 0, costCents: 0, marginExGstCents: 0, againstBudgetCents: 0, empty: 0 };
    const mine = pieces.filter((p) => p.schemeId === s.id).map((p): SchemePieceView => {
      const product = p.variantId ? (products.get(p.variantId) ?? null) : null;
      if (product) add(totals, product.figures, p.quantity, gstInclusive);
      else totals.empty++;
      const alternatives = options
        .filter((o) => o.pieceId === p.id && o.variantId !== p.variantId)
        .flatMap((o) => {
          const c = products.get(o.variantId);
          return c && c.available && !c.discontinued ? [{ ...c, reason: o.reason, fitScore: o.fitScore }] : [];
        });
      return { id: p.id, variantId: p.variantId, name: p.name, productType: p.productType, quantity: p.quantity, locked: p.locked, reason: p.reason, product, alternatives };
    });
    const render = renderRows.find((r) => r.schemeId === s.id);
    const currentPieces = pieces.filter((p) => p.schemeId === s.id).map((p) => ({ variantId: p.variantId, productName: p.variantId ? (products.get(p.variantId)?.name ?? null) : null }));
    return {
      id: s.id,
      batchId: s.batchId,
      projectId: s.projectId,
      roomId: s.roomId,
      position: s.position,
      name: s.name,
      description: s.description,
      palette: s.palette,
      materials: s.materials,
      direction: s.direction,
      status: s.status,
      error: s.error,
      progress: s.progress,
      createdAt: s.createdAt,
      pieces: mine,
      totals,
      render: render
        ? { id: render.id, status: render.status, stale: render.status === "ready" && renderIsStale(render.references, currentPieces), check: checks.get(render.id) ?? null, checking: render.status === "ready" && checkPending(checks.get(render.id)) }
        : null,
      trendNote: trendNotes.get(s.id) ?? null,
    };
  });
}

export type EarlierBatch = { batchId: string; createdAt: Date; direction: string | null; schemes: SchemeView[] };

// How many earlier proposals a room page lists. Older ones are kept but not shown.
const EARLIER_BATCHES = 12;

// The room's schemes: the most recent batch, the chosen one if it came from an earlier batch, and the earlier
// batches, newest first.
export async function listRoomSchemes(studioId: string, projectId: string, roomId: string): Promise<{ latest: SchemeView[]; chosen: SchemeView | null; earlier: EarlierBatch[] }> {
  const rows = await db
    .select()
    .from(roomSchemes)
    .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, projectId), eq(roomSchemes.roomId, roomId)))
    .orderBy(desc(roomSchemes.createdAt), asc(roomSchemes.position));
  const latestBatch = rows[0]?.batchId;
  const batchOrder = [...new Set(rows.map((r) => r.batchId))];
  const earlierBatches = batchOrder.slice(1, 1 + EARLIER_BATCHES);
  const shown = rows.filter((r) => r.batchId === latestBatch || earlierBatches.includes(r.batchId) || r.status === "chosen").sort((a, b) => a.position - b.position);
  const views = await build(studioId, shown, false);
  const chosen = views.find((v) => v.status === "chosen" && v.batchId !== latestBatch) ?? null;
  const earlier = earlierBatches.map((batchId) => {
    const schemes = views.filter((v) => v.batchId === batchId);
    return { batchId, createdAt: schemes[0]?.createdAt ?? new Date(0), direction: schemes.find((v) => v.direction)?.direction ?? null, schemes };
  });
  return { latest: views.filter((v) => v.batchId === latestBatch), chosen, earlier };
}

export async function getScheme(studioId: string, projectId: string, schemeId: string): Promise<SchemeView | null> {
  const [row] = await db
    .select()
    .from(roomSchemes)
    .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, projectId), eq(roomSchemes.id, schemeId)))
    .limit(1);
  if (!row) return null;
  return (await build(studioId, [row], true))[0];
}

// Whether a room has a batch still being proposed, so a second one is not started on top of it.
export async function proposingInRoom(studioId: string, roomId: string) {
  const rows = await db
    .select({ id: roomSchemes.id, createdAt: roomSchemes.createdAt })
    .from(roomSchemes)
    .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.roomId, roomId), eq(roomSchemes.status, "proposing")));
  // One still going after fifteen minutes has stopped. It is closed so it does not block the room.
  const stale = rows.filter((r) => Date.now() - r.createdAt.getTime() > 15 * 60 * 1000);
  for (const r of stale) await db.update(roomSchemes).set({ status: "failed", progress: null, error: "This stopped responding. Propose again." }).where(eq(roomSchemes.id, r.id));
  return rows.length > stale.length;
}

/** What a project's Rooms tab says about one room's schemes. */
export type RoomSchemeSummary = {
  state: "chosen" | "proposing" | "ready" | "failed";
  /** The schemes to picture, at most three: the chosen one first, otherwise the latest proposal. */
  /** roomPicture is the scheme's latest finished render, a picture of the whole room, when there is one. */
  schemes: { id: string; name: string; pictures: string[]; roomPicture: string | null; sellCents: number; againstBudgetCents: number }[];
  chosen: { id: string; name: string; sellCents: number; againstBudgetCents: number } | null;
  /** How many schemes in the latest proposal are ready to choose between. */
  ready: number;
};

// A scheme's pictures for a small tile: its first four products' own photos, so the tile shows what would be bought.
const schemePictures = (s: SchemeView) => s.pieces.flatMap((p) => (p.product?.imageSrc ? [p.product.imageSrc] : [])).slice(0, 4);

/**
 * Every room's schemes in brief, for the Schemes page, plus each pictured scheme's priced pieces by scheme id, so the
 * page can show who supplies them. Rooms with no schemes are left out. The pieces carry costs, so they stay on the
 * server.
 */
export async function projectSchemeOverview(studioId: string, projectId: string): Promise<{ summaries: Record<string, RoomSchemeSummary>; pieces: Record<string, MixPiece[]>; items: Record<string, SchemeItem[]> }> {
  const rows = await db
    .select()
    .from(roomSchemes)
    .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, projectId)))
    .orderBy(desc(roomSchemes.createdAt), asc(roomSchemes.position));
  // Rows are newest first, so the first batch seen for a room is its latest proposal.
  const latestBatch = new Map<string, string>();
  for (const r of rows) if (!latestBatch.has(r.roomId)) latestBatch.set(r.roomId, r.batchId);
  const views = await build(studioId, rows.filter((r) => r.status === "chosen" || latestBatch.get(r.roomId) === r.batchId), false);

  const summaries: Record<string, RoomSchemeSummary> = {};
  const pieces: Record<string, MixPiece[]> = {};
  const priced = (v: SchemeView): MixPiece[] =>
    v.pieces.flatMap((p) => (p.product ? [{ supplierId: p.product.supplierId, supplierName: p.product.supplierName, quantity: p.quantity, figures: p.product.figures, available: p.product.available, discontinued: p.product.discontinued }] : []));
  for (const [roomId, batchId] of latestBatch) {
    const mine = views.filter((v) => v.roomId === roomId);
    const latest = mine.filter((v) => v.batchId === batchId).sort((a, b) => a.position - b.position);
    const chosen = mine.find((v) => v.status === "chosen") ?? null;
    const ready = latest.filter((v) => v.status === "ready");
    const state = chosen ? "chosen" : latest.some((v) => v.status === "proposing") ? "proposing" : ready.length ? "ready" : "failed";
    const shown = state === "chosen" ? [chosen!] : state === "ready" ? ready : latest.filter((v) => v.status !== "failed");
    const brief = (v: SchemeView) => ({ id: v.id, name: v.name, sellCents: v.totals.sellCents, againstBudgetCents: v.totals.againstBudgetCents });
    summaries[roomId] = { state, schemes: shown.slice(0, 3).map((v) => ({ ...brief(v), pictures: schemePictures(v), roomPicture: v.render?.status === "ready" ? `/api/renders/${v.render.id}/image` : null })), chosen: chosen ? brief(chosen) : null, ready: ready.length };
    for (const v of shown.slice(0, 3)) pieces[v.id] = priced(v);
    if (chosen) pieces[chosen.id] = priced(chosen);
  }
  // Each pictured scheme's items, numbered on its room picture where the picture's description places them.
  const pictured = views.filter((v) => pieces[v.id]);
  const described = await renderPieces(studioId, pictured.flatMap((v) => (v.render?.status === "ready" ? [v.render.id] : [])));
  const items: Record<string, SchemeItem[]> = {};
  for (const v of pictured) {
    const withProducts = v.pieces.filter((p) => p.product);
    const found = v.render ? described.get(v.render.id) : undefined;
    const spots: Record<string, Spot> = found ? matchSpots(withProducts.map((p) => ({ id: p.id, productType: p.product!.productType })), found) : {};
    items[v.id] = schemeItems(v.pieces, spots);
  }
  return { summaries, pieces, items };
}

/**
 * The pieces seen in each render, with their place in words, from the project picture descriptions. Empty for a
 * render not described yet, and for every render until project pictures are set up.
 */
async function renderPieces(studioId: string, renderIds: string[]): Promise<Map<string, { type: string; position: string }[]>> {
  if (!renderIds.length) return new Map();
  try {
    const rows = await db
      .select({ sourceId: projectPictures.sourceId, understanding: projectPictures.understanding })
      .from(projectPictures)
      .where(and(eq(projectPictures.studioId, studioId), eq(projectPictures.source, "render"), eq(projectPictures.status, "ready"), inArray(projectPictures.sourceId, renderIds)));
    return new Map(rows.map((r) => [r.sourceId, (r.understanding?.pieces ?? []).map((p) => ({ type: p.type, position: p.position }))]));
  } catch (error) {
    console.error("Reading render descriptions failed", safeError(error));
    return new Map();
  }
}

/** The scheme piece a designer is finding a product for, named on the catalogue page. Null when it is not theirs. */
export async function pieceToFind(studioId: string, projectId: string, schemeId: string, pieceId: string): Promise<{ name: string; productType: string; quantity: number; schemeName: string; roomId: string; roomName: string } | null> {
  const [row] = await db
    .select({ name: schemePieces.name, productType: schemePieces.productType, quantity: schemePieces.quantity, schemeName: roomSchemes.name, roomId: rooms.id, roomName: rooms.name })
    .from(schemePieces)
    .innerJoin(roomSchemes, eq(schemePieces.schemeId, roomSchemes.id))
    .innerJoin(rooms, eq(roomSchemes.roomId, rooms.id))
    .where(and(eq(schemePieces.studioId, studioId), eq(schemePieces.id, pieceId), eq(roomSchemes.id, schemeId), eq(roomSchemes.projectId, projectId)))
    .limit(1);
  return row ?? null;
}

/** Where each named supplier is and its usual lead time. Locations are null until addresses are set up. */
export async function schemeSupplierFacts(studioId: string, supplierIds: string[]): Promise<Record<string, SupplierFacts>> {
  const ids = [...new Set(supplierIds)];
  if (!ids.length) return {};
  const [rows, addresses] = await Promise.all([
    db.select({ id: suppliers.id, leadTimeDays: suppliers.leadTimeDays }).from(suppliers).where(and(eq(suppliers.studioId, studioId), inArray(suppliers.id, ids))),
    loadSupplierAddresses(studioId, ids),
  ]);
  return Object.fromEntries(rows.map((r) => [r.id, { leadTimeDays: r.leadTimeDays, location: addresses ? supplierLocation(addresses[r.id]) : null }]));
}
