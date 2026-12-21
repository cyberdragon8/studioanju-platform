"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { buildConceptPrompt, generateConceptImages } from "@/lib/ai/concept-image";
import { embedText } from "@/lib/ai/embed";
import { draftStyleProfile, profileText } from "@/lib/ai/style-profile";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { inspirationItems, pinterestBoards, styleProfiles } from "@/lib/db/schema";
import { jobs } from "@/lib/jobs/start";
import { MAX_IMAGE_BYTES, sniffImage } from "@/lib/inspiration/image-type";
import { extractPagePreview } from "@/lib/inspiration/page-preview";
import { parseBoardUrl } from "@/lib/inspiration/pinterest";
import { syncBoard } from "@/lib/inspiration/pinterest-sync";
import { addKeyImage, removeKeyImage } from "@/lib/inspiration/key-images";
import { getBoard, getInspirationItem, getStyleProfile, listInspiration } from "@/lib/inspiration/queries";
import { NotAnImageError, removeStoredFile, storeImage } from "@/lib/inspiration/store";
import { FetchBlockedError, safeFetch } from "@/lib/net/safe-fetch";
import { getProject, getRoom } from "@/lib/projects/queries";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { boardSchema, conceptSchema, formToProfile, itemSchema, linkSchema, profileSchema, registerImageSchema, saveLinkSchema } from "@/lib/validation/inspiration";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, targetId: string, meta?: Record<string, unknown>) =>
  audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "project", targetId, meta });

// Confirms the project (and room, when given) belong to the signed-in studio.
async function scope(projectId: string, roomId: string | null = null) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(projectId).success) return null;
  const found = await getProject(ctx.studio.id, projectId);
  if (!found) return null;
  const room = roomId ? await getRoom(ctx.studio.id, projectId, roomId) : null;
  if (roomId && !room) return null;
  return { ctx, project: found.project, room };
}
const missing = fail("That project or room no longer exists.");
const startAnalysis = (ctx: StudioContext, projectId: string) => jobs.analyseImages(ctx.studio.id, projectId);

// ----- Links -----

export async function previewLink(projectId: string, input: unknown) {
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!(await scope(projectId))) return missing;
  try {
    const response = await safeFetch(parsed.data.url, { maxBytes: 4 * 1024 * 1024, accept: "text/html,image/*" });
    if (response.contentType.startsWith("image/")) return { ok: true as const, pageUrl: response.url, title: "", description: "", images: [response.url] };
    const preview = extractPagePreview(response.body.toString("utf8"), response.url);
    if (!preview.images.length) return fail("No usable images were found on that page. Try saving the image and uploading it instead.");
    return { ok: true as const, pageUrl: response.url, ...preview };
  } catch (error) {
    return fail(error instanceof FetchBlockedError ? error.message : "That page could not be opened. Check the link, or upload the image instead.");
  }
}

export async function saveLinkImages(projectId: string, input: unknown) {
  const parsed = saveLinkSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId, parsed.data.roomId || null);
  if (!s) return missing;

  let saved = 0;
  for (const imageUrl of parsed.data.images) {
    try {
      const image = await safeFetch(imageUrl, { maxBytes: MAX_IMAGE_BYTES, accept: "image/*" });
      const stored = await storeImage(s.ctx.studio.id, projectId, image.body);
      await db.insert(inspirationItems).values({ studioId: s.ctx.studio.id, projectId, roomId: s.room?.id ?? null, source: "link", sourceUrl: parsed.data.pageUrl, title: parsed.data.title || null, createdBy: s.ctx.user.id, ...stored });
      saved++;
    } catch (error) {
      if (!(error instanceof FetchBlockedError) && !(error instanceof NotAnImageError)) console.error("Link image save failed", safeError(error));
    }
  }
  if (!saved) return fail("None of those images could be saved. The site may block downloads. Try uploading the image instead.");
  await log(s.ctx, "inspiration.link_saved", projectId, { saved });
  await startAnalysis(s.ctx, projectId);
  return { ok: true as const, saved, skipped: parsed.data.images.length - saved };
}

// ----- Uploads -----

export async function registerImageUpload(input: unknown) {
  const parsed = registerImageSchema.safeParse(input);
  if (!parsed.success) return fail("That upload could not be saved. Try again.");
  const d = parsed.data;
  const s = await scope(d.projectId, d.roomId || null);
  if (!s) return missing;
  if (!d.pathname.startsWith(projectPrefix(s.ctx.studio.id, d.projectId)) || d.pathname.includes("..")) return fail("That upload could not be saved. Try again.");

  // Trust the file's real contents, not what the browser said it was.
  const bytes = await readPrivateFile(d.pathname).catch(() => null);
  const type = bytes ? sniffImage(bytes) : null;
  if (!bytes || !type) {
    await removeStoredFile(d.pathname);
    return fail("That file is not a JPG, PNG, WebP or GIF image.");
  }
  await db.insert(inspirationItems).values({ studioId: s.ctx.studio.id, projectId: d.projectId, roomId: s.room?.id ?? null, source: d.kind, title: d.title || null, blobPathname: d.pathname, contentType: type.contentType, sizeBytes: bytes.byteLength, createdBy: s.ctx.user.id });
  await log(s.ctx, d.kind === "photo" ? "inspiration.photo_uploaded" : "inspiration.image_uploaded", d.projectId);
  await startAnalysis(s.ctx, d.projectId);
  return { ok: true as const };
}

