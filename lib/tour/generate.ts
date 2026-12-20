import "server-only";
import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { and, asc, eq, sql } from "drizzle-orm";
import { models } from "@/lib/ai/models";
import { generatePanoramaImage } from "@/lib/ai/panorama";
import type { RenderImage } from "@/lib/ai/render-room";
import { db } from "@/lib/db";
import { floorPlans, photoTourRooms, projectPhotos, type RenderReference } from "@/lib/db/schema";
import { formatDimensions } from "@/lib/format";
import { sniffImage } from "@/lib/inspiration/image-type";
import { removeStoredFile } from "@/lib/inspiration/store";
import { safeFetch } from "@/lib/net/safe-fetch";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { layoutForPlan } from "@/lib/plans/placements";
import { getRoom } from "@/lib/projects/queries";
import type { RenderItem, RenderPart } from "@/lib/renders/prompt";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { renderBasePanorama } from "./base-render";
import { chooseCentreYaw, insidePolygon, openingCentres, roomPolygon, rollForYaw, standingPointFor, type Point } from "./geometry";
import { encodeBase, finishPanorama, PANORAMA_WIDTH, prepareBase } from "./image";
import { buildPanoramaPrompt, buildPhotoPanoramaPrompt, MAX_PHOTO_TOUR_REFERENCES, MAX_SITE_PHOTOS, MAX_TOUR_REFERENCES } from "./prompt";
import { getTourById, getTourRoom, roomInputs } from "./queries";

const mm = (v: number | null) => (v ? `${v} mm` : null);
export const PANORAMA_FAILED = "This room's picture could not be made. Try again in a moment.";

// Makes one room's 360 degree picture. Runs as one step of the photo tour job, which retries it on failure, so an
// error is thrown back to the job until the last attempt, when the room is marked as failed instead.
//
// A room from the plan starts from its plain 360 degree view, drawn here from the plan and its placed furniture
// (lib/tour/base-render.ts). A room from site photos starts from those photos instead.
export async function generatePanorama(studioId: string, tourRoomId: string, lastAttempt: boolean) {
  const where = and(eq(photoTourRooms.studioId, studioId), eq(photoTourRooms.id, tourRoomId));
  try {
    const row = await getTourRoom(studioId, tourRoomId);
    if (!row || row.status !== "generating") return;
    const tour = await getTourById(studioId, row.tourId);
    if (!tour) return;
    const [plan] = tour.planId ? await db.select().from(floorPlans).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, tour.planId))).limit(1) : [];
    const geometry = plan?.geometry as PlanGeometry | undefined;
    const space = geometry?.rooms.find((r) => r.id === row.planRoomId);
    const fromPhotos = row.source === "photos";
    if (!fromPhotos && (!plan || !geometry || !space)) {
      await db.update(photoTourRooms).set({ status: "failed", stage: null, error: "This room is no longer on the floor plan.", updatedAt: new Date() }).where(where);
      return;
    }
    await db.update(photoTourRooms).set({ stage: fromPhotos ? "making" : "preparing", updatedAt: new Date() }).where(where);
    const projectRoom = row.roomId ? await getRoom(studioId, tour.projectId, row.roomId) : null;
    const inputs = await roomInputs(studioId, tour.projectId, projectRoom?.id ?? null);
    const roomName = projectRoom?.name ?? space?.name ?? "Room";

    // Product pictures: our stored copy when there is one, otherwise fetched from the supplier. Any that cannot be
    // fetched are described in words.
    const limit = fromPhotos ? MAX_PHOTO_TOUR_REFERENCES : MAX_TOUR_REFERENCES;
    const fetched: (RenderImage | null)[] = [];
    for (const [i, { option }] of inputs.items.entries()) {
      fetched.push(i < limit ? await productPicture(option.imageBlobPathname, option.imageUrl) : null);
    }
    const items: RenderItem[] = inputs.items.map(({ slot, option }, i) => ({
      slot: slot.name,
      quantity: slot.quantity,
      productName: option.productName,
      materials: option.materials,
      colour: option.colour,
      sizeText: [mm(option.widthMm) && `${mm(option.widthMm)} wide`, mm(option.depthMm) && `${mm(option.depthMm)} deep`, mm(option.heightMm) && `${mm(option.heightMm)} high`].filter(Boolean).join(", ") || null,
      hasImage: Boolean(fetched[i]),
    }));
    const productImages = fetched.filter((f): f is RenderImage => Boolean(f));
    const roomSize = projectRoom ? formatDimensions(projectRoom.lengthMm, projectRoom.widthMm, projectRoom.heightMm) : space && geometry ? formatDimensions(space.width, space.depth, geometry.ceilingHeight) : null;

    let parts: RenderPart[];
    let prompt: string;
    let images: RenderImage[];
    let fraction = 0;
    let at: Point | null = null;
    let basePathname: string | null = row.basePathname;
    if (fromPhotos) {
      const photos = row.roomId ? await sitePhotosFor(studioId, tour.projectId, row.roomId) : [];
      if (!photos.length) {
        await db.update(photoTourRooms).set({ status: "failed", stage: null, error: "This room has no site photos. Add photos on Site Photos, then try again.", updatedAt: new Date() }).where(where);
        return;
      }
      ({ prompt, parts } = buildPhotoPanoramaPrompt({ roomName, roomSize, profile: inputs.profile?.content ?? null, items, finishes: inputs.finishes, notes: row.notes, photos: photos.length }));
      images = [...photos, ...productImages];
    } else {
      at = standingPointFor(space!, row.standX != null && row.standY != null ? { x: row.standX, y: row.standY } : null);
      // Furniture placed on the plan inside this room shows as plain blocks in the view. The picture sent to the
      // model is turned so they sit in its middle, or with none placed, so the join falls away from every opening.
      const { pieces } = await layoutForPlan(studioId, tour.projectId, plan!.id, geometry!);
      const polygon = roomPolygon(space!);
      const mine = pieces.filter((p) => insidePolygon({ x: p.x, y: p.y }, polygon));
      const yaw = chooseCentreYaw(at, mine.map((p) => ({ x: p.x, y: p.y, area: p.size.widthMm * p.size.depthMm, flat: p.flat })), openingCentres(geometry!, space!));
      fraction = rollForYaw(yaw, PANORAMA_WIDTH) / PANORAMA_WIDTH;
      ({ prompt, parts } = buildPanoramaPrompt({ roomName, roomSize, profile: inputs.profile?.content ?? null, items, finishes: inputs.finishes, notes: row.notes, blocks: mine.length > 0 }));
      // The plain view, drawn from the plan, kept so the designer can see what the picture was made from.
      const captured = await encodeBase(renderBasePanorama(geometry!, at, mine.map((p) => ({ x: p.x, y: p.y, rotation: p.rotation, widthMm: p.size.widthMm, depthMm: p.size.depthMm, heightMm: p.size.heightMm }))));
      basePathname = `${projectPrefix(studioId, tour.projectId)}tour/base-${randomUUID()}.jpg`;
      await put(basePathname, captured, { access: "private", contentType: "image/jpeg", addRandomSuffix: false });
      await db.update(photoTourRooms).set({ basePathname, stage: "making", updatedAt: new Date() }).where(where);
      if (row.basePathname && row.basePathname !== basePathname) await removeStoredFile(row.basePathname);
      images = [{ data: await prepareBase(captured, fraction), contentType: "image/jpeg" }, ...productImages];
    }

    const { image, costUsd } = await generatePanoramaImage(parts, images, { wide: fromPhotos });
    const finished = await finishPanorama(image, fraction);

    const pathname = `${projectPrefix(studioId, tour.projectId)}tour/${randomUUID()}.jpg`;
    await put(pathname, finished, { access: "private", contentType: "image/jpeg", addRandomSuffix: false });
    const references: RenderReference[] = inputs.items.map(({ slot, option }, i) => ({ label: slot.name, productName: option.productName, supplierName: option.supplierName, variantId: option.variantId, used: Boolean(fetched[i]) }));
    const [updated] = await db
      .update(photoTourRooms)
      .set({
        status: "ready",
        stage: null,
        resultPathname: pathname,
        resultContentType: "image/jpeg",
        shotX: at?.x ?? null,
        shotY: at?.y ?? null,
        version: sql`${photoTourRooms.version} + 1`,
        prompt,
        model: models.panorama,
        references,
        costUsd: costUsd == null ? null : costUsd.toFixed(4),
        inputsKey: inputs.key,
        error: null,
        generatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(where, eq(photoTourRooms.status, "generating")))
      .returning({ id: photoTourRooms.id });
    // The earlier picture is replaced. If the room was reset while this one was being made, this one is dropped.
    if (!updated) await removeStoredFile(pathname);
    else if (row.resultPathname && row.resultPathname !== pathname) await removeStoredFile(row.resultPathname);
  } catch (error) {
    console.error("Photo tour room failed", tourRoomId, error);
    if (!lastAttempt) throw error;
    await db.update(photoTourRooms).set({ status: "failed", stage: null, error: PANORAMA_FAILED, updatedAt: new Date() }).where(where);
  }
}

