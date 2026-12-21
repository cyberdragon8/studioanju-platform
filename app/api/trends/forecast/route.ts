import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { readForecast } from "@/lib/ai/trends";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { trendItems, trendSources } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { allowRequest } from "@/lib/security/rate-limit";
import { cleanHex } from "@/lib/trends/colour";
import { clip } from "@/lib/trends/feed";
import { trendsReady } from "@/lib/trends/ready";

export const maxDuration = 120;

// Upload a colour or design forecast the studio owns a copy of (a PDF of a few pages, or a picture of one), for a
// reference source such as the Dulux Colour Forecast. It is read once into a short note of its palettes and colours,
// which the next Trend Brief reads. The file itself is never kept. Studio admins only.

const MAX_BYTES = 4 * 1024 * 1024;
const error = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const isPdf = (b: Buffer) => b.length > 4 && b.subarray(0, 5).toString("latin1") === "%PDF-";

export async function POST(request: Request) {
  const ctx = await getContext();
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team")) return error("Not allowed", 403);
  if (!(await trendsReady())) return error("Trends is not ready yet.");
  if (!(await allowRequest(`trend-forecast:${ctx.studio.id}`, 10, 60 * 60 * 24))) return error("A few forecasts have been read today. Try again tomorrow.", 429);
  const data = await request.formData().catch(() => null);
  const file = data?.get("file");
  const sourceId = String(data?.get("sourceId") ?? "");
  if (!(file instanceof File)) return error("Choose a file to upload");
  if (file.size === 0 || file.size > MAX_BYTES) return error("The file must be under 4 MB. Upload just the forecast's palette pages.");
  const [source] = /^[0-9a-f-]{36}$/i.test(sourceId) ? await db.select({ id: trendSources.id, name: trendSources.name }).from(trendSources).where(and(eq(trendSources.studioId, ctx.studio.id), eq(trendSources.id, sourceId))).limit(1) : [];
  if (!source) return error("That source no longer exists.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const image = sniffImage(bytes);
  const contentType = isPdf(bytes) ? "application/pdf" : image && image.contentType !== "image/gif" ? image.contentType : null;
  if (!contentType) return error("Upload a PDF, PNG, JPG or WebP");
  try {
    const read = await readForecast(bytes, contentType, source.name);
    const colours = read.colours
      .slice(0, 16)
      .flatMap((c) => {
        const hex = cleanHex(c.hex);
        return hex && c.name.trim() ? [`${c.name.trim().slice(0, 40)} ${hex}`] : [];
      });
    const summary = clip([read.summary.trim(), colours.length ? `Colours: ${colours.join(", ")}.` : ""].filter(Boolean).join(" "), 1200);
    const [row] = await db
      .insert(trendItems)
      .values({ studioId: ctx.studio.id, sourceId: source.id, kind: "forecast", title: clip(read.title.trim() || `${source.name} forecast`, 160), summary, key: `forecast:${randomUUID()}`, createdBy: ctx.user.id })
      .returning({ id: trendItems.id });
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "trends.forecast_read", targetType: "trend_source", targetId: source.id, meta: { itemId: row.id, contentType, bytes: bytes.length } });
    return NextResponse.json({ ok: true, title: read.title, colours: colours.length });
  } catch (e) {
    console.error("Reading a forecast failed", e instanceof Error ? e.message : e);
    return error("That forecast could not be read just now. Try again in a moment.", 502);
  }
}
