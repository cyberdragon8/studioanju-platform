import { get } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { suppliers } from "@/lib/db/schema";
import { logoFile, saveUploadedLogo } from "@/lib/suppliers/logo";

const MAX_BYTES = 2 * 1024 * 1024;
const notFound = () => new Response("Not found", { status: 404 });

// Serves a supplier's logo to the studio's own team. Suppliers and the catalogue are studio only, so clients never
// see one. The address carries a version that changes with every new logo, so browsers may keep it for a week.
export async function GET(_request: Request, { params }: { params: Promise<{ supplierId: string }> }) {
  const ctx = await getContext();
  const { supplierId } = await params;
  if (!ctx || ctx.role === "client" || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "suppliers.manage") || !z.uuid().safeParse(supplierId).success) return notFound();
  const logo = await logoFile(ctx.studio.id, supplierId);
  if (!logo) return notFound();
  const file = await get(logo.pathname, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) return notFound();
  return new Response(file.stream, {
    headers: { "Content-Type": logo.contentType, "Cache-Control": "private, max-age=604800, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}

// Uploads a logo for a supplier. Studio admins only. It replaces any logo found on the website and is never
// replaced by a nightly fetch. SVG files are cleaned and drawn as a PNG, like every other logo.
export async function POST(request: Request, { params }: { params: Promise<{ supplierId: string }> }) {
  const ctx = await getContext();
  const { supplierId } = await params;
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team")) return NextResponse.json({ error: "Only studio admins can change a supplier's logo." }, { status: 403 });
  if (!z.uuid().safeParse(supplierId).success) return NextResponse.json({ error: "That supplier no longer exists." }, { status: 404 });
  const [supplier] = await db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.studioId, ctx.studio.id), eq(suppliers.id, supplierId))).limit(1);
  if (!supplier) return NextResponse.json({ error: "That supplier no longer exists." }, { status: 404 });
  const data = await request.formData().catch(() => null);
  const file = data?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload" }, { status: 400 });
  if (file.size === 0 || file.size > MAX_BYTES) return NextResponse.json({ error: "The logo must be under 2 MB" }, { status: 400 });
  const result = await saveUploadedLogo(ctx.studio.id, supplierId, Buffer.from(await file.arrayBuffer()));
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 400 });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "supplier.logo_uploaded", targetType: "supplier", targetId: supplierId });
  return NextResponse.json({ ok: true });
}
