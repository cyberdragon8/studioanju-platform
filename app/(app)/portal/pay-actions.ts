"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { invoices, projectMembers } from "@/lib/db/schema";
import { amountDueCents, canPayByCard } from "@/lib/payments/amounts";
import { cardPaymentsEnabled, startCheckout } from "@/lib/payments/stripe";
import { appOrigin } from "@/lib/presentations/notify";
import { allowRequest } from "@/lib/security/rate-limit";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });

// A client starts paying one of their invoices by card. The amount is always what is still owing, worked out
// here, never taken from the browser. Returns the checkout page to go to.
export async function startCardPayment(invoiceId: unknown) {
  const ctx = await requireContext();
  if (!cardPaymentsEnabled()) return fail("Card payments are not available.");
  const id = z.uuid().safeParse(invoiceId);
  if (!id.success) return fail("That invoice could not be found.");
  if (!(await allowRequest(`pay:${ctx.user.id}`, 10, 10 * 60))) return fail("Too many tries. Wait a few minutes and try again.");

  // Only a client on the invoice's project can pay it here.
  const [row] = await db
    .select({ invoice: invoices })
    .from(invoices)
    .innerJoin(projectMembers, and(eq(projectMembers.projectId, invoices.projectId), eq(projectMembers.userId, ctx.user.id), eq(projectMembers.studioId, ctx.studio.id)))
    .where(and(eq(invoices.studioId, ctx.studio.id), eq(invoices.id, id.data)))
    .limit(1);
  if (!row) return fail("That invoice could not be found.");
  const { invoice } = row;
  if (!canPayByCard(invoice)) return fail(invoice.status === "paid" ? "This invoice is already paid. Thank you." : "This invoice cannot be paid by card at the moment.");

  try {
    const url = await startCheckout({
      studioId: ctx.studio.id,
      studioName: ctx.studio.name,
      invoice: { id: invoice.id, title: invoice.title, xeroNumber: invoice.xeroNumber },
      amountCents: amountDueCents(invoice),
      customerEmail: ctx.user.email,
      userId: ctx.user.id,
      origin: await appOrigin(),
    });
    return { ok: true as const, url };
  } catch (error) {
    console.error("Starting a card payment failed", safeError(error));
    return fail("The payment page could not be opened. Try again shortly.");
  }
}
