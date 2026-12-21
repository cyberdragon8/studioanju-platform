import { after } from "next/server";
import { checkoutFromEvent, completeCheckout } from "@/lib/payments/complete";
import { notifyCardPayment } from "@/lib/payments/notify";
import { cardPaymentsEnabled, markCheckoutExpired, paymentStore, recordFee, verifyStripeEvent } from "@/lib/payments/stripe";
import { recordCardPayment } from "@/lib/xero/sync";
import { safeError } from "@/lib/log/safe-error";

// Stripe calls this when a checkout is paid or closes. The signature is checked against STRIPE_WEBHOOK_SECRET,
// so nobody else can mark an invoice paid. A repeated notice is recognised and changes nothing. The answer is
// quick, and recording the payment in Xero happens afterwards.
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !cardPaymentsEnabled()) return new Response("Not found", { status: 404 });
  const body = await request.text();
  let event;
  try {
    event = verifyStripeEvent(body, request.headers.get("stripe-signature"), secret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  if (event.type === "checkout.session.expired") {
    await markCheckoutExpired(event.data.object.id);
    return Response.json({ received: true });
  }

  const checkout = checkoutFromEvent(event);
  if (!checkout) return Response.json({ received: true });
  const result = await completeCheckout(checkout, paymentStore);
  if (result.outcome === "recorded") {
    after(async () => {
      await recordFee(result.paymentId, checkout.paymentIntentId);
      await recordCardPayment(checkout.studioId, result.paymentId).catch((error) => console.error("Recording a card payment in Xero failed", safeError(error)));
      await notifyCardPayment(checkout.studioId, result.paymentId);
    });
  }
  return Response.json({ received: true, outcome: result.outcome });
}
