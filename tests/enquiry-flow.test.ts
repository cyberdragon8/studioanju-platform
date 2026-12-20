import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { ENQUIRY_ACTION, enquiryLeadValues } from "@/lib/leads/enquiry";
import { classifySender, EMAIL_LEAD_ACTION, emailEnquiryText, emailLeadNote, emailLeadOffer, type SenderBook } from "@/lib/leads/email-lead";
import { clientDetailsComplete, startProposalHref, waitingEnquiryOf, waitingLabel } from "@/lib/leads/start";
import { enquiriesWithoutProposalWhere } from "@/lib/leads/waiting";
import { proposalTypeLabels } from "@/lib/proposals/types";
import { enquirySchema } from "@/lib/validation/enquiry";

// Everyone here is made up.
const studioId = "11111111-1111-4111-8111-111111111111";
const leadId = "22222222-2222-4222-8222-222222222222";
const hasDash = (text: string) => /[\u2013\u2014]/.test(text);

describe("the enquiry without a proposal query builder", () => {
  const { sql, params } = new PgDialect().sqlToQuery(enquiriesWithoutProposalWhere(studioId));
  const flat = sql.replace(/\s+/g, " ");

  it("keeps to the studio, on the leads and in both sub queries", () => {
    expect(flat).toMatch(/"leads"\."studio_id" = \$\d+/);
    expect(flat).toMatch(/"audit_log"\."studio_id" = \$\d+/);
    expect(flat).toMatch(/"agreements"\."studio_id" = \$\d+/);
    expect(params.filter((p) => p === studioId)).toHaveLength(3);
  });

  it("needs the website enquiry marker against the lead", () => {
    expect(flat).toMatch(/and exists \(select 1 from "audit_log"/);
    expect(params).toContain(ENQUIRY_ACTION);
    expect(params).toContain("lead");
    expect(flat).toContain(`"audit_log"."target_id" = "leads"."id"::text`);
  });

  it("leaves out any lead with a proposal of any version", () => {
    expect(flat).toMatch(/not exists \(select 1 from "agreements"/);
    expect(flat).toContain(`"agreements"."lead_id" = "leads"."id"`);
    // No status on the proposal is checked, so a declined or deleted version still counts as started.
    expect(flat).not.toMatch(/"agreements"\."status"/);
  });

  it("leaves out lost leads and leads already set up as a project", () => {
    expect(flat).toMatch(/"leads"\."status" <> \$\d+/);
    expect(params).toContain("lost");
    expect(flat).toContain(`"leads"."project_id" is null`);
  });
});

describe("Start Proposal", () => {
  it("opens on Project when the name and email are there", () => {
    expect(clientDetailsComplete({ clientName: "Jordan Sample", email: "jordan@example.test" })).toBe(true);
    expect(startProposalHref({ id: leadId, clientName: "Jordan Sample", email: "jordan@example.test" })).toBe(`/leads/${leadId}/proposal?step=project`);
  });

  it("opens on Client when the email or name is missing or broken", () => {
    expect(startProposalHref({ id: leadId, clientName: "Jordan Sample", email: null })).toBe(`/leads/${leadId}/proposal?step=client`);
    expect(startProposalHref({ id: leadId, clientName: "Jordan Sample", email: "not an email" })).toBe(`/leads/${leadId}/proposal?step=client`);
    expect(startProposalHref({ id: leadId, clientName: " J ", email: "jordan@example.test" })).toBe(`/leads/${leadId}/proposal?step=client`);
  });
});

describe("the New From the Website strip", () => {
  const enquiry = enquirySchema.parse({
    enquiryId: "6f1c2f4e-3c2b-4d8a-9f00-1a2b3c4d5e6f",
    fullName: "Jordan Sample",
    email: "jordan@example.test",
    suburb: "Exampleton",
    projectType: "full_interior_design",
    rooms: ["Living Room"],
    message: "We would love help with our living room after the renovation.",
    consent: true,
  });
  const received = new Date("2026-12-19T01:00:00Z");

  it("reads the suburb and project type from the lead's note, and links to Start Proposal", () => {
    const values = enquiryLeadValues(studioId, enquiry, received);
    const item = waitingEnquiryOf(values);
    expect(item).toMatchObject({ id: values.id, name: "Jordan Sample", suburb: "Exampleton", projectType: "Full Interior Design", receivedAt: received, href: `/leads/${values.id}/proposal?step=project` });
  });

  it("falls back to the proposal type when the note says Not Sure Yet, and copes with no note", () => {
    const item = waitingEnquiryOf({ id: leadId, clientName: "Sam", email: null, notes: "Project Type: Not Sure Yet", proposalType: "furniture_styling", createdAt: received });
    expect(item.projectType).toBe(proposalTypeLabels.furniture_styling);
    expect(item.suburb).toBeNull();
    expect(item.href).toBe(`/leads/${leadId}/proposal?step=client`);
    expect(waitingEnquiryOf({ id: leadId, clientName: "Sam", email: null, notes: null, proposalType: null, createdAt: received }).projectType).toBeNull();
  });

  it("says how many are waiting", () => {
    expect(waitingLabel(1)).toBe("1 waiting");
    expect(waitingLabel(2)).toBe("2 waiting");
  });
});

describe("email sender classification", () => {
  const book: SenderBook = {
    team: ["dana@studio.test"],
    clients: ["client@example.test"],
    suppliers: ["orders@supplier.test"],
    trades: ["sparky@trade.test"],
    leads: [{ id: leadId, name: "Riley Example", email: "Riley@Example.test" }],
  };

  it("knows the team, clients, suppliers and trades, ignoring case and spaces", () => {
    expect(classifySender(" DANA@studio.test ", book)).toEqual({ kind: "team" });
    expect(classifySender("Client@Example.test", book)).toEqual({ kind: "client" });
    expect(classifySender("orders@supplier.test", book)).toEqual({ kind: "supplier" });
    expect(classifySender("sparky@trade.test", book)).toEqual({ kind: "trade" });
  });

  it("matches a sender who already has a lead", () => {
    expect(classifySender("riley@example.test", book)).toEqual({ kind: "lead", leadId, leadName: "Riley Example" });
  });

  it("puts a known contact ahead of a lead with the same address", () => {
    expect(classifySender("client@example.test", { ...book, leads: [{ id: leadId, name: "Old Lead", email: "client@example.test" }] })).toEqual({ kind: "client" });
  });

  it("calls anyone else new, and refuses something that is not an address", () => {
    expect(classifySender("someone@new.test", book)).toEqual({ kind: "unknown" });
    expect(classifySender("", book)).toEqual({ kind: "invalid" });
    expect(classifySender("no at sign", book)).toEqual({ kind: "invalid" });
  });
});

describe("what an email offers", () => {
  const thread = { projectId: null, system: false };
  const latestIn = { id: "33333333-3333-4333-8333-333333333333", fromAddress: "someone@new.test", fromName: "Someone New" };

  it("offers Make a Lead for a new sender on mail with no project", () => {
    expect(emailLeadOffer({ thread, latestIn, sender: { kind: "unknown" }, linkedLead: null })).toEqual({ action: "make", messageId: latestIn.id, sender: "Someone New" });
    expect(emailLeadOffer({ thread, latestIn: { ...latestIn, fromName: null }, sender: { kind: "unknown" }, linkedLead: null })).toMatchObject({ sender: "someone@new.test" });
  });

  it("offers Open Lead when the sender already has one, or a lead was made from this thread", () => {
    expect(emailLeadOffer({ thread, latestIn, sender: { kind: "lead", leadId, leadName: "Riley" }, linkedLead: null })).toEqual({ action: "open", leadId, leadName: "Riley", madeHere: false });
    expect(emailLeadOffer({ thread: { projectId: "p", system: false }, latestIn, sender: null, linkedLead: { id: leadId, name: "Riley" } })).toEqual({ action: "open", leadId, leadName: "Riley", madeHere: true });
  });

  it("offers nothing on project mail, platform copies, known contacts or with no received email", () => {
    expect(emailLeadOffer({ thread: { projectId: "p", system: false }, latestIn, sender: { kind: "unknown" }, linkedLead: null })).toBeNull();
    expect(emailLeadOffer({ thread: { projectId: null, system: true }, latestIn, sender: { kind: "unknown" }, linkedLead: null })).toBeNull();
    for (const kind of ["team", "client", "supplier", "trade", "invalid"] as const) expect(emailLeadOffer({ thread, latestIn, sender: { kind }, linkedLead: null })).toBeNull();
    expect(emailLeadOffer({ thread, latestIn: null, sender: { kind: "unknown" }, linkedLead: null })).toBeNull();
  });

  it("gives the reader the sender and subject above the body, and leaves a plain note on the thread", () => {
    expect(emailEnquiryText({ fromAddress: "someone@new.test", fromName: "Someone New", subject: "Help with our lounge", bodyText: "  Hi there.\n" })).toBe("From: Someone New <someone@new.test>\nSubject: Help with our lounge\n\nHi there.");
    expect(emailLeadNote("Someone New", "Dana")).toBe("Dana made a lead from this email: Someone New. It is marked as handled.");
    expect(hasDash(emailLeadNote("A", "B"))).toBe(false);
    expect(EMAIL_LEAD_ACTION).toBe("lead.from_email");
  });
});
