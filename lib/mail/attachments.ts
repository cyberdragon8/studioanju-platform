import "server-only";
import { put } from "@vercel/blob";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { documents, mailAttachments } from "@/lib/db/schema";
import { projectPrefix, safeFilename } from "@/lib/storage";
import { safeError } from "@/lib/log/safe-error";

// Files that arrive with email, and files attached to outgoing mail. Only common document and picture types are
// kept, each capped in size. Received files are also saved to the project's documents, marked as from email.

export const MAX_INBOUND_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_INBOUND_FILES = 10;
export const MAX_OUTBOUND_FILE_BYTES = 10 * 1024 * 1024;

export const attachmentTypes: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "Picture",
  "image/png": "Picture",
  "image/gif": "Picture",
  "image/webp": "Picture",
  "image/heic": "Picture",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.ms-excel": "Excel",
  "text/csv": "Spreadsheet",
  "text/plain": "Text",
};

export function allowedAttachment(contentType: string, size: number, max: number): boolean {
  return Boolean(attachmentTypes[contentType.toLowerCase().split(";")[0].trim()]) && size > 0 && size <= max;
}

/** Where a studio's mail files live: under the project when there is one, so project access rules apply. */
export function mailFilePrefix(studioId: string, projectId: string | null) {
  return projectId ? `${projectPrefix(studioId, projectId)}mail/` : `studios/${studioId}/mail/`;
}

const documentName = (filename: string) => `From Email: ${filename}`.slice(0, 200);
const documentKind = (contentType: string) => (contentType.startsWith("image/") ? "photo" : "other") as "photo" | "other";

/** Saves one received file and records it on the message, and on the project's documents when there is a project. */
export async function storeInboundAttachment(input: { studioId: string; projectId: string | null; messageId: string; filename: string; contentType: string; content: Buffer }) {
  const contentType = input.contentType.toLowerCase().split(";")[0].trim();
  if (!allowedAttachment(contentType, input.content.byteLength, MAX_INBOUND_FILE_BYTES)) return null;
  const filename = safeFilename(input.filename || "attachment");
  let blobPath: string | null = null;
  try {
    const stored = await put(`${mailFilePrefix(input.studioId, input.projectId)}${input.messageId}/${filename}`, input.content, { access: "private", contentType, addRandomSuffix: true });
    blobPath = stored.pathname;
  } catch (error) {
    console.error("Saving an email attachment failed", safeError(error));
  }
  let documentId: string | null = null;
  if (blobPath && input.projectId) {
    const [doc] = await db
      .insert(documents)
      .values({ studioId: input.studioId, projectId: input.projectId, kind: documentKind(contentType), filename: documentName(input.filename || filename), blobPathname: blobPath, contentType, sizeBytes: input.content.byteLength, status: "stored" })
      .returning({ id: documents.id });
    documentId = doc.id;
  }
  const [row] = await db
    .insert(mailAttachments)
    .values({ studioId: input.studioId, messageId: input.messageId, blobPath, filename: (input.filename || filename).slice(0, 200), contentType, sizeBytes: input.content.byteLength, documentId })
    .returning();
  return row;
}

/** When unfiled mail is filed to a project, its files join the project's documents too. */
export async function addAttachmentsToProject(studioId: string, projectId: string, messageIds: string[]) {
  if (!messageIds.length) return;
  const files = await db
    .select()
    .from(mailAttachments)
    .where(and(eq(mailAttachments.studioId, studioId), inArray(mailAttachments.messageId, messageIds), isNull(mailAttachments.documentId)));
  for (const file of files) {
    if (!file.blobPath) continue;
    const [doc] = await db
      .insert(documents)
      .values({ studioId, projectId, kind: documentKind(file.contentType), filename: documentName(file.filename), blobPathname: file.blobPath, contentType: file.contentType, sizeBytes: file.sizeBytes, status: "stored" })
      .returning({ id: documents.id });
    await db.update(mailAttachments).set({ documentId: doc.id }).where(eq(mailAttachments.id, file.id));
  }
}
