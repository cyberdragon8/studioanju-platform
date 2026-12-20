import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { inspirationItems, products } from "@/lib/db/schema";
import { fileSlug, headingFont, loadBranding, mapLimit, productPdfImage, storedPdfImage, type PdfImage } from "@/lib/documents/pdf-kit";
import { formatTimestamp } from "@/lib/format";
import { boardFor, loadBoardSources } from "@/lib/moodboards/queries";
import { renderMoodboardPdf } from "@/lib/moodboards/pdf";
import { getProject, getRoom } from "@/lib/projects/queries";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";

// The arranged moodboard as a branded PDF: a cover, the board at its chosen size, then the palette and materials.
// Studio only. Clients see boards through presentations.
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const ctx = await getContext();
  const { projectId } = await params;
  const roomParam = new URL(request.url).searchParams.get("room");
  if (!ctx || ctx.role === "client" || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return new Response("Not found", { status: 404 });
  if (!z.uuid().safeParse(projectId).success || (roomParam && !z.uuid().safeParse(roomParam).success)) return new Response("Not found", { status: 404 });

  const [found, room] = await Promise.all([getProject(ctx.studio.id, projectId), roomParam ? getRoom(ctx.studio.id, projectId, roomParam) : null]);
  if (!found || (roomParam && !room)) return new Response("Not found", { status: 404 });
  const roomId = room?.id ?? null;
  const title = room ? room.name : found.project.name;
  const sources = await loadBoardSources(ctx.studio.id, projectId, roomId);
  const { doc } = await boardFor(ctx.studio.id, projectId, roomId, title, sources);

  const inspirationIds = [...new Set(doc.items.filter((i) => i.kind === "inspiration" && i.refId).map((i) => i.refId!))];
  const productIds = [...new Set(doc.items.filter((i) => i.kind === "product" && i.refId).map((i) => i.refId!))];
  const [imageRows, productRows, branding] = await Promise.all([
    inspirationIds.length ? db.select({ id: inspirationItems.id, pathname: inspirationItems.blobPathname, type: inspirationItems.contentType }).from(inspirationItems).where(and(eq(inspirationItems.studioId, ctx.studio.id), eq(inspirationItems.projectId, projectId), inArray(inspirationItems.id, inspirationIds))) : [],
    productIds.length ? db.select({ id: products.id, name: products.name, materials: products.materials, colour: products.colour, imageBlobPathname: products.imageBlobPathname, imageContentType: products.imageContentType, imageMediumPathname: products.imageMediumPathname }).from(products).where(and(eq(products.studioId, ctx.studio.id), inArray(products.id, productIds))) : [],
    loadBranding(ctx.studio.id, request.url),
  ]);

  // Only stored pictures go in the PDF. Products whose picture has not been copied yet are queued for copying.
  queuePictureCopies(ctx.studio.id, productRows);
  const images: Record<string, PdfImage | null> = {};
  await mapLimit([...imageRows.map((r) => ({ id: r.id, load: () => storedPdfImage(r.pathname, r.type) })), ...productRows.map((r) => ({ id: r.id, load: () => productPdfImage(r) }))], 6, async (job) => {
    images[job.id] = await job.load();
  });

  // The materials list: the style profile's materials, then each product on the board with what it is made of.
  const boardProducts = productRows.map((r) => ({ name: sources.products.find((p) => p.id === r.id)?.name ?? r.name, detail: [r.materials, r.colour].filter(Boolean).join(", ") || null }));

  const pdf = await renderMoodboardPdf({
    doc,
    title: `${title} Moodboard`,
    projectName: found.project.name,
    roomName: room?.name ?? null,
    clientName: found.client?.name ?? null,
    studioName: ctx.studio.name,
    dateText: formatTimestamp(new Date()),
    branding,
    headingFont: headingFont(),
    images,
    palette: sources.palette,
    materials: sources.materials,
    products: boardProducts,
  });

  const filename = `${fileSlug(found.project.name, "Project")}${room ? `-${fileSlug(room.name, "Room")}` : ""}-Moodboard.pdf`;
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
}
