import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { draftDirections, pickPieces, planRoomNeeds, reviewScheme, type Direction, type RoomContext, type RoomNeed } from "@/lib/ai/schemes";
import { db } from "@/lib/db";
import { inspirationItems, roomSchemes, roomSlots, schemePieceOptions, schemePieces } from "@/lib/db/schema";
import { formatDimensions } from "@/lib/format";
import { getStyleProfile } from "@/lib/inspiration/queries";
import { roomPictureNotes } from "@/lib/pictures/retrieve";
import { formatMoney } from "@/lib/pricing/money";
import { getProject, getRoom } from "@/lib/projects/queries";
import { againstBudget } from "@/lib/selection/figures";
import { candidatesByVariant, findSchemeCandidates, loadPricingRules, type Pricing, type SchemeCandidate } from "./candidates";
import { roomInspirationVector } from "@/lib/catalogue/inspiration-match";
import { choosingText, RENDERING } from "./compare";
import { progressWriter } from "./progress";
import { chooseWithinBudget, cleanPicks, type BudgetPiece } from "./rules";
import { formatSupplierPrice } from "@/lib/pricing/poa";
import { trendContextFor } from "@/lib/trends/queries";
import { saveSchemeTrendNote } from "@/lib/trends/schemes";
import { safeError } from "@/lib/log/safe-error";

// Proposes room schemes: what the room needs, three directions drawn from the inspiration, then for each
// direction a real catalogue product for every piece, kept within the room budget. Every query is scoped
// to the studio.

export const SCHEMES_PER_BATCH = 3;

const CANDIDATES_PER_PIECE = 12;

export type PieceNeed = RoomNeed & { lockedVariantId: string | null; reason?: string | null };

type Loaded = {
  context: RoomContext;
  pricing: Pricing;
  budgetCents: number | null;
  gstInclusive: boolean;
  maxSizeMm: number | null;
};

async function load(studioId: string, projectId: string, roomId: string): Promise<Loaded> {
  const found = await getProject(studioId, projectId);
  const room = await getRoom(studioId, projectId, roomId);
  if (!found || !room) throw new Error("Project or room no longer exists");
  const { project } = found;
  const [profile, listed, inspiration, rules, pictureNotes] = await Promise.all([
    getStyleProfile(studioId, projectId, roomId).then(async (p) => p ?? (await getStyleProfile(studioId, projectId, null))),
    db.select({ name: roomSlots.name }).from(roomSlots).where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.roomId, roomId))).orderBy(asc(roomSlots.sortOrder)),
    db
      .select({ roomId: inspirationItems.roomId, source: inspirationItems.source, analysis: inspirationItems.analysis })
      .from(inspirationItems)
      .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), eq(inspirationItems.status, "analysed"))),
    loadPricingRules(studioId),
    // The room's own site photos and floor plan, as the studio understands them: what is there now, its size, openings.
    roomPictureNotes(studioId, projectId, roomId, room.name),
  ]);
  // Inspiration saved against this room first, then the rest of the project. Room photos describe what is there now.
  const described = inspiration
    .filter((i) => i.analysis)
    .sort((a, b) => Number(b.roomId === roomId) - Number(a.roomId === roomId))
    .map((i) => `${i.source === "photo" ? "Photo of the room as it is now: " : ""}${i.analysis!.description} Style: ${i.analysis!.styleTags.join(", ")}. Materials: ${i.analysis!.materials.join(", ")}.`);
  const gstInclusive = project.gstInclusive;
  return {
    context: {
      roomName: room.name,
      roomType: room.type,
      roomSize: formatDimensions(room.lengthMm, room.widthMm, room.heightMm),
      budget: room.budgetCents != null ? `${formatMoney(room.budgetCents)} ${gstInclusive ? "including" : "before"} GST` : null,
      brief: project.brief,
      profile: profile?.content ?? null,
      inspiration: [...pictureNotes, ...described],
      listedItems: listed.map((l) => l.name),
    },
    pricing: { rules, policy: { policy: project.sellPolicy === "markup" || project.sellPolicy === "discount" ? project.sellPolicy : "retail", adjustBps: project.sellAdjustBps ?? 0 } },
    budgetCents: room.budgetCents,
    gstInclusive,
    maxSizeMm: Math.max(room.lengthMm ?? 0, room.widthMm ?? 0) || null,
  };
}

