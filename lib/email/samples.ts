// Every email the platform sends, built with made up sample data: for the studio's preview page and for the tests
// that check each one renders, has a preheader and keeps to the house style. Pure. Everyone here is made up.

import { composeReminder, defaultReminderSteps, mergeValues } from "@/lib/finance/reminders";
import { textToHtml } from "@/lib/mail/sanitize";
import { renderSignature } from "@/lib/mail/signature";
import type { Enquiry } from "@/lib/validation/enquiry";
import { allKinds, type MessageKindId } from "./kinds";
import {
  agreementOutcomeEmail,
  agreementRequestEmail,
  cardPaymentNoticeEmail,
  clientActivityNoticeEmail,
  clientDeliveryEmail,
  clientMessageNoticeEmail,
  enquiryAcknowledgementEmail,
  enquiryNoticeEmail,
  mailDigestEmail,
  monthlySummaryEmail,
  passkeyAddedEmail,
  paymentReminderHtml,
  personalEmail,
  portalInviteEmail,
  portalMessageEmail,
  presentationEmail,
  signInCodeEmail,
  signingOutcomeEmail,
  signingRequestEmail,
  supplierOrderEmail,
  supplierUpdateFinishedEmail,
  supportRequestEmail,
  teamInviteEmail,
  testEmail,
  tradeBookingEmail,
  weeklyEmail,
  type BuiltEmail,
} from "./templates";

/**
 * Kinds in the registry that nothing sends yet: invoices and receipts go out from Xero, and follow up nudges and
 * news and offers have no sender. The tests check that no sender uses them, so this list stays true.
 */
export const UNSENT_KINDS = ["invoice", "payment_receipt", "follow_up_nudge", "marketing"] as const satisfies readonly MessageKindId[];

export type SampleKind = Exclude<MessageKindId, (typeof UNSENT_KINDS)[number]>;
/** id is unique: a kind sent in two ways, such as a signed document and a signed agreement, has two samples. */
export type Sample = BuiltEmail & { id: string; kind: SampleKind; label: string };

const app = "https://app.studioanju.com.au";
const studio = "Studio Anju";
const expires = new Date("2027-01-08T07:00:00Z");

export const sampleEnquiry: Enquiry = {
  enquiryId: "3f1c2a9e-5b7d-4c1a-9e2f-0a1b2c3d4e5f",
  fullName: "Rowan Hartley",
  email: "rowan@example.com",
  mobile: "+61412345678",
  suburb: "Paddington",
  projectType: "full_interior_design",
  rooms: ["Living", "Kitchen", "Main Bedroom"],
  budgetRange: "50k_to_100k",
  timing: "3_to_6_months",
  heardFrom: "instagram",
  message:
    "We have just bought a 1920s Queenslander in Paddington and would love help bringing the living areas and kitchen together. We like warm timber, soft whites and a few bold pieces, and we have two young children, so everything needs to be durable. We are hoping to have the main spaces finished before winter.",
  consent: true,
  marketingConsent: false,
  context: { pageUrl: "https://studioanju.com.au/contact", referrer: undefined, utmSource: undefined, utmMedium: undefined, utmCampaign: undefined, utmTerm: undefined, utmContent: undefined },
};

const signature = renderSignature({ name: "Anju Patel", title: "Principal Designer", phone: "0412 345 678" }, { name: studio });

function reminder(final: boolean): BuiltEmail {
  const step = defaultReminderSteps.find((s) => s.key === (final ? "final" : "overdue_7"))!;
  const invoice = { title: "Design Fee Deposit", number: "INV-0142", totalCents: 4_400_00, amountPaidCents: 0, dueDate: "2026-12-10" };
  const values = mergeValues({ clientName: "Rowan Hartley", invoiceNumber: invoice.number, invoiceTitle: invoice.title, owingCents: invoice.totalCents, dueDate: invoice.dueDate, today: "2026-12-17", payLink: `${app}/portal`, studioName: studio });
  const email = composeReminder({ step, values, invoice, projectName: "Hartley Residence", payLink: `${app}/portal`, onlineUrl: null, bankDetails: "Studio Anju Pty Ltd\nBSB 064 000\nAccount 1234 5678\nReference INV-0142" });
  return { subject: email.subject, text: email.text, html: paymentReminderHtml(email) };
}

