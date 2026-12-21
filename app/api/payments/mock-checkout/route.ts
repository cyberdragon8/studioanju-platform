import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { cardPayments } from "@/lib/db/schema";
import { completeCheckout } from "@/lib/payments/complete";
import { notifyCardPayment } from "@/lib/payments/notify";
import { paymentStore, stripeMocked } from "@/lib/payments/stripe";
import { recordCardPayment } from "@/lib/xero/sync";
import { safeError } from "@/lib/log/safe-error";

// Only exists for the pretend payment provider used in local work and browser tests (STRIPE_MOCK=1). It stands
// in for Stripe's checkout page: the payment succeeds at once and goes through the same steps a real webhook
// does. With real Stripe this address does not exist.
export async function GET(request: Request) {
  if (!stripeMocked()) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session") ?? "";
  if (!/^cs_mock_[0-9a-f]{24}$/.test(sessionId)) return new Response("Not found", { status: 404 });
  const [row] = await db.select().from(cardPayments).where(and(eq(cardPayments.stripeSessionId, sessionId))).limit(1);
  if (!row) return new Response("Not found", { status: 404 });

  const result = await completeCheckout({ sessionId, paymentIntentId: `pi_mock_${sessionId.slice(8)}`, amountCents: row.amountCents, studioId: row.studioId, invoiceId: row.invoiceId }, paymentStore);
  if (result.outcome === "recorded") {
    await recordCardPayment(row.studioId, result.paymentId).catch((error) => console.error("Recording a card payment in Xero failed", safeError(error)));
    await notifyCardPayment(row.studioId, result.paymentId);
  }
  return Response.redirect(new URL(`/portal/paid?invoice=${row.invoiceId}&session=${sessionId}`, url), 303);
}
