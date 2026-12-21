import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { sniffImage } from "@/lib/inspiration/image-type";
import { safeFetch } from "@/lib/net/safe-fetch";
import { allowRequest } from "@/lib/security/rate-limit";

// Shows the studio team a picture from another site (a product page being added, an inspiration page, a picture
// link on a finish) before anything is saved. The platform fetches it, as its plainly named reader with the usual
// address checks, so the designer's browser never loads it from that site and the site never sees our address.
// Only pictures are passed on, and only to signed in team members.
export async function GET(request: Request) {
  const missing = new Response("Not found", { status: 404 });
  const ctx = await getContext();
  if (!ctx || ctx.role === "client" || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return missing;
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (!/^https?:\/\//i.test(url) || url.length > 2000) return missing;
  // Each preview makes the platform fetch from another site, so one person can ask for only so many.
  if (!(await allowRequest(`image-preview:${ctx.user.id}`, 300, 600))) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "600" } });
  try {
    const response = await safeFetch(url, { maxBytes: 8 * 1024 * 1024, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", timeoutMs: 12000 });
    const type = sniffImage(response.body);
    if (!type) return missing;
    return new Response(new Uint8Array(response.body), {
      headers: { "Content-Type": type.contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
    });
  } catch {
    return missing;
  }
}