async function productPicture(blobPathname: string | null, url: string | null): Promise<RenderImage | null> {
  try {
    const bytes = blobPathname ? await readPrivateFile(blobPathname) : url ? (await safeFetch(url, { maxBytes: 6 * 1024 * 1024, accept: "image/*", timeoutMs: 12000 })).body : null;
    const type = bytes ? sniffImage(bytes) : null;
    return bytes && type && type.contentType !== "image/gif" ? { data: bytes, contentType: type.contentType } : null;
  } catch {
    return null;
  }
}

// A room's site photos of the inside, in the order the designer sorted them.
async function sitePhotosFor(studioId: string, projectId: string, roomId: string): Promise<RenderImage[]> {
  const rows = await db
    .select({ pathname: projectPhotos.blobPathname })
    .from(projectPhotos)
    .where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, projectId), eq(projectPhotos.roomId, roomId), eq(projectPhotos.tag, "interior")))
    .orderBy(asc(projectPhotos.sortOrder), asc(projectPhotos.createdAt))
    .limit(MAX_SITE_PHOTOS);
  const out: RenderImage[] = [];
  for (const r of rows) {
    const picture = await productPicture(r.pathname, null);
    if (picture) out.push(picture);
  }
  return out;
}

// The rooms of a tour that are waiting to be made, for the job to work through.
export async function pendingTourRooms(studioId: string, tourId: string): Promise<string[]> {
  const rows = await db
    .select({ id: photoTourRooms.id })
    .from(photoTourRooms)
    .where(and(eq(photoTourRooms.studioId, studioId), eq(photoTourRooms.tourId, tourId), eq(photoTourRooms.status, "generating")));
  return rows.map((r) => r.id);
}

