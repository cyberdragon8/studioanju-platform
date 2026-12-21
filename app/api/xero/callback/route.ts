import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { xeroConnections } from "@/lib/db/schema";
import { appOrigin } from "@/lib/presentations/notify";
import { exchangeCode, listConnections, tokenFields } from "@/lib/xero/client";
import { authEventOf, readState, STATE_COOKIE } from "@/lib/xero/oauth";
import { logSync } from "@/lib/xero/sync";
import { safeError } from "@/lib/log/safe-error";

// Xero sends the studio admin back here after they approve (or refuse) the connection.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = await appOrigin();
  const back = (result: string) => NextResponse.redirect(`${origin}/settings/accounting?xero=${result}`);
  const jar = await cookies();
  const started = readState(jar.get(STATE_COOKIE)?.value, url.searchParams.get("state"));
  jar.delete({ name: STATE_COOKIE, path: "/api/xero" });

  const ctx = await getContext();
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_accounting")) return NextResponse.redirect(`${origin}/sign-in`);
  // The person finishing must be the one who started, in the same studio.
  if (!started || started.studioId !== ctx.studio.id || started.userId !== ctx.user.id) return back("expired");
  if (url.searchParams.get("error")) return back("declined");
  const code = url.searchParams.get("code");
  if (!code) return back("failed");

  try {
    const tokens = await exchangeCode(code, `${origin}/api/xero/callback`);
    const organisations = (await listConnections(tokens.access_token)).filter((c) => c.tenantType === "ORGANISATION");
    const event = authEventOf(tokens.access_token);
    const chosen = organisations.find((c) => event && c.authEventId === event) ?? organisations[0];
    if (!chosen) return back("no-organisation");

    const fields = { ...tokenFields(tokens), connectionId: chosen.id, tenantId: chosen.tenantId, tenantName: chosen.tenantName, connectedBy: ctx.user.id, connectedAt: new Date() };
    const [existing] = await db.select({ tenantId: xeroConnections.tenantId }).from(xeroConnections).where(eq(xeroConnections.studioId, ctx.studio.id)).limit(1);
    // Account choices belong to one organisation. Connecting a different one clears them.
    const cleared = existing && existing.tenantId !== chosen.tenantId ? { salesAccountCode: null, purchasesAccountCode: null, salesTaxType: null, purchasesTaxType: null, bankAccountId: null, trackingCategoryName: null, brandingThemeId: null } : {};
    await db
      .insert(xeroConnections)
      .values({ studioId: ctx.studio.id, ...fields })
      .onConflictDoUpdate({ target: xeroConnections.studioId, set: { ...fields, ...cleared } });
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "xero.connected", targetType: "xero_connection", targetId: chosen.tenantId });
    await logSync(ctx.studio.id, { action: "connection", ok: true, message: `Connected to ${chosen.tenantName}.` });
    return back("connected");
  } catch (error) {
    console.error("Xero connection failed", safeError(error));
    return back("failed");
  }
}
