import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { checkRender, type CheckImage } from "@/lib/ai/check-render";
import { models } from "@/lib/ai/models";
import { db } from "@/lib/db";
import { products, productVariants, renderChecks, renders } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { parseCheck, pieceCount, type CheckPiece, type RenderCheck } from "./check-rules";
import { inputCopy, productPicture } from "./pictures";
import { safeError } from "@/lib/log/safe-error";

// The product check made after every render: is each piece the real product, and was anything else drawn? Results
// live in render_checks. Until that table exists (its migration is run by the owner) every read here returns
// nothing and every write is skipped, so renders and schemes carry on exactly as before.

export type RenderCheckView = { status: "checking" | "ready" | "failed"; result: RenderCheck | null; costUsd: number | null; updatedAt: Date };

/** Postgres "undefined_table", wherever the driver put it. */
function missingTable(error: unknown): boolean {
  for (let e = error as { code?: string; cause?: unknown; message?: string } | undefined, depth = 0; e && depth < 5; e = e.cause as typeof e, depth++) {
    if (e.code === "42P01" || /relation "render_checks" does not exist/.test(e.message ?? "")) return true;
  }
  return false;
}

/** The check for each of a few renders, by render id. Empty when the table does not exist yet. */
export async function loadChecks(studioId: string, renderIds: string[]): Promise<Map<string, RenderCheckView>> {
  const ids = [...new Set(renderIds)];
  if (!ids.length) return new Map();
  try {
    const rows = await db
      .select({ renderId: renderChecks.renderId, status: renderChecks.status, result: renderChecks.result, costUsd: renderChecks.costUsd, updatedAt: renderChecks.updatedAt })
      .from(renderChecks)
      .where(and(eq(renderChecks.studioId, studioId), inArray(renderChecks.renderId, ids)));
    return new Map(rows.map((r) => [r.renderId, { status: r.status, result: r.result ?? null, costUsd: r.costUsd == null ? null : Number(r.costUsd), updatedAt: r.updatedAt }]));
  } catch (error) {
    if (missingTable(error)) return new Map();
    throw error;
  }
}

export async function loadCheck(studioId: string, renderId: string): Promise<RenderCheckView | null> {
  return (await loadChecks(studioId, [renderId])).get(renderId) ?? null;
}

/** Still being checked. A check that has said "checking" for ten minutes has stopped, and is not waited for. */
export const checkPending = (check: RenderCheckView | undefined | null, now = Date.now()) => check?.status === "checking" && now - check.updatedAt.getTime() < 10 * 60 * 1000;

/** Marks a render as about to be checked, just before it is shown as finished, so the page keeps watching for the result. */
export async function startCheck(studioId: string, renderId: string) {
  try {
    await save(studioId, renderId, { status: "checking", result: null, error: null });
  } catch (error) {
    if (!missingTable(error)) console.error("Could not mark the render for checking", renderId, safeError(error));
  }
}

async function save(studioId: string, renderId: string, values: Partial<typeof renderChecks.$inferInsert>) {
  await db
    .insert(renderChecks)
    .values({ studioId, renderId, ...values })
    .onConflictDoUpdate({ target: renderChecks.renderId, set: { ...values, updatedAt: sql`now()` } });
}

/**
 * Checks a finished render against its products. Runs as its own step straight after the render. A failure is
 * thrown so the step is tried again, except on the last attempt, when it is recorded as failed instead.
 * Returns false when there was nothing to check or the table does not exist yet.
 */
export async function checkFinishedRender(studioId: string, renderId: string, lastAttempt = true): Promise<boolean> {
  const [render] = await db.select().from(renders).where(and(eq(renders.studioId, studioId), eq(renders.id, renderId))).limit(1);
  if (!render || render.status !== "ready" || !render.resultPathname || !render.resultContentType) return false;
  const listed = render.references;
  if (!listed.length) return false;

  try {
    await save(studioId, renderId, { status: "checking", error: null });
  } catch (error) {
    if (missingTable(error)) return false;
    throw error;
  }

  try {
    // Each product's own photo, from our stored copy when there is one, otherwise the supplier's site.
    const variantIds = listed.flatMap((r) => (r.variantId ? [r.variantId] : []));
    const rows = variantIds.length
      ? await db
          .select({ variantId: productVariants.id, imageBlobPathname: products.imageBlobPathname, imageUrl: products.imageUrl })
          .from(productVariants)
          .innerJoin(products, eq(productVariants.productId, products.id))
          .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, variantIds)))
      : [];
    const byVariant = new Map(rows.map((r) => [r.variantId, r]));
    const pieces: CheckPiece[] = listed.map((r) => ({ label: r.label, productName: r.productName, quantity: pieceCount(r.quantity), ...(r.variantId ? { variantId: r.variantId } : {}) }));
    const images: (CheckImage | null)[] = [];
    for (const r of listed) {
      const source = r.variantId ? byVariant.get(r.variantId) : undefined;
      images.push(source ? await productPicture(source) : null);
    }
    // A 4K render is shrunk first: the check needs to see each piece, not every pixel, and the model limits its size.
    const picture: CheckImage = await inputCopy({ data: await readPrivateFile(render.resultPathname), contentType: render.resultContentType });
    const { raw, costUsd } = await checkRender(
      picture,
      pieces.map((p, i) => ({ ...p, supplierName: listed[i].supplierName, image: images[i] })),
    );
    const result = parseCheck(raw, pieces);
    await save(studioId, renderId, { status: "ready", result, model: models.verify, costUsd: costUsd == null ? null : costUsd.toFixed(4), error: null });
    return true;
  } catch (error) {
    console.error("Render check failed", renderId, safeError(error));
    if (!lastAttempt) throw error;
    await save(studioId, renderId, { status: "failed", error: "The render could not be checked just now." }).catch(() => undefined);
    return false;
  }
}