const projectMailBody = "Hi Rowan,\n\nThank you for sending the photos of the hallway. The runner we talked about is back in stock, so I have placed the order and it should arrive in the second week of January.\n\nI will send through the updated schedule once the supplier confirms the date.";
const supplierBody =
  "Hi Sam,\n\nPlease find attached purchase order PO-0087 for the Hartley Residence.\n\n2 x Linen Sofa, 3 seater, Natural\n1 x Travertine Coffee Table, Round 90\n\nDelivery to 14 Example Street, Paddington QLD 4064. Please confirm stock and a delivery date.\n\nThank you,\nAnju Patel\nStudio Anju";
const testBody = testEmail({ name: "Anju Patel", fromAddress: "Anju Patel at Studio Anju <projects@studioanju.com.au>", replyNote: "Replying to it goes to studioanju.com.au, which tests replies too. Your reply will show in Mail under Needs Sorting." });

const event = { id: "e1", title: "Living room furniture", eventDate: "2027-01-12", startTime: "09:00", endTime: "12:00", location: "14 Example Street, Paddington QLD 4064", status: "confirmed", updatedAt: new Date("2026-12-18T00:00:00Z") };

const builders: Record<SampleKind, { label: string; build: () => BuiltEmail }> = {
  sign_in_code: { label: "Sign In Code", build: () => signInCodeEmail({ code: "482913" }) },
  passkey_added: { label: "Passkey Added", build: () => passkeyAddedEmail({ name: "Anju Patel" }) },
  team_invite: { label: "Team Invitation", build: () => teamInviteEmail({ name: "Mia Chen", inviterName: "Anju Patel", studioName: studio, link: `${app}/sign-in` }) },
  portal_invite: { label: "Client Portal Invitation", build: () => portalInviteEmail({ name: "Rowan Hartley", studioName: studio, projectNames: ["Hartley Residence"], link: `${app}/sign-in` }) },
  presentation_ready: { label: "Presentation Ready", build: () => presentationEmail({ name: "Rowan Hartley", studioName: studio, title: "Living and Dining Concept", projectName: "Hartley Residence", link: `${app}/sign-in` }) },
  presentation_reminder: { label: "Presentation Reminder", build: () => presentationEmail({ name: "Rowan Hartley", studioName: studio, title: "Living and Dining Concept", projectName: "Hartley Residence", link: `${app}/sign-in`, reminder: true }) },
  portal_message: { label: "Message From Your Designer", build: () => portalMessageEmail({ name: "Rowan Hartley", studioName: studio, authorName: "Anju Patel", projectName: "Hartley Residence", body: "The fabric samples arrived today and they look beautiful. I have left the two favourites on your portal so you can compare them side by side.", link: `${app}/messages` }) },
  signing_request: { label: "Document to Sign", build: () => signingRequestEmail({ name: "Rowan Hartley", studioName: studio, title: "Furniture Schedule Approval", link: `${app}/sign/abc123`, expiresAt: expires }) },
  agreement_request: { label: "Agreement to Sign", build: () => agreementRequestEmail({ name: "Rowan Hartley", studioName: studio, title: "Interior Design Agreement", siteAddress: "14 Example Street, Paddington", link: `${app}/sign/agreement/abc123`, expiresAt: expires, message: "Thank you for a lovely first meeting. Here is the agreement we talked about." }) },
  signing_reminder: { label: "Signing Reminder", build: () => agreementRequestEmail({ name: "Rowan Hartley", studioName: studio, title: "Interior Design Agreement", siteAddress: "14 Example Street, Paddington", link: `${app}/sign/agreement/abc123`, expiresAt: expires, reminder: true }) },
  signing_outcome_notice: { label: "Signing Outcome Notice", build: () => signingOutcomeEmail({ signerName: "Rowan Hartley", outcome: "signed", title: "Furniture Schedule Approval", link: `${app}/projects/p1/documents` }) },
  delivery_notice: { label: "Delivery Notice", build: () => clientDeliveryEmail({ studioName: studio, senderName: "Anju Patel", clientName: "Rowan Hartley", event: { ...event, kind: "delivery" }, message: "The sofa comes in two pieces, so the team will need the side gate open." }) },
  trade_booking: { label: "Trade Booking", build: () => tradeBookingEmail({ studioName: studio, senderName: "Anju Patel", senderEmail: "anju@studioanju.com.au", event: { ...event, kind: "trade", title: "Hang pendant lights" }, tradeName: "Jordan Lee", message: "The pendants are in the garage. The client will be home to let you in." }) },
  supplier_order: { label: "Supplier Order", build: () => supplierOrderEmail({ subject: "[HAR-014] Purchase Order PO-0087, Hartley Residence", body: supplierBody }) },
  project_mail: {
    label: "Project Email",
    build: () => ({ subject: "[HAR-014] Hallway runner", text: `${projectMailBody}\n\n${signature.text}`, html: personalEmail({ bodyHtml: `${textToHtml(projectMailBody)}${signature.html}`, bodyText: projectMailBody, subject: "[HAR-014] Hallway runner" }) }),
  },
  enquiry_acknowledgement: {
    label: "Enquiry Acknowledgement",
    build: () => enquiryAcknowledgementEmail({ enquiry: sampleEnquiry, studioName: studio, contact: { phone: "0412 345 678", email: "hello@studioanju.com.au" }, projectsUrl: "https://studioanju.com.au/projects", canReply: true }),
  },
  enquiry_notice: { label: "New Enquiry Notice", build: () => enquiryNoticeEmail({ adminName: "Anju Patel", studioName: studio, enquiry: sampleEnquiry, link: `${app}/leads/2b9c` }) },
  client_message_notice: { label: "Client Message Notice", build: () => clientMessageNoticeEmail({ clientName: "Rowan Hartley", projectName: "Hartley Residence", body: "Could we see the round coffee table in the darker travertine as well?", link: `${app}/projects/p1/messages` }) },
  client_activity_notice: { label: "Client Activity Notice", build: () => clientActivityNoticeEmail({ viewerName: "Rowan Hartley", what: "approved an item", detail: "Love this one, it is exactly what we pictured.", title: "Living and Dining Concept", projectName: "Hartley Residence", link: `${app}/projects/p1/presentations/x` }) },
  card_payment_notice: { label: "Card Payment Notice", build: () => cardPaymentNoticeEmail({ amountCents: 4_400_00, title: "Design Fee Deposit", number: "INV-0142", projectName: "Hartley Residence", recorded: true, link: `${app}/projects/p1/money` }) },
  payment_reminder: { label: "Payment Reminder", build: () => reminder(false) },
  payment_reminder_final: { label: "Final Payment Reminder", build: () => reminder(true) },
  supplier_update_summary: {
    label: "Supplier Update Finished",
    build: () =>
      supplierUpdateFinishedEmail({
        name: "Anju Patel",
        studioName: studio,
        links: { catalogue: `${app}/catalogue?updates=open`, alerts: `${app}/catalogue/alerts`, settings: `${app}/settings/suppliers` },
        summary: {
          roundKey: "night:2026-12-20",
          title: "Sunday Night Update",
          full: false,
          startedAt: "2026-12-20T12:00:00Z",
          finishedAt: "2026-12-20T16:14:00Z",
          suppliers: 3,
          failed: 1,
          totals: { productsNew: 12, productsChanged: 30, pricesChanged: 4, discontinued: 2 },
          lines: [
            { supplierId: "s3", name: "Coastal Living Co", status: "failed", productsNew: 0, productsChanged: 0, pricesChanged: 0, discontinued: 0, problem: "The supplier's site took too long to answer." },
            { supplierId: "s1", name: "Harbour Furniture", status: "succeeded", productsNew: 9, productsChanged: 21, pricesChanged: 3, discontinued: 2, problem: null },
            { supplierId: "s2", name: "Linen and Oak", status: "succeeded", productsNew: 3, productsChanged: 9, pricesChanged: 1, discontinued: 0, problem: null },
          ],
          priceAlerts: [{ productName: "Linen Sofa, 3 Seater", supplierName: "Harbour Furniture", projectName: "Hartley Residence", oldCents: 3_450_00, newCents: 3_690_00 }],
          priceAlertCount: 1,
        },
      }),
  },
  support_request: { label: "Support Request", build: () => supportRequestEmail({ subject: "Cannot attach a PDF to a supplier order", fromName: "Anju Patel", fromEmail: "anju@studioanju.com.au", studioName: studio, topic: "Ordering", page: `${app}/projects/p1/orders`, reference: "7f3a2c10", message: "When I attach the quote PDF to the purchase order, it says the file is too large. It is only 3 MB." }) },
  test_email: { label: "Test Email", build: () => ({ subject: testBody.subject, text: testBody.body, html: personalEmail({ bodyHtml: `${textToHtml(testBody.body)}${signature.html}`, bodyText: testBody.body, subject: testBody.subject }) }) },
  weekly_summary: {
    label: "Weekly Project Summary",
    build: () =>
      weeklyEmail({
        firstName: "Anju",
        weekStart: "2026-12-14",
        origin: app,
        projects: [
          {
            id: "p1",
            name: "Hartley Residence",
            facts: {
              projectName: "Hartley Residence",
              weekStart: "2026-12-14",
              weekLabel: "14 to 20 Dec 2026",
              asOf: "2026-12-21",
              moved: { activity: [], activityCount: 4, clientMessages: 2, studioMessages: 3, approvals: 5, declines: 0, ordersSent: 1, supplierReplies: 1, invoicesRaised: 0, paymentsReceived: 0, paymentsCents: 0, tasksDone: 2, meetings: 0 },
              stuck: [{ id: "invoice:1", kind: "invoice", text: "The Design Fee Deposit has $4,400 outstanding, 7 days overdue", days: 7, href: "/projects/p1/money", chase: "Ring the client about the deposit", linkLabel: "Open Money" }],
              chase: [{ id: "invoice:1", text: "Ring the client about the deposit", href: "/projects/p1/money", linkLabel: "Open Money" }],
              open: { itemsToChoose: 3, openTasks: 4 },
            },
            content: { headline: "One thing needs attention on Hartley Residence", moved: "Five items were approved and one order was sent.", stuck: "The Design Fee Deposit has $4,400 outstanding, 7 days overdue.", chase: [{ id: "invoice:1", text: "Ring the client about the deposit" }], source: "standard" },
          },
        ],
      }),
  },
  monthly_summary: {
    label: "Monthly Studio Summary",
    build: () =>
      monthlySummaryEmail(
        { name: "Anju Patel" },
        {
          studioName: studio,
          monthLabel: "November 2026",
          previousLabel: "October 2026",
          reportsUrl: `${app}/reports`,
          lines: [
            { label: "Invoiced", value: "$38,400", change: "Up 12% on October" },
            { label: "Paid", value: "$31,250", change: "Up 4% on October" },
            { label: "New Leads", value: "9", change: "3 more than October", detail: "6 from the website" },
            { label: "Projects Won", value: "2", change: "The same as October" },
          ],
        },
      ),
  },
  mail_digest: { label: "Daily Mail Digest", build: () => mailDigestEmail({ name: "Anju Patel", studioName: studio, projects: [{ code: "HAR-014", name: "Hartley Residence", count: 3 }, { code: null, name: "Needs Sorting", count: 1 }], link: `${app}/inbox/email` }) },
};