// ----- Pinterest -----

export async function addBoard(projectId: string, input: unknown) {
  const parsed = boardSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId, parsed.data.roomId || null);
  if (!s) return missing;
  const ref = parseBoardUrl(parsed.data.url)!;

  const inserted = await db
    .insert(pinterestBoards)
    .values({ studioId: s.ctx.studio.id, projectId, roomId: s.room?.id ?? null, url: ref.url, username: ref.username, boardSlug: ref.boardSlug })
    .onConflictDoNothing()
    .returning();
  if (!inserted[0]) return { ok: false as const, fieldErrors: { url: ["That board is already linked to this project"] } };

  const result = await syncBoard(inserted[0]);
  await log(s.ctx, "inspiration.board_linked", projectId, { board: ref.url });
  if (!result.ok) {
    // Keep the link so the designer can still open the board, but tell them the import did not work.
    return { ok: true as const, added: 0, warning: result.error };
  }
  await startAnalysis(s.ctx, projectId);
  return { ok: true as const, added: result.added, warning: null };
}

export async function syncBoardNow(projectId: string, boardId: string) {
  const s = await scope(projectId);
  const board = s && uuid.safeParse(boardId).success ? await getBoard(s.ctx.studio.id, projectId, boardId) : null;
  if (!s || !board) return fail("That board is no longer linked.");
  const result = await syncBoard(board);
  if (!result.ok) return fail(result.error);
  await startAnalysis(s.ctx, projectId);
  return { ok: true as const, added: result.added };
}

export async function removeBoard(projectId: string, boardId: string) {
  const s = await scope(projectId);
  if (!s || !uuid.safeParse(boardId).success) return fail("That board is no longer linked.");
  // Pins already imported stay in the project.
  await db.delete(pinterestBoards).where(and(eq(pinterestBoards.studioId, s.ctx.studio.id), eq(pinterestBoards.projectId, projectId), eq(pinterestBoards.id, boardId)));
  await log(s.ctx, "inspiration.board_removed", projectId);
  return { ok: true as const };
}

// ----- AI concept images -----

export async function generateConcepts(projectId: string, input: unknown) {
  const parsed = conceptSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId, parsed.data.roomId || null);
  if (!s) return missing;

  const profile = (await getStyleProfile(s.ctx.studio.id, projectId, s.room?.id ?? null)) ?? (s.room ? await getStyleProfile(s.ctx.studio.id, projectId, null) : null);
  const prompt = buildConceptPrompt(parsed.data.prompt, s.room?.name ?? null, profile?.content ?? null);
  let images: Buffer[];
  try {
    images = await generateConceptImages(prompt, Number(parsed.data.count));
  } catch (error) {
    console.error("Concept image generation failed", safeError(error));
    return fail("The images could not be made just now. Try again in a moment.");
  }
  for (const image of images) {
    const stored = await storeImage(s.ctx.studio.id, projectId, image);
    await db.insert(inspirationItems).values({ studioId: s.ctx.studio.id, projectId, roomId: s.room?.id ?? null, source: "generated", title: "AI Concept", prompt: parsed.data.prompt, createdBy: s.ctx.user.id, ...stored });
  }
  await log(s.ctx, "inspiration.concepts_generated", projectId, { count: images.length });
  await startAnalysis(s.ctx, projectId);
  return { ok: true as const, count: images.length };
}

// ----- Items -----

export async function updateItem(projectId: string, itemId: string, input: unknown) {
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId, parsed.data.roomId || null);
  if (!s || !uuid.safeParse(itemId).success) return missing;
  const updated = await db
    .update(inspirationItems)
    .set({ note: parsed.data.note || null, roomId: s.room?.id ?? null, onMoodboard: parsed.data.onMoodboard })
    .where(and(eq(inspirationItems.studioId, s.ctx.studio.id), eq(inspirationItems.projectId, projectId), eq(inspirationItems.id, itemId)))
    .returning({ id: inspirationItems.id });
  return updated[0] ? { ok: true as const } : fail("That image no longer exists.");
}

export async function deleteItem(projectId: string, itemId: string) {
  const s = await scope(projectId);
  const item = s && uuid.safeParse(itemId).success ? await getInspirationItem(s.ctx.studio.id, itemId) : null;
  if (!s || !item || item.projectId !== projectId) return fail("That image no longer exists.");
  await db.delete(inspirationItems).where(and(eq(inspirationItems.studioId, s.ctx.studio.id), eq(inspirationItems.id, itemId)));
  await removeStoredFile(item.blobPathname);
  await log(s.ctx, "inspiration.item_removed", projectId);
  return { ok: true as const };
}