// Step one of a batch: works out what the room needs and drafts the directions, naming each scheme.
export async function planBatch(studioId: string, batchId: string): Promise<{ schemeIds: string[]; needs: PieceNeed[] }> {
  const schemes = await db.select().from(roomSchemes).where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.batchId, batchId))).orderBy(asc(roomSchemes.position));
  if (!schemes.length) return { schemeIds: [], needs: [] };
  const { projectId, roomId, direction: steer } = schemes[0];
  const progress = progressWriter(studioId, schemes.map((s) => s.id));
  try {
    progress.say("Planning the room");
    const loaded = await load(studioId, projectId, roomId);
    const drafting = draftDirections(loaded.context, schemes.length, steer);
    drafting.catch(() => undefined); // Awaited below. This only stops an early failure being reported as unhandled.
    const needs = await planRoomNeeds(loaded.context);
    progress.say(`Drafting ${countWord(schemes.length)} directions`);
    const directions = await drafting;
    if (!needs.length || !directions.length) throw new Error("No pieces or directions were drafted");
    await progress.done();
    for (const [i, scheme] of schemes.entries()) {
      const d = directions[i % directions.length];
      await db.update(roomSchemes).set({ name: d.name, description: d.description, palette: d.palette, materials: d.materials, lookFor: d.lookFor, progress: "Searching the catalogue" }).where(eq(roomSchemes.id, scheme.id));
    }
    return { schemeIds: schemes.map((s) => s.id), needs: needs.map((n) => ({ ...n, lockedVariantId: null })) };
  } catch (error) {
    console.error("Planning schemes failed", batchId, safeError(error));
    await progress.done();
    await db.update(roomSchemes).set({ status: "failed", progress: null, error: "The schemes could not be proposed just now. Try again in a moment." }).where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.batchId, batchId)));
    return { schemeIds: [], needs: [] };
  }
}

const countWord = (n: number) => ["no", "one", "two", "three", "four", "five", "six"][n] ?? String(n);

const sizeText = (c: SchemeCandidate) => [c.widthMm && `W ${c.widthMm}`, c.depthMm && `D ${c.depthMm}`, c.heightMm && `H ${c.heightMm}`].filter(Boolean).join(" ") || null;

