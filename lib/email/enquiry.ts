import "server-only";
import type { Enquiry } from "@/lib/validation/enquiry";
import { sendEmail } from "./index";
import { enquiryAcknowledgementEmail, enquiryNoticeEmail } from "./templates";
import { safeError } from "@/lib/log/safe-error";

// Emails for an enquiry from the studio's website. A failed email never undoes the lead that was saved.
// sendEmail adds the footer that names the sender and says why the person is receiving it, from the kind.
// The wording and layout are in templates.ts.

/** Tells a studio admin about a new enquiry, with every answer they gave. Replying goes straight to the person who enquired. */
export async function sendEnquiryNotice(input: { studioId: string; leadId: string; to: string; adminName: string; studioName: string; enquiry: Enquiry; link: string }): Promise<boolean> {
  try {
    await sendEmail({
      kind: "enquiry_notice",
      studioId: input.studioId,
      related: { type: "lead", id: input.leadId },
      to: input.to,
      replyTo: input.enquiry.email,
      ...enquiryNoticeEmail({ adminName: input.adminName, studioName: input.studioName, enquiry: input.enquiry, link: input.link }),
    });
    return true;
  } catch (error) {
    console.error("Enquiry notice failed", safeError(error));
    return false;
  }
}

/**
 * Thanks the person who enquired, in the studio's name, from the platform's sending address. replyTo is where their
 * reply should go; with none, the email still goes and a reply goes to the from address.
 */
export async function sendEnquiryAcknowledgement(input: {
  studioId: string;
  leadId: string;
  to: string;
  studioName: string;
  enquiry: Pick<Enquiry, "fullName" | "projectType" | "suburb" | "rooms" | "timing" | "message">;
  replyTo?: string | null;
  contact?: { phone?: string | null; email?: string | null };
  projectsUrl: string;
  replyWithin?: string | null;
}): Promise<boolean> {
  try {
    await sendEmail({
      kind: "enquiry_acknowledgement",
      studioId: input.studioId,
      related: { type: "lead", id: input.leadId },
      to: input.to,
      fromName: input.studioName,
      replyTo: input.replyTo ?? undefined,
      ...enquiryAcknowledgementEmail({ enquiry: input.enquiry, studioName: input.studioName, contact: input.contact ?? {}, projectsUrl: input.projectsUrl, canReply: Boolean(input.replyTo), replyWithin: input.replyWithin }),
    });
    return true;
  } catch (error) {
    console.error("Enquiry acknowledgement failed", safeError(error));
    return false;
  }
}
