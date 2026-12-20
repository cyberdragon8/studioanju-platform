import { z } from "zod";
import { parseBoardUrl } from "@/lib/inspiration/pinterest";
import { proposalTypes, type ProposalType } from "@/lib/proposals/types";
import { formatAuPhone, normaliseAuPhone } from "@/lib/validation/common";
import { budgetEstimateCents, enquiryBudgetRanges, enquiryHeardFrom, enquiryProjectTypes, enquiryTimings, type EnquiryBudgetRange, type EnquiryTiming } from "@/lib/validation/enquiry";

// The pure parts of the Project Setup Wizard: its steps, what a draft holds, how a lead fills it in, the project
// name it suggests, the even budget split, finding a client who is already on file and the setup checklist.
// Nothing here touches the database or the network, so it is safe in the browser and all of it is unit tested.

// ----- Steps -----

export const setupSteps = [
  { key: "start", label: "Start From" },
  { key: "client", label: "Client" },
  { key: "project", label: "Project" },
  { key: "rooms", label: "Rooms" },
  { key: "brief", label: "Brief" },
  { key: "team", label: "Team" },
  { key: "next", label: "Next Step" },
  { key: "review", label: "Review" },
] as const;
export type SetupStep = (typeof setupSteps)[number]["key"];
export const isSetupStep = (value: unknown): value is SetupStep => typeof value === "string" && setupSteps.some((s) => s.key === value);
export const stepIndex = (step: SetupStep) => setupSteps.findIndex((s) => s.key === step);
export const stepLabel = (step: string) => setupSteps.find((s) => s.key === step)?.label ?? "Start From";

// ----- Rooms: the same set as the website enquiry form -----

export const wizardRooms = ["Living Room", "Dining Room", "Kitchen", "Bedrooms", "Bathrooms", "Study", "Outdoor Areas", "Whole Home"] as const;

// A room name from an enquiry or a lead, matched to one of the tiles when it is clearly the same room.
export function tileFor(name: string): (typeof wizardRooms)[number] | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const exact = wizardRooms.find((r) => r.toLowerCase() === n);
  if (exact) return exact;
  if (/^(living|lounge|family room)/.test(n)) return "Living Room";
  if (/^dining/.test(n)) return "Dining Room";
  if (/^kitchen/.test(n)) return "Kitchen";
  if (/^(bed|master bed|main bed)/.test(n)) return "Bedrooms";
  if (/^(bath|ensuite)/.test(n)) return "Bathrooms";
  if (/^(study|office|home office)/.test(n)) return "Study";
  if (/^(outdoor|alfresco|deck|patio|balcony)/.test(n)) return "Outdoor Areas";
  if (/^(whole|entire|full) (home|house)/.test(n)) return "Whole Home";
  return null;
}

// ----- What a draft holds -----

const line = (max: number) => z.string().max(max).catch("");
const flag = (fallback: boolean) => z.boolean().catch(fallback);

export const setupRoomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  length: line(10),
  width: line(10),
  budget: line(20),
});
export type SetupRoom = z.infer<typeof setupRoomSchema>;

export const setupDataSchema = z.object({
  start: z.enum(["lead", "fresh"]).nullable().catch(null),
  leadId: z.uuid().nullable().catch(null),
  client: z
    .object({ existingId: z.uuid().nullable().catch(null), dismissedMatch: z.uuid().nullable().catch(null), name: line(120), email: line(254), phone: line(30), suburb: line(80) })
    .catch({ existingId: null, dismissedMatch: null, name: "", email: "", phone: "", suburb: "" }),
  project: z
    .object({
      name: line(120),
      nameEdited: flag(false),
      address: line(300),
      type: z.enum([...proposalTypes, "not_sure", ""]).catch(""),
      timing: z.enum(["", ...enquiryTimings.map((t) => t.value)] as [string, ...string[]]).catch(""),
      budget: line(20),
      gstInclusive: flag(true),
      targetMargin: line(10),
    })
    .catch({ name: "", nameEdited: false, address: "", type: "", timing: "", budget: "", gstInclusive: true, targetMargin: "" }),
  rooms: z.array(setupRoomSchema).max(40).catch([]),
  brief: z.object({ text: line(10000), pinterestUrl: line(500) }).catch({ text: "", pinterestUrl: "" }),
  team: z.object({ assignedTo: z.string().max(100).nullable().catch(null), invite: z.enum(["now", "later"]).catch("later") }).catch({ assignedTo: null, invite: "later" }),
  next: z.enum(["proposal", "start"]).nullable().catch(null),
});
export type SetupData = z.infer<typeof setupDataSchema>;

