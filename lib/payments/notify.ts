import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { cardPayments, invoices, projects, users } from "@/lib/db/schema";
import { appBaseUrl, sendEmail } from "@/lib/email";
import { cardPaymentNoticeEmail } from "@/lib/email/templates";
import { safeError } from "@/lib/log/safe-error";

// Tells whoever raised the invoice that the client has paid by card. Never throws.
export async function notifyCardPayment(studioId: string, cardPaymentId: string) {
  try {
    const [row] = await db
      .select({ amountCents: cardPayments.amountCents, title: invoices.title, number: invoices.xeroNumber, projectId: projects.id, projectName: projects.name, email: users.email, xeroStatus: cardPayments.xeroStatus })
      .from(cardPayments)
      .innerJoin(invoices, eq(cardPayments.invoiceId, invoices.id))
      .innerJoin(projects, eq(invoices.projectId, projects.id))
      .innerJoin(users, eq(invoices.createdBy, users.id))
      .where(and(eq(cardPayments.studioId, studioId), eq(cardPayments.id, cardPaymentId)))
      .limit(1);
    if (!row) return;
    await sendEmail({
      kind: "card_payment_notice",
      studioId,
      related: { type: "card_payment", id: cardPaymentId },
      to: row.email,
      ...cardPaymentNoticeEmail({ amountCents: row.amountCents, title: row.title, number: row.number, projectName: row.projectName, recorded: row.xeroStatus === "recorded", link: `${appBaseUrl()}/projects/${row.projectId}/money` }),
    });
  } catch (error) {
    console.error("Card payment notice failed", safeError(error));
  }
}
