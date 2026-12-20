import { get } from "@vercel/blob";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { listingsReady } from "@/lib/listings/ready";
import { getListing } from "@/lib/listings/store";

// Serves a file waiting in the listing picker to signed-in members of the studio that owns it. Never public.
export async function GET(request: Request, { params }: { params: Promise<{ listingId: string }> }) {
  const ctx = await getContext();
  const { listingId } = await params;
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage") || !z.uuid().safeParse(listingId).success || !key || !(await listingsReady())) return new Response("Not found", { status: 404 });
  const listing = await getListing(ctx.studio.id, listingId);
  const item = listing?.items.find((i) => i.key === key);
  if (!item) return new Response("Not found", { status: 404 });
  const file = await get(item.pathname, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(file.stream, { headers: { "Content-Type": item.contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" } });
}
