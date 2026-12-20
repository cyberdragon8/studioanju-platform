import "server-only";
import { put } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { productDocuments, productImages, products } from "@/lib/db/schema";
import { galleryVariantColumns, productVariantColumns, tryStoreVariants } from "@/lib/catalogue/picture-store";
import { sniffImage } from "@/lib/inspiration/image-type";
import { clipGet } from "./fetch-page";

// Copies a clipped product's pictures and specification files into the studio's own private storage. Each
// address goes through the same checks as the page itself: public web addresses only, a size limit and a
// time limit. A picture or file that cannot be copied is skipped, and the product keeps its link to it.

const IMAGE_BYTES = 8 * 1024 * 1024;
const DOCUMENT_BYTES = 12 * 1024 * 1024;

async function copyImage(url: string) {
  try {
    const response = await clipGet(url, "image/*", IMAGE_BYTES, 10000);
    const type = sniffImage(response.body);
    return type ? { body: response.body, type } : null;
  } catch {
    return null;
  }
}

// The first picture becomes the product's main picture. The rest make up its gallery.
export async function storeClipImages(studioId: string, productId: string, urls: string[]): Promise<number> {
  const copies = await Promise.all(urls.map(copyImage));
  let stored = 0;
  let order = 0;
  for (const [i, copy] of copies.entries()) {
    try {
      if (i === 0) {
        if (copy) {
          const pathname = `studios/${studioId}/products/${productId}.${copy.type.extension}`;
          await put(pathname, copy.body, { access: "private", contentType: copy.type.contentType, addRandomSuffix: false, allowOverwrite: true });
          // Small copies for fast pages. Written every time, so a picture replaced at the same address never shows the old ones.
          const variants = await tryStoreVariants(studioId, copy.body);
          await db.update(products).set({ imageBlobPathname: pathname, imageContentType: copy.type.contentType, imageCheckedAt: new Date(), ...productVariantColumns(variants) }).where(and(eq(products.studioId, studioId), eq(products.id, productId)));
          stored++;
        } else {
          // Marked as tried, so the product's look is still described from its words.
          await db.update(products).set({ imageCheckedAt: new Date() }).where(and(eq(products.studioId, studioId), eq(products.id, productId)));
        }
        continue;
      }
      if (!copy) continue;
      const pathname = `studios/${studioId}/products/${productId}/gallery/${i}.${copy.type.extension}`;
      await put(pathname, copy.body, { access: "private", contentType: copy.type.contentType, addRandomSuffix: false, allowOverwrite: true });
      const variants = await tryStoreVariants(studioId, copy.body);
      await db.insert(productImages).values({ studioId, productId, sourceUrl: urls[i], blobPathname: pathname, contentType: copy.type.contentType, sortOrder: order++, ...galleryVariantColumns(variants) });
      stored++;
    } catch (error) {
      console.error("Storing a clipped picture failed", error instanceof Error ? error.message : error);
    }
  }
  return stored;
}

const isPdf = (body: Buffer) => body.length > 4 && body.subarray(0, 5).toString("latin1") === "%PDF-";

export async function storeClipDocuments(studioId: string, productId: string, documents: { name: string; url: string }[]): Promise<number> {
  let stored = 0;
  await Promise.all(
    documents.map(async (document) => {
      let file: Buffer | null = null;
      try {
        const response = await clipGet(document.url, "application/pdf", DOCUMENT_BYTES, 12000);
        file = isPdf(response.body) ? response.body : null;
      } catch {
        file = null;
      }
      try {
        const [row] = await db.insert(productDocuments).values({ studioId, productId, name: document.name, sourceUrl: document.url }).returning({ id: productDocuments.id });
        if (!file) return;
        const pathname = `studios/${studioId}/products/${productId}/files/${row.id}.pdf`;
        await put(pathname, file, { access: "private", contentType: "application/pdf", addRandomSuffix: false, allowOverwrite: true });
        await db.update(productDocuments).set({ blobPathname: pathname, contentType: "application/pdf", sizeBytes: file.length }).where(and(eq(productDocuments.studioId, studioId), eq(productDocuments.id, row.id)));
        stored++;
      } catch (error) {
        console.error("Storing a clipped file failed", error instanceof Error ? error.message : error);
      }
    }),
  );
  return stored;
}
