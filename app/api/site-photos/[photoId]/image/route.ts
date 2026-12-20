import { get } from "@vercel/blob";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { listingsReady } from "@/lib/listings/ready";
import { getSitePhoto } from "@/lib/listings/store";

// Serves a site photo to signed-in members of the studio that owns it. Site photos are for the studio's design work
// and are never public, so clients have no way to reach this.
export async function GET(_request: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const ctx = await getContext();
  const { photoId } = await params;
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage") || !z.uuid().safeParse(photoId).success || !(await listingsReady())) return new Response("Not found", { status: 404 });
  const photo = await getSitePhoto(ctx.studio.id, photoId);
  if (!photo) return new Response("Not found", { status: 404 });
  const file = await get(photo.blobPathname, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(file.stream, { headers: { "Content-Type": photo.contentType, "Cache-Control": "private, max-age=86400, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" } });
}