export function emptySetup(defaults: { targetMargin?: string; gstInclusive?: boolean; assignedTo?: string | null } = {}): SetupData {
  return {
    start: null,
    leadId: null,
    client: { existingId: null, dismissedMatch: null, name: "", email: "", phone: "", suburb: "" },
    project: { name: "", nameEdited: false, address: "", type: "", timing: "", budget: "", gstInclusive: defaults.gstInclusive ?? true, targetMargin: defaults.targetMargin ?? "25" },
    rooms: [],
    brief: { text: "", pinterestUrl: "" },
    team: { assignedTo: defaults.assignedTo ?? null, invite: "later" },
    next: null,
  };
}

/** A saved draft read back, with anything missing or out of shape replaced by its empty value. */
export function readSetupData(value: unknown, defaults?: Parameters<typeof emptySetup>[0]): SetupData {
  const base = emptySetup(defaults);
  const parsed = setupDataSchema.safeParse({ ...base, ...(value && typeof value === "object" ? value : {}) });
  return parsed.success ? parsed.data : base;
}

// ----- Reading a website enquiry back from the lead's note -----

export type EnquiryAnswers = {
  message: string;
  suburb: string;
  projectType: string;
  budgetRange: EnquiryBudgetRange | null;
  timing: EnquiryTiming | null;
  heardFrom: string;
};

const valueFor = <T extends readonly { value: string; label: string }[]>(list: T, label: string | undefined): T[number]["value"] | null =>
  label ? (list.find((item) => item.label.toLowerCase() === label.trim().toLowerCase())?.value ?? null) : null;

/**
 * The answers in a website enquiry's note (see enquiryNote in lib/leads/enquiry.ts): their message first, then
 * one "Label: Value" line per answer. The saved activity's details, when given, are trusted over the note for the
 * budget range and timing. A note typed by hand comes back whole as the message.
 */
export function readEnquiryNote(notes: string | null | undefined, meta?: { budgetRange?: unknown; timing?: unknown; heardFrom?: unknown } | null): EnquiryAnswers {
  const text = (notes ?? "").replace(/\r\n?/g, "\n").trim();
  const paragraphs = text.split(/\n{2,}/);
  const website = /^Website enquiry, received /i.test(paragraphs[0] ?? "");
  const answers = new Map<string, string>();
  let body = paragraphs;
  if (website) {
    body = paragraphs.slice(1);
    const last = body.at(-1) ?? "";
    const lines = last.split("\n");
    if (lines.every((l) => /^[A-Z][A-Za-z ]+: /.test(l))) {
      for (const l of lines) {
        const at = l.indexOf(": ");
        answers.set(l.slice(0, at).toLowerCase(), l.slice(at + 2).trim());
      }
      body = body.slice(0, -1);
    }
  }
  const budgetFromMeta = typeof meta?.budgetRange === "string" && enquiryBudgetRanges.some((b) => b.value === meta.budgetRange) ? (meta.budgetRange as EnquiryBudgetRange) : null;
  const timingFromMeta = typeof meta?.timing === "string" && enquiryTimings.some((t) => t.value === meta.timing) ? (meta.timing as EnquiryTiming) : null;
  const heardFromMeta = typeof meta?.heardFrom === "string" ? enquiryHeardFrom.find((h) => h.value === meta.heardFrom)?.label : undefined;
  return {
    message: body.join("\n\n").trim(),
    suburb: answers.get("suburb") ?? "",
    projectType: answers.get("project type") ?? "",
    budgetRange: budgetFromMeta ?? (valueFor(enquiryBudgetRanges, answers.get("budget range")) as EnquiryBudgetRange | null),
    timing: timingFromMeta ?? (valueFor(enquiryTimings, answers.get("timing")) as EnquiryTiming | null),
    heardFrom: heardFromMeta ?? answers.get("heard about the studio") ?? "",
  };
}

// ----- The project name -----

const joiners = new Set(["and", "&", "family", "the", "mr", "mrs", "ms", "miss", "dr"]);

