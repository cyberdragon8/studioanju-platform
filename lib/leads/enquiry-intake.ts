import "server-only";
import { reindexLater } from "@/lib/knowledge/sync";
import { enquiryNoticeRecipients } from "./enquiry-recipients";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { auditLog, leads, memberships, studioMailSettings, studioProposalSettings, studios, users } from "@/lib/db/schema";
import { sendEnquiryAcknowledgement, sendEnquiryNotice } from "@/lib/email/enquiry";
import { recordConsent } from "@/lib/email/preferences";
import { contactConsentLabel, marketingConsentLabel, type Enquiry } from "@/lib/validation/enquiry";
import { ENQUIRY_ACTION, enquiryLeadValues, enquiryMeta, enquiryOriginFrom, enquiryReplyTo, pickEnquiryStudio, studioSiteUrl, type EnquiryOrigin } from "./enquiry";
import { safeError } from "@/lib/log/safe-error";

// The database side of the website enquiry intake. Every statement names the studio.

export type EnquiryStudio = { id: string; name: string; slug: string };

/** The studio that receives website enquiries, or null when it is not clear which one should. */
export async function enquiryStudio(slug = process.env.ENQUIRY_STUDIO_SLUG): Promise<EnquiryStudio | null> {
  const wanted = (slug ?? "").trim().toLowerCase();
  if (wanted) {
    const [row] = await db.select({ id: studios.id, name: studios.name, slug: studios.slug }).from(studios).where(eq(studios.slug, wanted)).limit(1);
    return row ?? null;
  }
  const rows = await db.select({ id: studios.id, name: studios.name, slug: studios.slug }).from(studios).limit(50);
  return pickEnquiryStudio(rows, null);
}

async function markerExists(studioId: string, leadId: string) {
  const [row] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, ENQUIRY_ACTION), eq(auditLog.targetType, "lead"), eq(auditLog.targetId, leadId)))
    .limit(1);
  return Boolean(row);
}

/**
 * Saves an enquiry as a new lead. The lead's id comes from the enquiry's own id, so a second post of the same
 * enquiry finds the row already there and changes nothing. created says whether this call made the lead.
 */
export async function saveEnquiry(studio: EnquiryStudio, enquiry: Enquiry, receivedAt = new Date()): Promise<{ created: boolean; leadId: string }> {
  const values = enquiryLeadValues(studio.id, enquiry, receivedAt);
  const made = await db.insert(leads).values(values).onConflictDoNothing({ target: leads.id }).returning({ id: leads.id });
  const created = made.length > 0;
  // Where it came from is kept with the lead's activity. A repeat post fills it in if the first one was cut short.
  if (created || !(await markerExists(studio.id, values.id))) {
    const [mine] = created ? made : await db.select({ id: leads.id }).from(leads).where(and(eq(leads.studioId, studio.id), eq(leads.id, values.id))).limit(1);
    if (mine) await audit({ studioId: studio.id, userId: null, action: ENQUIRY_ACTION, targetType: "lead", targetId: values.id, meta: enquiryMeta(enquiry) });
  }
  if (created) reindexLater(studio.id, { type: "lead", id: values.id });
  return { created, leadId: values.id };
}

/** What is kept with the consent: the exact words beside the box or boxes the person ticked. */
export function enquiryConsent(enquiry: Pick<Enquiry, "marketingConsent">): { source: "enquiry_contact" | "enquiry_form"; detail: string } {
  const contact = `Ticked on the website enquiry form: "${contactConsentLabel}"`;
  if (!enquiry.marketingConsent) return { source: "enquiry_contact", detail: `${contact} The box for news and offers was not ticked.` };
  return { source: "enquiry_form", detail: `${contact} Also ticked: "${marketingConsentLabel}"` };
}

/**
 * Notes what the person agreed to on the enquiry form, against their email address. Every enquiry agrees to be
 * contacted about it, which is not consent to marketing. Only the separate tick for news and offers records the
 * source that lets News and Offers be sent. Never throws: a missed note must not stop the lead or its emails.
 */
export async function recordEnquiryConsent(studioId: string, enquiry: Pick<Enquiry, "email" | "consent" | "marketingConsent">): Promise<void> {
  if (enquiry.consent !== true) return;
  await recordConsent({ studioId, address: enquiry.email, ...enquiryConsent(enquiry) }).catch((error: Error) => console.error("Recording where consent came from failed", safeError(error)));
}

/**
 * Notes the enquirer's consent, emails every studio admin (and any address in ENQUIRY_NOTIFY_EMAILS) about the new
 * lead with a link to it, and thanks the
 * person who enquired in the studio's name. The lead itself, and the item in the studio's inbox (which is read
 * from the lead), are already saved by then. Never throws.
 */
export async function notifyEnquiry(input: { studio: EnquiryStudio; enquiry: Enquiry; leadId: string; origin: string }): Promise<void> {
  const { studio, enquiry } = input;
  await recordEnquiryConsent(studio.id, enquiry);
  try {
    const [admins, [settings]] = await Promise.all([
      db
        .select({ name: users.name, email: users.email })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(and(eq(memberships.studioId, studio.id), eq(memberships.role, "studio_admin"))),
      db
        .select({ party: studioProposalSettings.studio, sendingAddress: studioMailSettings.fromAddress })
        .from(studios)
        .leftJoin(studioProposalSettings, eq(studioProposalSettings.studioId, studios.id))
        .leftJoin(studioMailSettings, eq(studioMailSettings.studioId, studios.id))
        .where(eq(studios.id, studio.id))
        .limit(1),
    ]);
    const link = `${input.origin}/leads/${input.leadId}`;
    // Replies to the thank you go to the studio: its own email when saved, else its sending address, else the
    // platform's contact address. With none of them, the thank you still goes.
    const party = settings?.party ?? null;
    const replyTo = enquiryReplyTo({ studioEmail: party?.email, sendingAddress: settings?.sendingAddress, platformEmail: process.env.PLATFORM_OPERATOR_EMAIL || process.env.SUPPORT_EMAIL });
    await Promise.all([
      ...enquiryNoticeRecipients(admins, process.env.ENQUIRY_NOTIFY_EMAILS).map((r) => sendEnquiryNotice({ studioId: studio.id, leadId: input.leadId, to: r.email, adminName: r.name, studioName: studio.name, enquiry, link })),
      sendEnquiryAcknowledgement({
        studioId: studio.id,
        leadId: input.leadId,
        to: enquiry.email,
        studioName: studio.name,
        enquiry,
        replyTo: replyTo?.address ?? null,
        contact: { phone: party?.phone?.trim() || null, email: replyTo?.address ?? null },
        projectsUrl: `${studioSiteUrl()}/projects`,
      }),
    ]);
  } catch (error) {
    console.error("Enquiry emails failed", safeError(error));
  }
}

/** Where a lead's enquiry came from, when it arrived through the website form. Null for every other lead. */
export async function enquiryOriginFor(studioId: string, leadId: string): Promise<EnquiryOrigin | null> {
  const [row] = await db
    .select({ meta: auditLog.meta, at: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, ENQUIRY_ACTION), eq(auditLog.targetType, "lead"), eq(auditLog.targetId, leadId)))
    .limit(1);
  return row ? enquiryOriginFrom(row.meta, row.at) : null;
}
