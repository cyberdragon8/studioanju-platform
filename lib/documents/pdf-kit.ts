import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/lib/db";
import { studioBranding } from "@/lib/db/schema";
import { safeFetch } from "@/lib/net/safe-fetch";
import { readPrivateFile } from "@/lib/storage";

// Shared pieces for the studio's branded PDFs: logo, colours, heading font and pictures.

export type PdfImage = { data: Buffer; format: "png" | "jpg" };
export type PdfBranding = { primaryColor: string; accentColor: string; logo: PdfImage | null };

// Instrument Serif, the app's heading face, is used when its TTF has been added to public/fonts.
// Otherwise headings fall back to Times, which ships with the PDF library.
let headingFamily: string | null = null;
export function headingFont(): string {
  if (headingFamily) return headingFamily;
  const file = join(process.cwd(), "public", "fonts", "InstrumentSerif-Regular.ttf");
  if (existsSync(file)) {
    Font.register({ family: "Instrument Serif", src: file });
    headingFamily = "Instrument Serif";
  } else headingFamily = "Times-Roman";
  return headingFamily;
}

// PDFs can embed PNG and JPG. Anything else is left out and the layout shows a plain block instead.
export function pdfImageFormat(contentType: string | null | undefined): "png" | "jpg" | null {
  const type = (contentType ?? "").toLowerCase();
  return type.startsWith("image/png") ? "png" : type.startsWith("image/jpeg") || type.startsWith("image/jpg") ? "jpg" : null;
}

export async function storedPdfImage(pathname: string | null, contentType: string | null): Promise<PdfImage | null> {
  const format = pdfImageFormat(contentType);
  if (!pathname || !format) return null;
  try {
    return { data: await readPrivateFile(pathname), format };
  } catch {
    return null;
  }
}

// A product's medium WebP copy (1600 pixels wide), turned into a high quality JPG on white because PDFs cannot hold
// WebP. Sharp in print, and it works for originals that were WebP or GIF too.
async function mediumPdfImage(pathname: string | null | undefined): Promise<PdfImage | null> {
  if (!pathname) return null;
  try {
    const data = await sharp(await readPrivateFile(pathname)).flatten({ background: "#ffffff" }).withIccProfile("srgb").jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
    return { data, format: "jpg" };
  } catch {
    return null;
  }
}

// A product's picture: its medium copy when made, otherwise our stored copy, otherwise the supplier's address,
// fetched with the same private address checks as any other outside link. Gives up quickly so one slow supplier
// cannot stall a PDF.
export async function productPdfImage(p: { imageBlobPathname: string | null; imageContentType: string | null; imageUrl: string | null; imageMediumPathname?: string | null }): Promise<PdfImage | null> {
  const medium = await mediumPdfImage(p.imageMediumPathname);
  if (medium) return medium;
  const stored = await storedPdfImage(p.imageBlobPathname, p.imageContentType);
  if (stored || !p.imageUrl) return stored;
  try {
    const response = await safeFetch(p.imageUrl, { maxBytes: 4 * 1024 * 1024, accept: "image/png,image/jpeg", timeoutMs: 4000 });
    const format = pdfImageFormat(response.contentType);
    return format ? { data: response.body, format } : null;
  } catch {
    return null;
  }
}

async function loadLogo(logoUrl: string | null | undefined, requestUrl: string): Promise<PdfImage | null> {
  if (!logoUrl) return null;
  try {
    const response = await fetch(new URL(logoUrl, requestUrl), { signal: AbortSignal.timeout(5000) });
    const format = pdfImageFormat(response.headers.get("content-type"));
    if (!response.ok || !format) return null;
    return { data: Buffer.from(await response.arrayBuffer()), format };
  } catch {
    return null;
  }
}

export async function loadBranding(studioId: string, requestUrl: string): Promise<PdfBranding> {
  const [row] = await db.select().from(studioBranding).where(eq(studioBranding.studioId, studioId)).limit(1);
  return { primaryColor: row?.primaryColor ?? "#1a1714", accentColor: row?.accentColor ?? "#c4453f", logo: await loadLogo(row?.logoUrl, requestUrl) };
}

// Runs jobs a few at a time, so a long schedule does not open dozens of connections at once.
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

export const fileSlug = (name: string, fallback: string) => name.replace(/[^\w ]+/g, "").trim().replace(/\s+/g, "-") || fallback;