/** The family name to use in a project name: the last real word of the client's name. */
export function surnameOf(clientName: string): string {
  const words = clientName
    .replace(/[^\p{L}\p{M}'\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !joiners.has(w.toLowerCase()));
  return words.length >= 2 || (words.length === 1 && /family/i.test(clientName)) ? words.at(-1)! : (words[0] ?? "");
}

const titleWord = (w: string) => (w && w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w);

/** "<Suburb> <Surname> Residence", such as "Exampleton Sample Residence". Empty when there is nothing to go on. */
export function suggestProjectName(input: { clientName: string; suburb?: string | null; address?: string | null }): string {
  const surname = titleWord(surnameOf(input.clientName));
  const fromAddress = (input.address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const suburbText = (input.suburb ?? "").trim() || (fromAddress.length > 1 ? fromAddress[1].replace(/\b(QLD|NSW|VIC|SA|WA|TAS|NT|ACT)\b.*$/i, "").trim() : "");
  const suburb = suburbText.split(/\s+/).map(titleWord).join(" ").trim();
  if (!surname && !suburb) return "";
  return [suburb, surname, "Residence"].filter(Boolean).join(" ").slice(0, 120);
}

// ----- Filling the wizard in from a lead -----

export type LeadFacts = {
  id: string;
  clientName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  siteAddress: string | null;
  proposalType: string | null;
  rooms: string[];
  budgetCents: number | null;
  notes: string | null;
};

const moneyText = (cents: number | null) => (cents == null ? "" : cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

/** The wizard as a lead fills it in. Anything the lead does not say is left as it was. */
export function prefillFromLead(base: SetupData, lead: LeadFacts, answers: EnquiryAnswers): SetupData {
  const type = (proposalTypes as readonly string[]).includes(lead.proposalType ?? "") ? (lead.proposalType as ProposalType) : valueFor(enquiryProjectTypes, answers.projectType) || "";
  const budgetCents = budgetEstimateCents(answers.budgetRange ?? undefined) ?? lead.budgetCents;
  const seen = new Set<string>();
  const rooms: SetupRoom[] = [];
  for (const raw of lead.rooms) {
    const name = (tileFor(raw) ?? raw.trim()).slice(0, 80);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    rooms.push({ name, length: "", width: "", budget: "" });
  }
  const suburb = answers.suburb;
  const address = lead.siteAddress ?? "";
  return {
    ...base,
    start: "lead",
    leadId: lead.id,
    client: { existingId: null, dismissedMatch: null, name: lead.clientName, email: (lead.email ?? "").toLowerCase(), phone: lead.phone ? formatAuPhone(lead.phone) : "", suburb },
    project: {
      ...base.project,
      name: suggestProjectName({ clientName: lead.clientName, suburb, address }),
      nameEdited: false,
      address,
      type: type === "not_sure" ? "not_sure" : type,
      timing: answers.timing ?? "",
      budget: moneyText(budgetCents),
    },
    rooms,
    brief: { ...base.brief, text: answers.message },
    next: null,
  };
}

// ----- Splitting the budget across rooms -----

/** Whole dollar shares of a total, as even as they can be, adding up to the total exactly. */
export function splitBudget(totalCents: number | null, count: number): number[] {
  if (!totalCents || totalCents <= 0 || count <= 0) return Array.from({ length: Math.max(0, count) }, () => 0);
  const dollars = Math.floor(totalCents / 100);
  const each = Math.floor(dollars / count);
  const extra = dollars - each * count;
  const leftoverCents = totalCents - dollars * 100;
  // The first rooms take the odd dollars, and the first room any odd cents.
  return Array.from({ length: count }, (_, i) => (each + (i < extra ? 1 : 0)) * 100 + (i === 0 ? leftoverCents : 0));
}

// ----- A client already on file -----

export type ClientCandidate = { id: string; name: string; email: string | null; phone: string | null };

/** The first client with the same email, or failing that the same phone number. Null when there is none. */
export function findClientMatch(clients: ClientCandidate[], input: { email?: string | null; phone?: string | null }): { client: ClientCandidate; by: "email" | "phone" } | null {
  const email = (input.email ?? "").trim().toLowerCase();
  if (email) {
    const found = clients.find((c) => (c.email ?? "").trim().toLowerCase() === email);
    if (found) return { client: found, by: "email" };
  }
  const phone = normaliseAuPhone(input.phone);
  if (phone) {
    const found = clients.find((c) => normaliseAuPhone(c.phone) === phone);
    if (found) return { client: found, by: "phone" };
  }
  return null;
}

// ----- Checking each step -----

const looksLikeEmail = (v: string) => /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(v);
const money = (v: string) => v.trim() === "" || /^\$?\d{1,3}(,?\d{3})*(\.\d{1,2})?$|^\$?\d+(\.\d{1,2})?$/.test(v.trim().replace(/\s/g, ""));
const metres = (v: string) => v.trim() === "" || (/^\d{1,3}(\.\d{1,3})?$/.test(v.trim()) && Number(v) >= 0.1 && Number(v) <= 100);

export type StepProblems = Record<string, string>;

/** What stops a step moving on, by field. Empty when the step is complete. */
export function checkStep(step: SetupStep, data: SetupData, opts: { leadChosen?: boolean } = {}): StepProblems {
  const problems: StepProblems = {};
  if (step === "start") {
    if (!data.start) problems.start = "Choose how to start";
    else if (data.start === "lead" && !data.leadId && !opts.leadChosen) problems.lead = "Choose a lead from the list";
  }
  if (step === "client") {
    if (!data.client.existingId) {
      if (data.client.name.trim().length < 2) problems.name = "Enter the client's name";
      if (data.client.email.trim() && !looksLikeEmail(data.client.email.trim())) problems.email = "Enter an email address like name@example.com";
      if (data.client.phone.trim() && !normaliseAuPhone(data.client.phone)) problems.phone = "Enter an Australian number, like 0412 345 678";
    }
  }
  if (step === "project") {
    if (data.project.name.trim().length < 2) problems.name = "Enter a project name";
    if (!money(data.project.budget)) problems.budget = "Enter an amount like 45000 or 45,000";
    const m = data.project.targetMargin.trim();
    if (m && !(/^\d{1,2}(\.\d{1,2})?$/.test(m) && Number(m) <= 90)) problems.targetMargin = "Enter a percentage between 0 and 90, like 25";
  }
  if (step === "rooms") {
    data.rooms.forEach((r, i) => {
      if (!metres(r.length)) problems[`rooms.${i}.length`] = "Enter metres, like 4.2";
      if (!metres(r.width)) problems[`rooms.${i}.width`] = "Enter metres, like 3.6";
      if (!money(r.budget)) problems[`rooms.${i}.budget`] = "Enter an amount like 8000";
    });
  }
  if (step === "brief") {
    if (data.brief.pinterestUrl.trim() && !parseBoardUrl(data.brief.pinterestUrl)) problems.pinterestUrl = "Paste a Pinterest board link, like https://www.pinterest.com.au/name/board";
  }
  if (step === "next") {
    if (data.start === "lead" && !data.next) problems.next = "Choose what happens next";
  }
  return problems;
}

// ----- The setup checklist on a project's overview -----

export type ChecklistFacts = {
  briefWritten: boolean;
  roomCount: number;
  roomsMeasured: number;
  plans: number;
  inspiration: number;
  portalMembers: number;
  depositInvoices: number;
};

export type ChecklistItem = { key: string; label: string; done: boolean; detail: string; href: string; action: string };

/** The checklist, ticked from what the project already has. Every item is something the platform can show. */
export function checklistState(facts: ChecklistFacts, base: string, portalHref = `${base}/presentations`): { items: ChecklistItem[]; done: number; allDone: boolean } {
  const items: ChecklistItem[] = [
    { key: "brief", label: "Brief Written", done: facts.briefWritten, detail: "The design brief is on the project.", href: `${base}/brief`, action: "Write the Brief" },
    {
      key: "rooms",
      label: "Rooms Measured",
      done: facts.roomCount > 0 && facts.roomsMeasured === facts.roomCount,
      detail: facts.roomCount ? `${facts.roomsMeasured} of ${facts.roomCount} ${facts.roomCount === 1 ? "room has" : "rooms have"} a length and width.` : "No rooms yet.",
      href: `${base}/rooms`,
      action: facts.roomCount ? "Measure the Rooms" : "Add Rooms",
    },
    { key: "plans", label: "Plans Uploaded", done: facts.plans > 0, detail: "A floor plan or a plan document is on the project.", href: `${base}/plans`, action: "Upload a Plan" },
    { key: "inspiration", label: "Inspiration Added", done: facts.inspiration > 0, detail: "Images or a Pinterest board for the look.", href: `${base}/inspiration`, action: "Add Inspiration" },
    { key: "portal", label: "Client Invited to the Portal", done: facts.portalMembers > 0, detail: "The client can sign in to see their project.", href: portalHref, action: "Invite the Client" },
    { key: "deposit", label: "Deposit Invoice Raised", done: facts.depositInvoices > 0, detail: "A deposit invoice is on the project.", href: `${base}/money`, action: "Raise the Deposit" },
  ];
  const done = items.filter((i) => i.done).length;
  return { items, done, allDone: done === items.length };
}
