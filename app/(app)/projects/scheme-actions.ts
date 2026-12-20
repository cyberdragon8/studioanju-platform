"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { products, productVariants, renders, roomSchemes, schemePieceOptions, schemePieces } from "@/lib/db/schema";
import { jobs } from "@/lib/jobs/start";
import { getProject, getRoom } from "@/lib/projects/queries";
import { advanceStage } from "@/lib/projects/stage";
import { chooseScheme as copyToSchedule } from "@/lib/schemes/choose";
import { STARTING } from "@/lib/schemes/compare";
import { schemeStates } from "@/lib/schemes/progress";
import { needsOfScheme, SCHEMES_PER_BATCH } from "@/lib/schemes/propose";
import { proposingInRoom } from "@/lib/schemes/queries";
import { steerSchema } from "@/lib/validation/schemes";

const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project, room or scheme no longer exists.");
const uuid = z.uuid();
const ids = (...values: string[]) => values.every((v) => uuid.safeParse(v).success);
const log = (ctx: StudioContext, action: string, projectId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "project", targetId: projectId, meta });

async function projectScope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = ids(projectId) ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function schemeScope(projectId: string, schemeId: string) {
  const s = await projectScope(projectId);
  if (!s || !ids(schemeId)) return null;
  const [scheme] = await db.select().from(roomSchemes).where(and(eq(roomSchemes.studioId, s.ctx.studio.id), eq(roomSchemes.projectId, projectId), eq(roomSchemes.id, schemeId))).limit(1);
  return scheme ? { ...s, scheme } : null;
}

const settled = (status: string) => status === "ready" || status === "chosen" || status === "set_aside";

// Starts proposing three schemes for a room. The work runs in the background and the page updates as each is ready.
export async function proposeRoomSchemes(projectId: string, roomId: string, input: unknown) {
  const parsed = steerSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const s = await projectScope(projectId);
  const room = s && ids(roomId) ? await getRoom(s.ctx.studio.id, projectId, roomId) : null;
  if (!s || !room) return missing;
  if (await proposingInRoom(s.ctx.studio.id, roomId)) return fail("Schemes for this room are already being proposed. Wait for them to finish.");
  const batchId = randomUUID();
  await db.insert(roomSchemes).values(
    Array.from({ length: SCHEMES_PER_BATCH }, (_, position) => ({ studioId: s.ctx.studio.id, projectId, roomId, batchId, position, direction: parsed.data.steer || null, progress: STARTING, createdBy: s.ctx.user.id })),
  );
  await log(s.ctx, "schemes.proposed", projectId, { room: room.name });
  await jobs.proposeSchemes(s.ctx.studio.id, batchId);
  return { ok: true as const, batchId };
}

// Swaps a piece for one of the products the AI shortlisted for it.
export async function swapPiece(projectId: string, schemeId: string, pieceId: string, variantId: string) {
  reindexSoon({ type: "scheme", projectId });
  const s = await schemeScope(projectId, schemeId);
  if (!s || !ids(pieceId, variantId)) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const [option] = await db
    .select({ reason: schemePieceOptions.reason })
    .from(schemePieceOptions)
    .innerJoin(schemePieces, eq(schemePieceOptions.pieceId, schemePieces.id))
    .where(and(eq(schemePieceOptions.studioId, s.ctx.studio.id), eq(schemePieceOptions.pieceId, pieceId), eq(schemePieceOptions.variantId, variantId), eq(schemePieces.schemeId, schemeId)))
    .limit(1);
  if (!option) return fail("That product is not one of the options for this piece.");
  await db.update(schemePieces).set({ variantId, reason: option.reason ?? "Chosen by the designer." }).where(and(eq(schemePieces.studioId, s.ctx.studio.id), eq(schemePieces.id, pieceId)));
  await log(s.ctx, "schemes.piece_swapped", projectId, { scheme: s.scheme.name });
  return { ok: true as const, wasChosen: s.scheme.status === "chosen" };
}

export async function setPieceLock(projectId: string, schemeId: string, pieceId: string, locked: boolean) {
  const s = await schemeScope(projectId, schemeId);
  if (!s || !ids(pieceId)) return missing;
  const [piece] = await db.select().from(schemePieces).where(and(eq(schemePieces.studioId, s.ctx.studio.id), eq(schemePieces.schemeId, schemeId), eq(schemePieces.id, pieceId))).limit(1);
  if (!piece) return missing;
  if (locked && !piece.variantId) return fail("A piece needs a product before it can be locked.");
  await db.update(schemePieces).set({ locked }).where(eq(schemePieces.id, pieceId));
  return { ok: true as const };
}