// Step two, once per scheme: chooses a real product for each piece and saves the scheme. Locked pieces keep
// their product. Also used to re-pick a scheme, with the designer's request in `steer`.
export async function buildScheme(studioId: string, schemeId: string, needs: PieceNeed[], steer: string | null = null) {
  const [scheme] = await db.select().from(roomSchemes).where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.id, schemeId))).limit(1);
  if (!scheme) return;
  const progress = progressWriter(studioId, [schemeId]);
  try {
    progress.say("Reading the direction");
    const loaded = await load(studioId, scheme.projectId, scheme.roomId);
    const direction: Direction = {
      name: scheme.name,
      description: scheme.description ?? "",
      palette: scheme.palette,
      materials: scheme.materials,
      lookFor: [scheme.lookFor ?? scheme.description ?? scheme.name, steer ? `The designer asks: ${steer}` : null].filter(Boolean).join("\n"),
    };
    // The direction in words, and the room's inspiration as pictures, so products are matched picture to picture too.
    // The approved Trend Brief only when an admin has switched trends on for this project; null leaves matching as is.
    const [vector, imageVector, trend] = await Promise.all([
      embedText([direction.lookFor, `Materials: ${direction.materials.join(", ")}`, `Colours: ${direction.palette.map((p) => p.name).join(", ")}`].join("\n")),
      roomInspirationVector(studioId, scheme.projectId, scheme.roomId).catch(() => null),
      trendContextFor(studioId, scheme.projectId, "products"),
    ]);

    const open = needs.map((n, i) => ({ n, i })).filter(({ n }) => !n.lockedVariantId);
    const lockedIds = needs.flatMap((n) => (n.lockedVariantId ? [n.lockedVariantId] : []));
    // Candidates for every open piece are found together. Progress counts them off as each comes back.
    let found = 0;
    const candidates = await Promise.all(
      open.map(({ n }) =>
        findSchemeCandidates(studioId, { productType: n.productType, vector, imageVector, maxSizeMm: loaded.maxSizeMm, limit: CANDIDATES_PER_PIECE, pricing: loaded.pricing, trend }).then((list) => {
          progress.say(choosingText(n.name, ++found, open.length));
          return list;
        }),
      ),
    );
    const withCandidates = open.map((o, k) => ({ ...o, candidates: candidates[k] })).filter((o) => o.candidates.length);

    progress.say("Fitting the pieces together");
    const raw = withCandidates.length
      ? await pickPieces(
          loaded.context,
          direction,
          withCandidates.map(({ n, candidates: list }) => ({
            name: n.name,
            quantity: n.quantity,
            candidates: list.map((c) => ({ name: c.name, supplier: c.supplierName, look: c.lookDescription ?? "", sizeText: sizeText(c), price: formatSupplierPrice(c.figures.sellCents) })),
          })),
        )
      : [];
    const picks = cleanPicks(raw, withCandidates.map((o) => o.candidates.map((c) => c.variantId)));

    progress.say("Checking the budget");
    // Every candidate's figures by variant, for the budget and for saving options.
    const byVariant = new Map<string, SchemeCandidate>();
    for (const list of candidates) for (const c of list) byVariant.set(c.variantId, c);
    const lockedFigures = lockedIds.length ? await candidatesByVariant(studioId, lockedIds, loaded.pricing) : new Map<string, SchemeCandidate>();
    for (const [id, c] of lockedFigures) byVariant.set(id, c);

    const pickFor = new Map(withCandidates.map((o, k) => [o.i, picks[k]]));
    const budgetPieces: BudgetPiece[] = needs.map((n, i) => {
      const pick = pickFor.get(i) ?? null;
      const ids = n.lockedVariantId ? [n.lockedVariantId] : pick ? [pick.best, ...pick.alternatives] : [];
      return {
        id: String(i),
        quantity: n.quantity,
        lockedVariantId: n.lockedVariantId,
        bestVariantId: ids[0] ?? null,
        options: ids.flatMap((id, rank) => {
          const c = byVariant.get(id);
          return c ? [{ variantId: id, sellCents: againstBudget(c.figures.sellCents!, loaded.gstInclusive), marginCents: c.figures.marginExGstCents ?? 0, fit: Math.max(0, (pick?.fit ?? 80) - rank * 5) }] : [];
        }),
      };
    });
    const budget = loaded.budgetCents;
    let chosen = chooseWithinBudget(budgetPieces, budget);

    // One look at the whole room, which may swap a piece for one of its own alternatives if it stays in budget.
    progress.say("Looking at the room as a whole");
    const reviewable = needs.map((n, i) => ({ n, i, pick: pickFor.get(i) })).filter((r) => !r.n.lockedVariantId && r.pick && chosen[String(r.i)]);
    const swaps = await reviewScheme(
      direction,
      reviewable.map((r) => ({ name: r.n.name, chosen: describe(byVariant.get(chosen[String(r.i)]!)), alternatives: r.pick!.alternatives.map((a) => describe(byVariant.get(a))) })),
    ).catch(() => []);
    for (const swap of swaps) {
      const r = reviewable[swap.piece - 1];
      const alt = r?.pick?.alternatives[swap.alternative - 1];
      if (!r || !alt) continue;
      const trial = { ...chosen, [String(r.i)]: alt };
      if (budget == null || spendOf(budgetPieces, trial) <= budget) chosen = trial;
    }

    progress.say("Saving the scheme");
    await db.delete(schemePieces).where(and(eq(schemePieces.studioId, studioId), eq(schemePieces.schemeId, schemeId)));
    for (const [i, n] of needs.entries()) {
      const pick = pickFor.get(i) ?? null;
      const variantId = chosen[String(i)] ?? null;
      const reason = n.lockedVariantId ? (n.reason ?? null) : variantId ? (pick?.reason ?? null) : pick ? "Nothing shortlisted fits within the room budget." : "Nothing in the catalogue suits this yet.";
      const [piece] = await db
        .insert(schemePieces)
        .values({ studioId, schemeId, name: n.name, productType: n.productType, quantity: n.quantity, variantId, locked: Boolean(n.lockedVariantId), reason, sortOrder: i })
        .returning({ id: schemePieces.id });
      const shortlist = [...new Set([...(n.lockedVariantId ? [n.lockedVariantId] : []), ...(pick ? [pick.best, ...pick.alternatives] : [])])];
      if (shortlist.length) {
        await db
          .insert(schemePieceOptions)
          .values(shortlist.map((id, rank) => ({ studioId, pieceId: piece.id, variantId: id, fitScore: Math.max(0, (pick?.fit ?? 80) - rank * 5), reason: rank === 0 ? reason : null })))
          .onConflictDoNothing();
      }
    }
    // The studio's note on the one or two approved trends this scheme leans to. Removed when trends are off.
    await saveSchemeTrendNote(studioId, schemeId, trend, { vector, palette: direction.palette, materials: direction.materials });
    // A render follows straight after in the same job when there is anything to show, so the page keeps watching.
    const anything = Object.values(chosen).some(Boolean);
    await progress.done();
    await db
      .update(roomSchemes)
      .set({ status: "ready", error: null, direction: steer ?? scheme.direction, progress: anything ? RENDERING : null })
      .where(eq(roomSchemes.id, schemeId));
  } catch (error) {
    console.error("Building a scheme failed", schemeId, safeError(error));
    await progress.done();
    await db.update(roomSchemes).set({ status: "failed", progress: null, error: "This scheme could not be made just now. Try again in a moment." }).where(eq(roomSchemes.id, schemeId));
  }
}

const describe = (c: SchemeCandidate | undefined) => (c ? `${c.name} (${c.supplierName}). ${c.lookDescription ?? ""}` : "Unknown");

const spendOf = (pieces: BudgetPiece[], chosen: Record<string, string | null>) =>
  pieces.reduce((sum, p) => sum + (p.options.find((o) => o.variantId === chosen[p.id])?.sellCents ?? 0) * p.quantity, 0);

// The pieces of an existing scheme as needs, keeping locked products, for re-picking.
export async function needsOfScheme(studioId: string, schemeId: string): Promise<PieceNeed[]> {
  const pieces = await db.select().from(schemePieces).where(and(eq(schemePieces.studioId, studioId), eq(schemePieces.schemeId, schemeId))).orderBy(asc(schemePieces.sortOrder));
  return pieces.map((p) => ({ name: p.name, productType: p.productType, quantity: p.quantity, lockedVariantId: p.locked && p.variantId ? p.variantId : null, reason: p.reason }));
}
