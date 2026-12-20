import "server-only";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { finishes, products, projectFinishes, projects, rooms, sampleRequests, suppliers } from "@/lib/db/schema";
import { finishKindLabels, type FinishKind } from "./validation";
import { previewImageSrc } from "@/lib/catalogue/picture-address";

// Every query takes the studio id and filters on it.

type FinishRow = typeof finishes.$inferSelect;

// Where to show a finish's picture from: our private copy through the studio's own route, or the supplier's address.
// A finish's own uploaded picture, or a picture link on the supplier's site fetched through the platform, so the
// browser never loads it from the supplier.
export const finishImageSrc = (f: Pick<FinishRow, "id" | "imagePathname" | "imageUrl">) => (f.imagePathname ? `/api/finishes/${f.id}/image?v=${f.imagePathname.slice(-12)}` : previewImageSrc(f.imageUrl));

export type FinishCard = {
  id: string;
  kind: FinishKind;
  kindLabel: string;
  name: string;
  brand: string | null;
  code: string | null;
  colourHex: string | null;
  imageSrc: string | null;
  imagePathname: string | null;
  imageUrl: string | null;
  supplierId: string | null;
  supplierName: string | null;
  finish: string | null;
  notes: string | null;
  priceNote: string | null;
  tags: string[];
};

export const toCard = (f: FinishRow, supplierName: string | null): FinishCard => ({
  id: f.id,
  kind: f.kind,
  kindLabel: finishKindLabels[f.kind],
  name: f.name,
  brand: f.brand,
  code: f.code,
  colourHex: f.colourHex,
  imageSrc: finishImageSrc(f),
  imagePathname: f.imagePathname,
  imageUrl: f.imageUrl,
  supplierId: f.supplierId,
  supplierName,
  finish: f.finish,
  notes: f.notes,
  priceNote: f.priceNote,
  tags: f.tags,
});

export async function listFinishes(studioId: string): Promise<FinishCard[]> {
  const rows = await db
    .select({ finish: finishes, supplierName: suppliers.name })
    .from(finishes)
    .leftJoin(suppliers, and(eq(finishes.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
    .where(eq(finishes.studioId, studioId))
    .orderBy(asc(finishes.kind), asc(finishes.name));
  return rows.map((r) => toCard(r.finish, r.supplierName));
}

export async function getFinish(studioId: string, finishId: string) {
  const rows = await db.select().from(finishes).where(and(eq(finishes.studioId, studioId), eq(finishes.id, finishId))).limit(1);
  return rows[0] ?? null;
}

export type ProjectFinishRow = { id: string; roomId: string | null; location: string; status: "proposed" | "approved"; finish: FinishCard };

export async function listProjectFinishes(studioId: string, projectId: string): Promise<ProjectFinishRow[]> {
  const rows = await db
    .select({ pf: projectFinishes, finish: finishes, supplierName: suppliers.name })
    .from(projectFinishes)
    .innerJoin(finishes, eq(projectFinishes.finishId, finishes.id))
    .leftJoin(suppliers, eq(finishes.supplierId, suppliers.id))
    .where(and(eq(projectFinishes.studioId, studioId), eq(projectFinishes.projectId, projectId), eq(finishes.studioId, studioId)))
    .orderBy(asc(projectFinishes.createdAt));
  return rows.map((r) => ({ id: r.pf.id, roomId: r.pf.roomId, location: r.pf.location, status: r.pf.status, finish: toCard(r.finish, r.supplierName) }));
}

// The finishes chosen for a room, and those for the whole project, in words for the render model.
export async function finishesForRender(studioId: string, projectId: string, roomId: string): Promise<string[]> {
  const rows = await db
    .select({ location: projectFinishes.location, status: projectFinishes.status, kind: finishes.kind, name: finishes.name, brand: finishes.brand, finish: finishes.finish, colourHex: finishes.colourHex })
    .from(projectFinishes)
    .innerJoin(finishes, eq(projectFinishes.finishId, finishes.id))
    .where(and(eq(projectFinishes.studioId, studioId), eq(projectFinishes.projectId, projectId), or(eq(projectFinishes.roomId, roomId), isNull(projectFinishes.roomId))))
    .orderBy(desc(projectFinishes.status), asc(projectFinishes.createdAt))
    .limit(12);
  return rows.map((r) => describeFinish(r));
}

export function describeFinish(r: { location: string; kind: FinishKind; name: string; brand: string | null; finish: string | null; colourHex: string | null }) {
  const what = [r.brand, r.name].filter(Boolean).join(" ");
  const details = [finishKindLabels[r.kind].toLowerCase(), r.finish, r.colourHex].filter(Boolean).join(", ");
  return `${r.location}: ${what} (${details})`;
}

export type SampleCard = {
  id: string;
  status: "requested" | "ordered" | "arrived" | "returned";
  description: string;
  quantity: number;
  notes: string | null;
  requestedAt: Date;
  arrivedAt: Date | null;
  dueBackOn: string | null;
  projectId: string | null;
  projectName: string | null;
  finishId: string | null;
  finishName: string | null;
  finishSwatch: { colourHex: string | null; imageSrc: string | null } | null;
  productId: string | null;
  productName: string | null;
  supplierName: string | null;
};

export async function listSamples(studioId: string): Promise<SampleCard[]> {
  const rows = await db
    .select({ sample: sampleRequests, projectName: projects.name, finish: finishes, productName: products.name, supplierName: suppliers.name })
    .from(sampleRequests)
    .leftJoin(projects, and(eq(sampleRequests.projectId, projects.id), eq(projects.studioId, studioId)))
    .leftJoin(finishes, and(eq(sampleRequests.finishId, finishes.id), eq(finishes.studioId, studioId)))
    .leftJoin(products, and(eq(sampleRequests.productId, products.id), eq(products.studioId, studioId)))
    .leftJoin(suppliers, and(eq(sampleRequests.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
    .where(eq(sampleRequests.studioId, studioId))
    .orderBy(desc(sampleRequests.requestedAt))
    .limit(500);
  return rows.map(({ sample, projectName, finish, productName, supplierName }) => ({
    id: sample.id,
    status: sample.status,
    description: sample.description,
    quantity: sample.quantity,
    notes: sample.notes,
    requestedAt: sample.requestedAt,
    arrivedAt: sample.arrivedAt,
    dueBackOn: sample.dueBackOn,
    projectId: sample.projectId,
    projectName,
    finishId: sample.finishId,
    finishName: finish ? [finish.brand, finish.name].filter(Boolean).join(" ") : null,
    finishSwatch: finish ? { colourHex: finish.colourHex, imageSrc: finishImageSrc(finish) } : null,
    productId: sample.productId,
    productName,
    supplierName,
  }));
}

export function listProjectsForPicker(studioId: string) {
  return db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.studioId, studioId)).orderBy(desc(projects.updatedAt)).limit(200);
}

export function listRoomsForProject(studioId: string, projectId: string) {
  return db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))).orderBy(asc(rooms.sortOrder), asc(rooms.createdAt));
}

export function listSupplierNames(studioId: string) {
  return db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.studioId, studioId)).orderBy(asc(suppliers.name));
}