// Has the AI choose again for every piece that is not locked, with an optional request such as "warmer timber".
export async function repickScheme(projectId: string, schemeId: string, input: unknown) {
  reindexSoon({ type: "scheme", projectId });
  const parsed = steerSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const s = await schemeScope(projectId, schemeId);
  if (!s) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const needs = await needsOfScheme(s.ctx.studio.id, schemeId);
  if (!needs.length) return fail("This scheme has no pieces to re-pick. Propose new schemes instead.");
  if (needs.every((n) => n.lockedVariantId)) return fail("Every piece is locked. Unlock the ones to re-pick.");
  await db.update(roomSchemes).set({ status: "proposing", error: null, progress: STARTING }).where(eq(roomSchemes.id, schemeId));
  await log(s.ctx, "schemes.repicked", projectId, { scheme: s.scheme.name });
  await jobs.repickScheme(s.ctx.studio.id, schemeId, needs, parsed.data.steer || null);
  return { ok: true as const };
}

// Copies the scheme into the room's schedule as selected products, and sets the room's other schemes aside.
export async function chooseRoomScheme(projectId: string, schemeId: string) {
  reindexSoon({ projectId });
  const s = await schemeScope(projectId, schemeId);
  if (!s) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const result = await copyToSchedule(s.ctx.studio.id, schemeId);
  if (!result) return fail("This scheme cannot be chosen right now.");
  await log(s.ctx, "schemes.chosen", projectId, { scheme: s.scheme.name, pieces: result.copied, roomId: s.scheme.roomId });
  await advanceStage(s.ctx.studio.id, projectId, "selection", { userId: s.ctx.user.id, reason: "scheme_chosen" });
  return { ok: true as const, copied: result.copied };
}

// A fresh render of the scheme as it is now, for example after swapping pieces.
export async function renderSchemeAgain(projectId: string, schemeId: string) {
  const s = await schemeScope(projectId, schemeId);
  if (!s) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const [busy] = await db.select({ id: renders.id }).from(renders).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.schemeId, schemeId), eq(renders.status, "generating"))).limit(1);
  if (busy) return fail("A render of this scheme is already being made.");
  const [row] = await db.insert(renders).values({ studioId: s.ctx.studio.id, projectId, roomId: s.scheme.roomId, schemeId, baseKind: "none", createdBy: s.ctx.user.id }).returning({ id: renders.id });
  await jobs.render(s.ctx.studio.id, row.id);
  return { ok: true as const, renderId: row.id };
}

// Where each of a few schemes is up to, for the page to check every few seconds while they are being made.
// Kept small on purpose: no products or figures, just status and the progress line.
export async function schemeProgress(projectId: string, schemeIds: unknown) {
  const list = z.array(uuid).max(24).safeParse(schemeIds);
  if (!list.success) return missing;
  const s = await projectScope(projectId);
  if (!s) return missing;
  return { ok: true as const, schemes: await schemeStates(s.ctx.studio.id, projectId, list.data) };
}

// Takes a piece out of a scheme, for example one no supplier sells. The scheme's render is then out of date.
export async function removeSchemePiece(projectId: string, schemeId: string, pieceId: string) {
  reindexSoon({ type: "scheme", projectId });
  const s = await schemeScope(projectId, schemeId);
  if (!s || !ids(pieceId)) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const [piece] = await db.delete(schemePieces).where(and(eq(schemePieces.studioId, s.ctx.studio.id), eq(schemePieces.schemeId, schemeId), eq(schemePieces.id, pieceId))).returning({ name: schemePieces.name });
  if (!piece) return missing;
  await log(s.ctx, "schemes.piece_removed", projectId, { scheme: s.scheme.name, piece: piece.name });
  return { ok: true as const, wasChosen: s.scheme.status === "chosen" };
}

// Uses a product the designer found in the catalogue for a piece, such as one that had no supplier before. It joins
// the piece's shortlist so it can be swapped back and forth like any other.
export async function chooseProductForPiece(projectId: string, schemeId: string, pieceId: string, variantId: string) {
  reindexSoon({ type: "scheme", projectId });
  const s = await schemeScope(projectId, schemeId);
  if (!s || !ids(pieceId, variantId)) return missing;
  if (!settled(s.scheme.status)) return fail("Wait for this scheme to finish first.");
  const [piece] = await db.select().from(schemePieces).where(and(eq(schemePieces.studioId, s.ctx.studio.id), eq(schemePieces.schemeId, schemeId), eq(schemePieces.id, pieceId))).limit(1);
  if (!piece) return missing;
  const [variant] = await db
    .select({ id: productVariants.id, name: products.name, discontinuedAt: products.discontinuedAt })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(and(eq(productVariants.studioId, s.ctx.studio.id), eq(productVariants.id, variantId)))
    .limit(1);
  if (!variant) return fail("That product is no longer in the catalogue.");
  if (variant.discontinuedAt) return fail("The supplier has stopped listing that product. Choose another.");
  const reason = "Chosen by the designer from the catalogue.";
  await db.insert(schemePieceOptions).values({ studioId: s.ctx.studio.id, pieceId, variantId, fitScore: 90, reason }).onConflictDoNothing();
  await db.update(schemePieces).set({ variantId, reason }).where(eq(schemePieces.id, pieceId));
  await log(s.ctx, "schemes.piece_found", projectId, { scheme: s.scheme.name, piece: piece.name, product: variant.name });
  return { ok: true as const, wasChosen: s.scheme.status === "chosen", pieceName: piece.name };
}

