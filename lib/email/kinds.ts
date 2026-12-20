// Every kind of message the platform sends, in one place. Pure, so the server, the screens and the tests share it.
//
// service: a factual message someone needs to use the service or to finish something they asked for. It always
// goes, and has no unsubscribe link.
// optional: anything a person can do without. It carries an unsubscribe link, is never sent to someone who has
// opted out or whose address bounced or complained, and can be switched off in the preference centre.
//
// This is good practice for the Spam Act 2003 (Cth), not legal advice. Which kinds are truly factual is a
// question for the studio's lawyer.

export type MessageClass = "service" | "optional";
export type Audience = "studio_user" | "client" | "supplier" | "trade" | "enquirer" | "operator";
// Who is named in the footer as the sender: the studio, or the business that runs the platform.
export type Sender = "studio" | "platform";
// What is needed before an optional kind may be sent, on top of not having opted out.
// account: the person has an account and the kind is on by default. opt_in: off until they turn it on.
// inferred: about their own project with the studio. express: they must have asked for it.
export type ConsentRule = "account" | "opt_in" | "inferred" | "express";

export type MessageKind = {
  id: string;
  name: string;
  class: MessageClass;
  audience: readonly Audience[];
  sender: Sender;
  /** Completes "You are receiving this because ...". {studio} becomes the studio's name. */
  reason: string;
  /** For optional kinds, shown in the preference centre and on the unsubscribe page. */
  description?: string;
  consent?: ConsentRule;
  /** code: the message holds a one time code, so no copy of its wording is kept and the subject is kept without it. */
  sensitive?: "code";
};

const kind = <const K extends MessageKind>(k: K) => k;

export const messageKinds = [
  // ----- Service -----
  kind({ id: "sign_in_code", name: "Sign In Code", class: "service", audience: ["studio_user", "client"], sender: "platform", reason: "someone asked to sign in with this email address", sensitive: "code" }),
  kind({ id: "passkey_added", name: "Passkey Added Notice", class: "service", audience: ["studio_user", "client"], sender: "platform", reason: "a passkey was added to your account and we tell you about every change to how you sign in" }),
  kind({ id: "team_invite", name: "Team Invitation", class: "service", audience: ["studio_user"], sender: "platform", reason: "{studio} added you to its team" }),
  kind({ id: "portal_invite", name: "Client Portal Invitation", class: "service", audience: ["client"], sender: "studio", reason: "{studio} gave you access to your client portal" }),
  kind({ id: "presentation_ready", name: "Presentation Ready", class: "service", audience: ["client"], sender: "studio", reason: "{studio} shared a presentation for your project with you" }),
  kind({ id: "portal_message", name: "Message From Your Designer", class: "service", audience: ["client"], sender: "studio", reason: "{studio} sent you a message about your project" }),
  kind({ id: "signing_request", name: "Document to Sign", class: "service", audience: ["client"], sender: "studio", reason: "{studio} sent you a document to sign" }),
  kind({ id: "agreement_request", name: "Agreement to Sign", class: "service", audience: ["client", "enquirer"], sender: "studio", reason: "{studio} prepared an agreement you asked for" }),
  kind({ id: "invoice", name: "Invoice", class: "service", audience: ["client"], sender: "studio", reason: "{studio} sent you an invoice for your project" }),
  kind({ id: "payment_receipt", name: "Payment Receipt", class: "service", audience: ["client"], sender: "studio", reason: "you made a payment to {studio}" }),
  kind({ id: "delivery_notice", name: "Delivery or Install Notice", class: "service", audience: ["client"], sender: "studio", reason: "{studio} has arranged a delivery or install day for your project" }),
  kind({ id: "trade_booking", name: "Trade Booking", class: "service", audience: ["trade"], sender: "studio", reason: "{studio} has booked you for work on a project" }),
  kind({ id: "supplier_order", name: "Supplier Order Email", class: "service", audience: ["supplier"], sender: "studio", reason: "{studio} is asking about or placing an order with you" }),
  kind({ id: "project_mail", name: "Project Email", class: "service", audience: ["client", "supplier", "trade"], sender: "studio", reason: "{studio} is writing to you about a project you are part of" }),
  kind({ id: "enquiry_acknowledgement", name: "Enquiry Acknowledgement", class: "service", audience: ["enquirer"], sender: "studio", reason: "you sent {studio} an enquiry" }),
  kind({ id: "enquiry_notice", name: "New Enquiry Notice", class: "service", audience: ["studio_user"], sender: "platform", reason: "you are a studio admin at {studio} and a new enquiry arrived through its website" }),
  kind({ id: "client_message_notice", name: "Client Message Notice", class: "service", audience: ["studio_user"], sender: "platform", reason: "a client sent a message on a project you look after" }),
  kind({ id: "client_activity_notice", name: "Client Activity Notice", class: "service", audience: ["studio_user"], sender: "platform", reason: "a client responded to a presentation you shared" }),
  kind({ id: "signing_outcome_notice", name: "Signing Outcome Notice", class: "service", audience: ["studio_user"], sender: "platform", reason: "a document you sent for signing was signed or declined" }),
  kind({ id: "card_payment_notice", name: "Card Payment Notice", class: "service", audience: ["studio_user"], sender: "platform", reason: "a client paid an invoice you raised" }),
  kind({ id: "supplier_update_summary", name: "Supplier Update Finished", class: "service", audience: ["studio_user"], sender: "platform", reason: "you are on the list for the supplier update summary at {studio}" }),
  kind({ id: "support_request", name: "Support Request", class: "service", audience: ["operator"], sender: "platform", reason: "a studio user sent a support request" }),
  kind({ id: "test_email", name: "Test Email", class: "service", audience: ["studio_user"], sender: "studio", reason: "you asked for a test email from Email settings" }),

  // ----- Optional -----
  kind({ id: "presentation_reminder", name: "Presentation Reminder", class: "optional", audience: ["client"], sender: "studio", reason: "{studio} is waiting on your feedback for your project", description: "A reminder when a presentation has been waiting on your feedback for a few days.", consent: "inferred" }),
  kind({ id: "signing_reminder", name: "Signing Reminder", class: "optional", audience: ["client", "enquirer"], sender: "studio", reason: "an agreement {studio} prepared for you is still waiting to be signed", description: "One reminder when an agreement is still waiting to be signed and its link is about to run out.", consent: "inferred" }),
  kind({ id: "payment_reminder", name: "Payment Reminder", class: "optional", audience: ["client"], sender: "studio", reason: "an invoice from {studio} for your project is due", description: "A reminder when an invoice is due or overdue.", consent: "inferred" }),
  kind({ id: "payment_reminder_final", name: "Final Payment Reminder", class: "optional", audience: ["client"], sender: "studio", reason: "an invoice from {studio} for your project is overdue", description: "A last reminder about an overdue invoice.", consent: "inferred" }),
  kind({ id: "follow_up_nudge", name: "Follow Up Reminder", class: "optional", audience: ["client"], sender: "studio", reason: "{studio} is waiting to hear from you about your project", description: "A nudge when your designer is waiting on a reply or a decision.", consent: "inferred" }),
  kind({ id: "weekly_summary", name: "Weekly Project Summary", class: "optional", audience: ["studio_user"], sender: "platform", reason: "the weekly project summary is on for your account", description: "Every Monday morning, one email covering your active projects.", consent: "account" }),
  kind({ id: "monthly_summary", name: "Monthly Studio Summary", class: "optional", audience: ["studio_user"], sender: "platform", reason: "you are a studio admin and the monthly summary is on for your account", description: "On the first of each month, last month's headline figures. For studio admins.", consent: "account" }),
  kind({ id: "mail_digest", name: "Daily Mail Digest", class: "optional", audience: ["studio_user"], sender: "platform", reason: "you asked for a daily digest of project mail", description: "A short email each morning with how many new emails each project has.", consent: "opt_in" }),
  kind({ id: "marketing", name: "News and Offers", class: "optional", audience: ["client", "enquirer"], sender: "studio", reason: "you asked to hear from {studio}", description: "Studio news, ideas and offers.", consent: "express" }),
] as const satisfies readonly MessageKind[];

