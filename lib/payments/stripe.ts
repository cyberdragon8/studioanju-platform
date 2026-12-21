import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import Stripe from "stripe";
import { db } from "@/lib/db";
import { cardPayments, invoices } from "@/lib/db/schema";
import { checkoutLine, keyMode, providerAmount } from "./amounts";
import type { CompletedCheckout, PaymentStore } from "./complete";
import { safeError } from "@/lib/log/safe-error";

// Card payments through Stripe Checkout. Everything is off until STRIPE_SECRET_KEY is set. Card details are
// entered on Stripe's own page, so they never reach this app.

// A pretend payment provider for local work and browser tests, like XERO_MOCK. Never used in production.
export const stripeMocked = () => process.env.STRIPE_MOCK === "1" && process.env.NODE_ENV !== "production";

export const cardPaymentsEnabled = () => stripeMocked() || keyMode(process.env.STRIPE_SECRET_KEY) !== "none";

// Test mode takes no real money. The settings screen says so.
export const stripeTestMode = () => stripeMocked() || keyMode(process.env.STRIPE_SECRET_KEY) === "test";

// Without the signing secret, payments are taken but never confirmed here, so the settings screen warns.
export const webhookConfigured = () => stripeMocked() || Boolean(process.env.STRIPE_WEBHOOK_SECRET);

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Card payments are not set up");
  client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "Studio Anju" } });
  return client;
}

// Checks a webhook really came from Stripe. Throws when the signature is wrong or too old.
export function verifyStripeEvent(body: string, signature: string | null, secret: string): Stripe.Event {
  if (!signature) throw new Error("No signature");
  // Checking a signature needs no network, so a placeholder key is fine when only the mock is in use.
  const verifier = client ?? new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_signature_check_only");
  return verifier.webhooks.constructEvent(body, signature, secret);
}

// Opens a checkout for what is still owing on an invoice and returns the address to send the client to.
// Any earlier unfinished checkout for the same invoice is closed first, so it cannot be paid twice.
export async function startCheckout(input: {
  studioId: string;
  studioName: string;
  invoice: { id: string; title: string; xeroNumber: string | null };
  amountCents: number;
  customerEmail: string;
  userId: string;
  origin: string;
}): Promise<string> {
  const amount = providerAmount(input.amountCents);
  const thanks = `${input.origin}/portal/paid?invoice=${input.invoice.id}`;
  await closeOpenCheckouts(input.studioId, input.invoice.id);

  if (stripeMocked()) {
    const sessionId = `cs_mock_${randomBytes(12).toString("hex")}`;
    await db.insert(cardPayments).values({ studioId: input.studioId, invoiceId: input.invoice.id, stripeSessionId: sessionId, amountCents: amount, startedBy: input.userId });
    return `${input.origin}/api/payments/mock-checkout?session=${sessionId}`;
  }

  const line = checkoutLine({ studioName: input.studioName, invoiceTitle: input.invoice.title, invoiceNumber: input.invoice.xeroNumber });
  const metadata = { studioId: input.studioId, invoiceId: input.invoice.id };
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    currency: "aud",
    line_items: [{ quantity: 1, price_data: { currency: "aud", unit_amount: amount, product_data: { name: line.name, description: line.description } } }],
    customer_email: input.customerEmail,
    client_reference_id: input.invoice.id,
    metadata,
    payment_intent_data: { metadata, description: line.description },
    success_url: `${thanks}&session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/portal`,
  });
  if (!session.url) throw new Error("Stripe did not return a checkout page");
  await db.insert(cardPayments).values({ studioId: input.studioId, invoiceId: input.invoice.id, stripeSessionId: session.id, amountCents: amount, startedBy: input.userId });
  return session.url;
}

async function closeOpenCheckouts(studioId: string, invoiceId: string) {
  const open = await db
    .select({ id: cardPayments.id, sessionId: cardPayments.stripeSessionId })
    .from(cardPayments)
    .where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.invoiceId, invoiceId), eq(cardPayments.status, "pending")));
  for (const row of open) {
    if (!stripeMocked() && !row.sessionId.startsWith("cs_mock_")) {
      // Stripe refuses to close one that was paid a moment ago. That payment then arrives by webhook as usual.
      const closed = await stripe()
        .checkout.sessions.expire(row.sessionId)
        .then(() => true)
        .catch(() => false);
      if (!closed) continue;
    }
    await db.update(cardPayments).set({ status: "expired", updatedAt: new Date() }).where(and(eq(cardPayments.id, row.id), eq(cardPayments.status, "pending")));
  }
}

// Marks a checkout that closed without payment.
export async function markCheckoutExpired(sessionId: string) {
  await db.update(cardPayments).set({ status: "expired", updatedAt: new Date() }).where(and(eq(cardPayments.stripeSessionId, sessionId), eq(cardPayments.status, "pending")));
}

// Reads Stripe's fee for a payment once it has settled. Best effort: the fee is for the bookkeeper's reference.
export async function recordFee(paymentId: string, paymentIntentId: string | null) {
  if (!paymentIntentId || stripeMocked()) return;
  try {
    const intent = await stripe().paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge.balance_transaction"] });
    const charge = intent.latest_charge;
    const balance = charge && typeof charge === "object" ? charge.balance_transaction : null;
    const fee = balance && typeof balance === "object" ? balance.fee : null;
    if (typeof fee === "number") await db.update(cardPayments).set({ feeCents: fee, updatedAt: new Date() }).where(eq(cardPayments.id, paymentId));
  } catch (error) {
    console.error("Reading the card fee failed", safeError(error));
  }
}

// The database side of completing a checkout. The claim is one statement, so a repeated notice is ignored.
export const paymentStore: PaymentStore = {
  async findInvoice(studioId, invoiceId) {
    const [row] = await db.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId))).limit(1);
    return row ?? null;
  },
  async claim(checkout: CompletedCheckout, paidAt: Date) {
    const rows = await db
      .insert(cardPayments)
      .values({ studioId: checkout.studioId, invoiceId: checkout.invoiceId, stripeSessionId: checkout.sessionId, paymentIntentId: checkout.paymentIntentId, amountCents: checkout.amountCents, status: "paid", paidAt })
      .onConflictDoUpdate({
        target: cardPayments.stripeSessionId,
        set: { status: "paid", paidAt, paymentIntentId: checkout.paymentIntentId, amountCents: checkout.amountCents, updatedAt: paidAt },
        setWhere: sql`${cardPayments.status} <> 'paid' and ${cardPayments.invoiceId} = ${checkout.invoiceId}`,
      })
      .returning({ id: cardPayments.id });
    return rows[0]?.id ?? null;
  },
  async applyToInvoice(studioId, invoiceId, amountCents) {
    // Worked out in the database, so a Xero update landing at the same moment cannot be overwritten.
    await db
      .update(invoices)
      .set({
        amountPaidCents: sql`least(${invoices.totalCents}, ${invoices.amountPaidCents} + ${amountCents})`,
        status: sql`case when ${invoices.amountPaidCents} + ${amountCents} >= ${invoices.totalCents} then 'paid' else 'part_paid' end`,
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.studioId, studioId), eq(invoices.id, invoiceId)));
  },
};
