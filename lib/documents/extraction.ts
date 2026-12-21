import "server-only";
import { reindexNow } from "@/lib/knowledge/sync";
import { and, eq } from "drizzle-orm";
import mammoth from "mammoth";
import { extractBrief, type BriefSource } from "@/lib/ai/extract-brief";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { safeError } from "@/lib/log/safe-error";

const MAX_TEXT = 200_000;

// Reads a stored document, asks the model for a structured draft and saves the result on the document.
// The draft is never applied to the project here. The designer reviews and accepts it.
export async function runExtraction(studioId: string, documentId: string) {
  const where = and(eq(documents.studioId, studioId), eq(documents.id, documentId));
  try {
    const [doc] = await db.select().from(documents).where(where).limit(1);
    if (!doc) return;

    let source: BriefSource;
    let textContent = doc.textContent;
    if (textContent) {
      source = { text: textContent };
    } else if (doc.blobPathname) {
      const file = await readPrivateFile(doc.blobPathname);
      if (doc.contentType === "application/pdf") {
        source = { pdf: file };
      } else {
        textContent = doc.contentType?.includes("wordprocessingml") ? (await mammoth.extractRawText({ buffer: file })).value : file.toString("utf8");
        textContent = textContent.trim().slice(0, MAX_TEXT);
        if (textContent.length < 40) throw new UserFacingError("We could not find any readable text in that file.");
        source = { text: textContent };
      }
    } else {
      throw new UserFacingError("This document has no content to read.");
    }

    const extracted = await extractBrief(source);
    await db.update(documents).set({ extracted, textContent, status: "draft", error: null }).where(where);
    // The document's text can now be found by the assistant.
    await reindexNow(studioId, { type: "document", id: documentId });
  } catch (error) {
    console.error("Document extraction failed", safeError(error));
    const message = error instanceof UserFacingError ? error.message : "We could not read this document. You can try again, or enter the details by hand.";
    await db.update(documents).set({ status: "failed", error: message }).where(where);
  }
}

class UserFacingError extends Error {}