export async function retryAnalysis(projectId: string) {
  const s = await scope(projectId);
  if (!s) return missing;
  await db
    .update(inspirationItems)
    .set({ status: "pending" })
    .where(and(eq(inspirationItems.studioId, s.ctx.studio.id), eq(inspirationItems.projectId, projectId), inArray(inspirationItems.status, ["failed"])));
  await startAnalysis(s.ctx, projectId);
  return { ok: true as const };
}

// ----- Style profile -----

// Returns a draft for the designer to edit. Nothing is saved here.
export async function draftProfile(projectId: string, roomId: string) {
  const s = await scope(projectId, roomId || null);
  if (!s) return missing;
  const items = (await listInspiration(s.ctx.studio.id, projectId)).filter((i) => i.analysis && (!s.room || i.roomId === s.room.id || i.roomId === null));
  const inspiration = items.filter((i) => i.source !== "photo").map((i) => i.analysis!);
  if (!inspiration.length && !s.project.brief) return fail("Add some inspiration images or a design brief first, so there is something to base the profile on.");
  try {
    const content = await draftStyleProfile({
      scope: s.room ? `${s.room.name} in ${s.project.name}` : `the whole project, ${s.project.name}`,
      brief: s.project.brief,
      constraints: s.project.constraints,
      inspiration: inspiration.slice(0, 40),
      existingRoom: items.filter((i) => i.source === "photo").map((i) => i.analysis!).slice(0, 10),
    });
    return { ok: true as const, content, imagesUsed: inspiration.length };
  } catch (error) {
    console.error("Style profile draft failed", safeError(error));
    return fail("The profile could not be drafted just now. Try again in a moment.");
  }
}

export async function saveProfile(projectId: string, roomId: string, input: unknown) {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(projectId, roomId || null);
  if (!s) return missing;
  const existing = await getStyleProfile(s.ctx.studio.id, projectId, s.room?.id ?? null);
  // The form never shows key images, so the ones already marked are kept.
  const content = { ...formToProfile(parsed.data), ...(existing?.content.keyImages?.length ? { keyImages: existing.content.keyImages } : {}) };
  // The embedding lets products be matched to this profile later. Saving still works if it cannot be made.
  const embedding = await embedText(profileText(content)).catch((error) => {
    console.error("Profile embedding failed", safeError(error));
    return null;
  });
  const values = { content, embedding, updatedBy: s.ctx.user.id, updatedAt: new Date() };
  if (existing) await db.update(styleProfiles).set(values).where(and(eq(styleProfiles.studioId, s.ctx.studio.id), eq(styleProfiles.id, existing.id)));
  else await db.insert(styleProfiles).values({ studioId: s.ctx.studio.id, projectId, roomId: s.room?.id ?? null, ...values });
  await log(s.ctx, "inspiration.profile_saved", projectId, { roomId: s.room?.id ?? null });
  return { ok: true as const };
}

/**
 * Add to Style Profile: marks the picture as a key image of its room's style profile (or the whole project's) and
 * adds its colours, materials and style words to that profile for the designer to review. With `on` false it takes
 * the picture off again, with only the words and colours it added.
 */
export async function setKeyImage(projectId: string, itemId: string, on: boolean) {
  const s = await scope(projectId);
  const item = s && uuid.safeParse(itemId).success ? await getInspirationItem(s.ctx.studio.id, itemId) : null;
  if (!s || !item || item.projectId !== projectId) return fail("That image no longer exists.");
  const roomId = item.roomId ?? null;
  const existing = await getStyleProfile(s.ctx.studio.id, projectId, roomId);
  if (!on && !existing) return { ok: true as const };
  // A room with no profile of its own starts from the whole project's, so the room keeps the look it showed before.
  const inherited = !existing && roomId ? await getStyleProfile(s.ctx.studio.id, projectId, null) : null;
  const start = existing?.content ?? (inherited ? { ...inherited.content, keyImages: [] } : null);
  const content = on ? addKeyImage(start, item.id, item.analysis) : removeKeyImage(existing!.content, item.id);
  const embedding = await embedText(profileText(content)).catch((error) => {
    console.error("Profile embedding failed", safeError(error));
    return null;
  });
  const values = { content, embedding, updatedBy: s.ctx.user.id, updatedAt: new Date() };
  if (existing) await db.update(styleProfiles).set(values).where(and(eq(styleProfiles.studioId, s.ctx.studio.id), eq(styleProfiles.id, existing.id)));
  else await db.insert(styleProfiles).values({ studioId: s.ctx.studio.id, projectId, roomId, ...values });
  await log(s.ctx, on ? "inspiration.key_image_added" : "inspiration.key_image_removed", projectId, { itemId: item.id, roomId });
  return { ok: true as const };
}