// A second way a kind is sent, previewed beside the first.
const variants: { id: string; kind: SampleKind; label: string; build: () => BuiltEmail }[] = [
  {
    id: "agreement_outcome",
    kind: "signing_outcome_notice",
    label: "Agreement Signed Notice",
    build: () => agreementOutcomeEmail({ signerName: "Rowan Hartley", clientName: "Rowan Hartley", title: "Interior Design Agreement", outcome: "signed", link: `${app}/projects/p1`, conversion: { created: true, projectName: "Hartley Residence", invoiceId: "i1", portal: "invited" } }),
  },
];

const unsent = new Set<string>(UNSENT_KINDS);

/** Every kind that is sent, in the registry's order. */
export const sampleKinds = allKinds.map((k) => k.id).filter((id): id is SampleKind => !unsent.has(id));

/** Every sample, in the registry's order, each kind's variants straight after it. */
export function allSamples(): Sample[] {
  return sampleKinds.flatMap((kind) => [{ id: kind, kind, label: builders[kind].label, ...builders[kind].build() }, ...variants.filter((v) => v.kind === kind).map((v) => ({ id: v.id, kind: v.kind, label: v.label, ...v.build() }))]);
}

/** The ids and names of every sample, for the picker, without building them. */
export const sampleList: { id: string; label: string }[] = sampleKinds.flatMap((kind) => [{ id: kind as string, label: builders[kind].label }, ...variants.filter((v) => v.kind === kind).map((v) => ({ id: v.id, label: v.label }))]);

export function sampleById(id: string): Sample | null {
  const variant = variants.find((v) => v.id === id);
  if (variant) return { id, kind: variant.kind, label: variant.label, ...variant.build() };
  const kind = sampleKinds.find((k) => k === id);
  return kind ? { id: kind, kind, label: builders[kind].label, ...builders[kind].build() } : null;
}
