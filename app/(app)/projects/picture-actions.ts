"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { inspirationItems } from "@/lib/db/schema";
import { NotAnImageError, storeImage } from "@/lib/inspiration/store";
import { jobs } from "@/lib/jobs/start";
import { isPictureSource, SOURCE_NAMES } from "@/lib/pictures/refs";
import { shopPicture } from "@/lib/pictures/shop";
import { loadPictureRef } from "@/lib/pictures/sources";
import { getProject, listRooms } from "@/lib/projects/queries";
import { readPrivateFile } from "@/lib/storage";
import { safeError } from "@/lib/log/safe-error";

// Studio side actions on any project picture: Shop This Photo and Use as Inspiration. Team members who manage
// projects only, and only for a picture of a project in their own studio.

const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That picture no longer exists.");
const uuid = z.uuid();

async function scope(projectId: string, source: unknown, id: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success || !isPictureSource(source)) return null;
  const found = await getProject(ctx.studio.id, projectId);
  if (!found) return null;
  const ref = await loadPictureRef(ctx.studio.id, source, id);
  return ref && ref.projectId === projectId ? { ctx, ref } : null;
}

/** The pieces seen in a picture, each with the catalogue products that match it best. */
export async function shopThisPhoto(projectId: string, source: string, id: string) {
  const s = await scope(projectId, source, id);
  if (!s) return gone;
  try {
    return await shopPicture(s.ctx.studio.id, projectId, s.ref.source, s.ref.sourceId);
  } catch (error) {
    console.error("Shop This Photo failed", safeError(error));
    return fail("Matching products could not be found just now. Try again in a moment.");
  }
}

/** Copies any project picture into the project's Inspiration. A copy, so removing it there never removes the picture. */
export async function pictureToInspiration(projectId: string, source: string, id: string) {
  const s = await scope(projectId, source, id);
  if (!s) return gone;
  if (s.ref.source === "inspiration") return { ok: true as const, already: true };
  if (s.ref.contentType === "application/pdf") return fail("A PDF floor plan cannot be used as inspiration.");
  try {
    const stored = await storeImage(s.ctx.studio.id, projectId, await readPrivateFile(s.ref.pathname));
    const roomName = s.ref.roomId ? ((await listRooms(s.ctx.studio.id, projectId)).find((r) => r.id === s.ref.roomId)?.name ?? null) : null;
    const name = SOURCE_NAMES[s.ref.source];
    // Photos of the home as it is now are kept as room photos. Renders and tour pictures are a look to aim for.
    const asPhoto = s.ref.source === "site_photo" || s.ref.source === "visit_photo";
    await db.insert(inspirationItems).values({ studioId: s.ctx.studio.id, projectId, roomId: s.ref.roomId, source: asPhoto ? "photo" : "upload", title: roomName ? `${roomName}, ${name}` : name, createdBy: s.ctx.user.id, ...stored });
    await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "inspiration.photo_uploaded", meta: { projectId, via: s.ref.source } });
    await jobs.analyseImages(s.ctx.studio.id, projectId);
    return { ok: true as const, already: false };
  } catch (error) {
    if (!(error instanceof NotAnImageError)) console.error("Could not copy a picture to Inspiration", safeError(error));
    return fail("That picture could not be added to Inspiration. Try again.");
  }
}
