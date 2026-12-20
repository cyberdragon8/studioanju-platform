import "server-only";
import { and, eq } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";
import { productTypeName } from "@/lib/catalogue/product-types";
import { findSchemeCandidates, loadPricingRules, type Pricing } from "@/lib/schemes/candidates";
import { understandRef } from "./indexer";
import { SHOPPABLE, type PictureSource } from "./refs";
import { getPicture } from "./retrieve";
import { rankForPiece } from "./shop-rank";
import { loadPictureRef } from "./sources";
import { pieceText, shoppablePieces, type PicturePiece } from "./understanding";
import { formatSupplierPrice } from "@/lib/pricing/poa";
import { trendContextFor } from "@/lib/trends/queries";

// Shop This Photo: for each piece seen in a picture, the catalogue products that look most like it, of the same type
// and a similar size, from the studio's active suppliers, in stock and priced. Studio side only.

const CANDIDATES = 24;
const PER_PIECE = 4;

export type ShopProduct = { productId: string; variantId: string; name: string; supplierName: string; productType: string; imageSrc: string | null; url: string | null; price: string | null; size: string | null; score: number; trend?: { label: string; reason: string } | null };
export type ShopPiece = { piece: PicturePiece; typeName: string; products: ShopProduct[] };
export type ShopResult = { ok: true; pieces: ShopPiece[]; summary: string | null } | { ok: false; formError: string };

const sizeText = (p: { widthMm: number | null; depthMm: number | null; heightMm: number | null }) => [p.widthMm && `W ${p.widthMm}`, p.depthMm && `D ${p.depthMm}`, p.heightMm && `H ${p.heightMm}`].filter(Boolean).join(" ") || null;

async function pricingFor(studioId: string, projectId: string): Promise<Pricing> {
  const [[p], rules] = await Promise.all([db.select({ sellPolicy: projects.sellPolicy, sellAdjustBps: projects.sellAdjustBps }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1), loadPricingRules(studioId)]);
  return { rules, policy: { policy: p?.sellPolicy === "markup" || p?.sellPolicy === "discount" ? p.sellPolicy : "retail", adjustBps: p?.sellAdjustBps ?? 0 } };
}

/** The picture's pieces with matching products. Looks at the picture first if it has not been looked at yet. */
export async function shopPicture(studioId: string, projectId: string, source: PictureSource, sourceId: string): Promise<ShopResult> {
  if (!SHOPPABLE.includes(source)) return { ok: false, formError: "Shop This Photo works on photos, renders and inspiration." };
  const ref = await loadPictureRef(studioId, source, sourceId);
  if (!ref || ref.projectId !== projectId) return { ok: false, formError: "That picture no longer exists." };
  let picture = await getPicture(studioId, source, sourceId);
  if (!picture || picture.status !== "ready" || picture.pathname !== ref.pathname) {
    await understandRef(ref, { force: true });
    picture = await getPicture(studioId, source, sourceId);
  }
  const u = picture?.status === "ready" ? picture.understanding : null;
  if (!u) return { ok: false, formError: "This picture could not be read just now. Try again in a moment." };

  const pieces = shoppablePieces(u);
  if (!pieces.length) return { ok: true, pieces: [], summary: u.summary };
  // The approved Trend Brief only when trends are switched on for this project; otherwise null and nothing changes.
  const [pricing, trend] = await Promise.all([pricingFor(studioId, projectId), trendContextFor(studioId, projectId, "products")]);
  const found = await Promise.all(
    pieces.map(async (piece): Promise<ShopPiece> => {
      const text = pieceText(piece);
      const vector = await embedText(text);
      // Through the one product matcher: by description, by the piece's words against product pictures, and by keywords.
      const candidates = await findSchemeCandidates(studioId, { productType: piece.type, vector, text, maxSizeMm: null, limit: CANDIDATES, pricing, trend });
      const ranked = rankForPiece(piece, candidates, PER_PIECE);
      return {
        piece,
        typeName: productTypeName(piece.type),
        products: ranked.map(({ candidate: c, score }) => ({ productId: c.productId, variantId: c.variantId, name: c.name, supplierName: c.supplierName, productType: c.productType, imageSrc: c.imageSrc, url: c.url, price: formatSupplierPrice(c.figures.sellCents), size: sizeText(c), score, ...(c.trend ? { trend: c.trend } : {}) })),
      };
    }),
  );
  return { ok: true, pieces: found, summary: u.summary };
}
