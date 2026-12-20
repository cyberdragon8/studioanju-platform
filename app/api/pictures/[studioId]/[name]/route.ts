import { get } from "@vercel/blob";
import { cacheSeconds, linkPathname, pictureLinkKey, verifyPicture } from "@/lib/catalogue/picture-links";
import { isVariantName } from "@/lib/catalogue/picture-variants";

// Serves a small copy of a catalogue picture for a signed link (lib/catalogue/picture-links.ts). No session or
// database: the signature, made only by pages the studio's own team opens, is the permission, and it expires within
// two weeks. Each copy is named after its content and never changes, so a valid answer may be kept by the browser
// and Vercel's CDN until the link expires. Anything else gets a plain 404 that is never cached.

const STUDIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ studioId: string; name: string }> }) {
  const { studioId, name } = await params;
  const query = new URL(request.url).searchParams;
  const expires = Number(query.get("e"));
  const signature = query.get("s") ?? "";
  const key = pictureLinkKey();
  if (!key || !STUDIO.test(studioId) || !isVariantName(name)) return notFound();
  const pathname = linkPathname(studioId, name);
  if (!verifyPicture(pathname, expires, signature, key)) return notFound();

  const etag = `"${name}"`;
  const ttl = cacheSeconds(expires);
  const cache = { "Cache-Control": `public, max-age=${ttl}, immutable`, "CDN-Cache-Control": `public, max-age=${ttl}` };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ETag: etag, ...cache } });

  const file = await get(pathname, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200 || !file.stream) return notFound();
  return new Response(file.stream, {
    headers: {
      "Content-Type": "image/webp",
      ETag: etag,
      ...cache,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
