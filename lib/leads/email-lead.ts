// Making a lead from an email in the Inbox: who the sender is to the studio, whether the email gets Make a Lead or
// Open Lead, and the text the enquiry reader is given. Nothing here touches the database, so all of it is unit tested.

/** The activity recorded against a lead made from an email. Its details hold the thread and the message. */
export const EMAIL_LEAD_ACTION = "lead.from_email";

/** Everyone the sender's address matched, found by the server. Each list holds lower case addresses. */
export type SenderBook = {
  team: string[];
  clients: string[];
  suppliers: string[];
  trades: string[];
  leads: { id: string; name: string; email: string | null }[];
};

export type SenderKind = { kind: "invalid" | "team" | "client" | "supplier" | "trade" | "unknown" } | { kind: "lead"; leadId: string; leadName: string };

const norm = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

/**
 * Who an address is to the studio. Someone in the team, a client (or a person on their portal), a supplier or a
 * tradesperson is known and never becomes a lead. Someone who already has a lead is that lead. Anyone else is new.
 * The order matters: a client who once enquired is a client, not a lead.
 */
export function classifySender(email: string, book: SenderBook): SenderKind {
  const e = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { kind: "invalid" };
  const has = (list: string[]) => list.some((x) => norm(x) === e);
  if (has(book.team)) return { kind: "team" };
  if (has(book.clients)) return { kind: "client" };
  if (has(book.suppliers)) return { kind: "supplier" };
  if (has(book.trades)) return { kind: "trade" };
  const lead = book.leads.find((l) => norm(l.email) === e);
  if (lead) return { kind: "lead", leadId: lead.id, leadName: lead.name };
  return { kind: "unknown" };
}

export type EmailLeadOffer = { action: "make"; messageId: string; sender: string } | { action: "open"; leadId: string; leadName: string; madeHere: boolean } | null;

/**
 * What the open email offers. Only an email from outside that is not filed on a project and is not one the
 * platform sent on its own qualifies. A lead already made from this thread is opened. Otherwise a sender who has a
 * lead gets Open Lead, and a sender nobody knows gets Make a Lead. Everyone else gets nothing.
 */
export function emailLeadOffer(input: {
  thread: { projectId: string | null; system: boolean };
  latestIn: { id: string; fromAddress: string; fromName: string | null } | null;
  sender: SenderKind | null;
  linkedLead: { id: string; name: string } | null;
}): EmailLeadOffer {
  if (input.linkedLead) return { action: "open", leadId: input.linkedLead.id, leadName: input.linkedLead.name, madeHere: true };
  const { thread, latestIn, sender } = input;
  if (thread.projectId || thread.system || !latestIn || !sender) return null;
  if (sender.kind === "lead") return { action: "open", leadId: sender.leadId, leadName: sender.leadName, madeHere: false };
  if (sender.kind !== "unknown") return null;
  return { action: "make", messageId: latestIn.id, sender: latestIn.fromName?.trim() || latestIn.fromAddress };
}

/** The email as the enquiry reader sees it: who sent it and the subject on top, then the body. Always from the server. */
export function emailEnquiryText(message: { fromAddress: string; fromName: string | null; subject: string; bodyText: string }): string {
  const from = message.fromName?.trim() ? `${message.fromName.trim()} <${message.fromAddress}>` : message.fromAddress;
  return [`From: ${from}`, `Subject: ${message.subject}`, "", message.bodyText.trim()].join("\n").slice(0, 20000);
}

/** The note left on the email thread once a lead is made from it. */
export const emailLeadNote = (leadName: string, by: string) => `${by} made a lead from this email: ${leadName}. It is marked as handled.`;
