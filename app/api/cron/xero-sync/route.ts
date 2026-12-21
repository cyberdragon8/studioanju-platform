import { cronAuthorised } from "@/lib/security/cron-auth";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { xeroConnections } from "@/lib/db/schema";
import { logSync, refreshOpen, xeroProblem } from "@/lib/xero/sync";

// Runs daily. Checks every invoice and bill still waiting on something in Xero, in case a webhook was missed.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  const studios = await db.select({ studioId: xeroConnections.studioId }).from(xeroConnections).where(eq(xeroConnections.status, "connected"));
  let checked = 0;
  for (const { studioId } of studios) {
    try {
      const result = await refreshOpen(studioId);
      checked += result.checked;
      if (result.failed) await logSync(studioId, { action: "daily.check", ok: false, message: `${result.failed} could not be checked against Xero today.` });
    } catch (error) {
      await logSync(studioId, { action: "daily.check", ok: false, message: xeroProblem(error) });
    }
  }
  return Response.json({ studios: studios.length, checked });
}