export type MessageKindId = (typeof messageKinds)[number]["id"];

/** The same list, typed loosely for filtering and display. */
export const allKinds: readonly MessageKind[] = messageKinds;

const byId = new Map<string, MessageKind>(allKinds.map((k) => [k.id, k]));

export function getKind(id: string): MessageKind | undefined {
  return byId.get(id);
}

export function requireKind(id: string): MessageKind {
  const found = byId.get(id);
  if (!found) throw new Error(`Unknown message kind: ${id}`);
  return found;
}

export function isKindId(value: unknown): value is MessageKindId {
  return typeof value === "string" && byId.has(value);
}

export const optionalKinds: MessageKind[] = allKinds.filter((k) => k.class === "optional");

/** The optional kinds someone in this audience can be sent, for their preference centre. */
export function optionalKindsFor(audience: Audience): MessageKind[] {
  return optionalKinds.filter((k) => k.audience.includes(audience));
}

/** Whether an optional kind is sent when the person has made no choice. */
export function defaultSubscribed(k: MessageKind): boolean {
  return k.class === "service" || k.consent === "account" || k.consent === "inferred";
}

/** "You are receiving this because ..." for a kind. */
export function reasonLine(k: MessageKind, studioName: string): string {
  return `You are receiving this because ${k.reason.replaceAll("{studio}", studioName)}.`;
}

export const audienceLabels: Record<Audience, string> = { studio_user: "Studio User", client: "Client", supplier: "Supplier", trade: "Trade", enquirer: "Enquirer", operator: "Platform Support" };
export const classLabels: Record<MessageClass, string> = { service: "Service", optional: "Optional" };

// Where consent came from, shown on the contact. Only enquiry_form allows the marketing kind (News and Offers):
// the person ticked the separate, optional box for it. enquiry_contact is the tick every enquiry carries, to be
// contacted about that enquiry. It allows service messages about the enquiry and nothing of the marketing kind.
export type ConsentSource = "invited_client" | "enquiry_contact" | "enquiry_form" | "added_by_studio";
export const consentSources: ConsentSource[] = ["invited_client", "enquiry_contact", "enquiry_form", "added_by_studio"];
/** The one source that counts as asking for marketing. */
export const MARKETING_CONSENT: ConsentSource = "enquiry_form";
export const consentLabels: Record<ConsentSource, { name: string; detail: string }> = {
  invited_client: { name: "Invited Client", detail: "Invited to the client portal. Gets service messages and reminders about their own project." },
  enquiry_contact: { name: "Enquiry, Contact Only", detail: "Asked to be contacted about an enquiry. Gets messages about that enquiry. Has not asked for news and offers, so none are sent." },
  enquiry_form: { name: "Enquiry, News and Offers", detail: "Asked to be contacted about an enquiry, and ticked the separate box to receive news and offers." },
  added_by_studio: { name: "Added by the Studio", detail: "Added by the studio. Gets service messages and reminders about their own project." },
};
export function isConsentSource(value: unknown): value is ConsentSource {
  return typeof value === "string" && (consentSources as string[]).includes(value);
}
