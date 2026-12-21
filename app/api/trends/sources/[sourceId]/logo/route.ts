import { get } from "@vercel/blob";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { sourceLogoFile } from "@/lib/trends/source-logo";

const notFound = () => new Response("Not found", { status: 404 });

// Serves a trend source's stored logo to the studio admins who can open the Trends page. The picture comes from our
// own private storage, so the browser never loads anything from the publisher's site. The address carries a version
// that changes with every new logo, so browsers may keep it for a week.
export async function GET(_request: Request, { params }: { params: Promise<{ sourceId: string }> }) {
  const ctx = await getContext();
  const { sourceId } = await params;
  if (!ctx || ctx.role === "client" || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team") || !z.uuid().safeParse(sourceId).success) return notFound();
  const pathname = await sourceLogoFile(ctx.studio.id, sourceId);
  if (!pathname) return notFound();
  const file = await get(pathname, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) return notFound();
  return new Response(file.stream, {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=604800, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
