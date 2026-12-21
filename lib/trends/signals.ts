import "server-only";
import { and, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { knowledgeReady } from "@/lib/catalogue/knowledge";
import { familiesFromWords } from "@/lib/catalogue/match-rank";
import { colourFamily } from "@/lib/catalogue/profile";
import { db } from "@/lib/db";
import { inspirationItems, productKnowledge, products, productVariants, slotOptions } from "@/lib/db/schema";
import type { SignalGroup } from "@/lib/db/schema/trends";
import { countSignals, emptyGroup, type SignalRow } from "./signal-counts";
import { safeError } from "@/lib/log/safe-error";

// The studio's own signals for a Trend Brief, all from its own records:
// - new arrivals in its catalogue in the last 60 days, by style, material and colour family, from each product's
//   profile (product_knowledge), against the 180 days before;
// - what its designers chose (selected options added in the last 60 days) and saved (inspiration they added);
// - pins synced from the Pinterest boards it has linked to projects.

const WINDOW_DAYS = 60;
const EARLIER_DAYS = 180;
const ROW_CAP = 4000;

const split = (text: string | null | undefined) => (text ?? "").split(/[,/;]| and /i).map((s) => s.trim()).filter(Boolean);

type ProductTraits = { id: string; styleTags: string[] | null; materials: string | null; colour: string | null; kMaterial: string | null; kFamily: string | null; kStyles: string[] | null };

const toRow = (p: ProductTraits): SignalRow => ({
  styles: [...(p.kStyles ?? []), ...(p.styleTags ?? [])],
  materials: p.kMaterial ? [p.kMaterial, ...split(p.materials).slice(0, 2)] : split(p.materials).slice(0, 3),
  colours: p.kFamily ? [p.kFamily] : familiesFromWords(p.colour ?? ""),
});

async function productTraits(studioId: string, where: ReturnType<typeof and>, limit = ROW_CAP): Promise<ProductTraits[]> {
  const profiled = await knowledgeReady();
  const base = { id: products.id, styleTags: products.styleTags, materials: products.materials, colour: products.colour };
  if (!profiled) {
    const rows = await db.select(base).from(products).where(and(eq(products.studioId, studioId), where)).limit(limit);
    return rows.map((r) => ({ ...r, kMaterial: null, kFamily: null, kStyles: null }));
  }
  return db
    .select({ ...base, kMaterial: productKnowledge.primaryMaterial, kFamily: productKnowledge.colourFamily, kStyles: productKnowledge.styleTags })
    .from(products)
    .leftJoin(productKnowledge, eq(productKnowledge.productId, products.id))
    .where(and(eq(products.studioId, studioId), where))
    .limit(limit);
}

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

/** New catalogue arrivals in the last 60 days, against the 180 days before. */
export async function catalogueSignals(studioId: string, now = new Date()): Promise<SignalGroup> {
  const [recent, earlier] = await Promise.all([
    productTraits(studioId, and(gt(products.createdAt, daysAgo(now, WINDOW_DAYS)), isNull(products.discontinuedAt))),
    productTraits(studioId, and(gt(products.createdAt, daysAgo(now, WINDOW_DAYS + EARLIER_DAYS)), lte(products.createdAt, daysAgo(now, WINDOW_DAYS)))),
  ]);
  return countSignals(recent.map(toRow), earlier.map(toRow));
}

/** Products the studio's designers selected for items in the last 60 days. */
export async function chosenSignals(studioId: string, now = new Date()): Promise<SignalGroup> {
  const chosen = await db
    .selectDistinct({ productId: productVariants.productId })
    .from(slotOptions)
    .innerJoin(productVariants, eq(slotOptions.variantId, productVariants.id))
    .where(and(eq(slotOptions.studioId, studioId), eq(slotOptions.selected, true), gt(slotOptions.createdAt, daysAgo(now, WINDOW_DAYS))))
    .limit(ROW_CAP);
  if (!chosen.length) return emptyGroup();
  const rows = await productTraits(studioId, inArray(products.id, chosen.map((c) => c.productId)));
  return countSignals(rows.map(toRow));
}

/** What the studio saved as inspiration in the last 60 days (pinterest: only synced pins; otherwise everything else). */
export async function inspirationSignals(studioId: string, pinterest: boolean, now = new Date()): Promise<SignalGroup> {
  const rows = await db
    .select({ analysis: inspirationItems.analysis })
    .from(inspirationItems)
    .where(
      and(
        eq(inspirationItems.studioId, studioId),
        eq(inspirationItems.status, "analysed"),
        gt(inspirationItems.createdAt, daysAgo(now, WINDOW_DAYS)),
        pinterest ? eq(inspirationItems.source, "pinterest") : sql`${inspirationItems.source} in ('link', 'upload')`,
      ),
    )
    .limit(ROW_CAP);
  return countSignals(
    rows.flatMap((r) =>
      r.analysis
        ? [{ styles: r.analysis.styleTags ?? [], materials: r.analysis.materials ?? [], colours: [...new Set((r.analysis.palette ?? []).map((c) => colourFamily(c.hex, c.name)))] }]
        : [],
    ),
  );
}

export type StudioSignals = { catalogue: SignalGroup; chosen: SignalGroup; inspiration: SignalGroup; pinterest: SignalGroup };

/** Every first party signal for the brief. A part that fails is left empty rather than failing the brief. */
export async function studioSignals(studioId: string, now = new Date()): Promise<StudioSignals> {
  const safe = (p: Promise<SignalGroup>) =>
    p.catch((error) => {
      console.error("A trend signal could not be read", safeError(error));
      return emptyGroup();
    });
  const [catalogue, chosen, inspiration, pinterest] = await Promise.all([safe(catalogueSignals(studioId, now)), safe(chosenSignals(studioId, now)), safe(inspirationSignals(studioId, false, now)), safe(inspirationSignals(studioId, true, now))]);
  return { catalogue, chosen, inspiration, pinterest };
}
