import "server-only";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, clients, documents, invoiceLines, invoices, leads, memberships, projectMembers, projects, rooms, signatureRequests, users } from "@/lib/db/schema";
import { getFinanceSettings } from "@/lib/finance/queries";
import { getLead, type Lead } from "@/lib/leads/queries";
import { planClientUser } from "@/lib/portal/access";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { ensureProjectSchedule } from "@/lib/planning/server";
import { getProject } from "@/lib/projects/queries";
import { normaliseMobile } from "@/lib/sms";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";
import { conversionIds, derivedId, projectFromAgreement } from "./convert";
import { feeBreakdown } from "./fees";
import { getAgreement, type Agreement } from "./queries";
import { agreementPlainText, renderAgreement } from "./render";
import { safeError } from "@/lib/log/safe-error";

// Turns a signed agreement into a client and a project in one step:
//   the client (matched by email, or new), the project with its rooms, budget and brief, the signed agreement
//   kept with the project's documents, the signer invited to the client portal, the design fee deposit invoice,
//   and the lead marked Signed and linked.
// Every record gets an id worked out from the agreement's id, and every insert skips a record that is already
// there, all sent as one database transaction. So it either happens completely or not at all, and running it
// again (a retried request, a double click) changes nothing.

export type Conversion = {
  projectId: string;
  projectName: string;
  clientId: string;
  // Whether this run made the project, or found it already made.
  created: boolean;
  portal: "invited" | "skipped" | "none";
  portalEmail: string | null;
  invoiceId: string | null;
  documentId: string;
};

type Source = { agreement: Agreement | null; lead: Lead | null };

async function findClientByEmail(studioId: string, email: string) {
  if (!email) return null;
  const [row] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.studioId, studioId), sql`lower(${clients.email}) = ${email.toLowerCase()}`))
    .limit(1);
  return row?.id ?? null;
}

// Who sent the agreement for signature, from its newest request that still names them.
async function agreementSender(studioId: string, agreementId: string): Promise<string | null> {
  const [row] = await db
    .select({ sentBy: signatureRequests.sentBy })
    .from(signatureRequests)
    .where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, agreementId), isNotNull(signatureRequests.sentBy)))
    .orderBy(desc(signatureRequests.sentAt))
    .limit(1);
  return row?.sentBy ?? null;
}

// The first of these people who is still one of the studio's own (an admin or a designer), so a project is never
// assigned to someone who has left or to a client. Null when none is, which leaves the project unassigned.
async function designerFor(studioId: string, candidates: (string | null)[]): Promise<string | null> {
  const ids = [...new Set(candidates.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return null;
  const rows = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.studioId, studioId), inArray(memberships.userId, ids), inArray(memberships.role, ["studio_admin", "designer"])));
  return ids.find((id) => rows.some((r) => r.userId === id)) ?? null;
}

// The conversion itself. For an agreement, the base for the ids is the agreement. For a lead signed on paper, it
// is the lead. Returns null when the agreement or lead no longer exists.
async function convert(studioId: string, source: Source, options: { actorUserId: string | null; signer: { name: string; email: string } | null; invitePortal: boolean; depositInvoice: boolean }): Promise<Conversion | null> {
  const { agreement, lead } = source;
  if (!agreement && !lead) return null;
  const base = agreement?.id ?? lead!.id;
  const content = agreement?.content ?? null;
  const doc = agreement ? renderAgreement(agreement.content, agreement.type) : null;
  const finance = await getFinanceSettings(studioId);
  const today = todayInBrisbane();
  const createdBy = options.actorUserId ?? agreement?.createdBy ?? lead?.createdBy ?? null;
  // A new project is run by whoever sent the agreement. With no agreement sent, by whoever is starting it.
  const assignedTo = await designerFor(studioId, [agreement ? await agreementSender(studioId, agreement.id) : null, createdBy]);

  // A project that already exists: written for an existing project, or a lead already started.
  const existingId = agreement?.projectId ?? lead?.projectId ?? null;
  const existing = existingId ? await getProject(studioId, existingId) : null;

  const clientName = (content?.client.name || lead?.clientName || "New Client").trim();
  const email = (options.signer?.email || content?.client.email || lead?.email || "").trim().toLowerCase();
  const phone = content?.client.phone || lead?.phone || "";
  const siteAddress = content?.siteAddress || lead?.siteAddress || "";
  const roomNames = content?.rooms.length ? content.rooms : (lead?.rooms ?? []);
  const plan = projectFromAgreement({ clientName, siteAddress, rooms: roomNames, budgetCents: content?.budget.cents ?? lead?.budgetCents ?? null, notes: lead?.notes, doc });
  const ids = conversionIds(base, plan.rooms.length);

  const batch: BatchItem<"pg">[] = [];

  // The client: the project's or lead's own, one with the same email, or a new one.
  let clientId = existing?.project.clientId ?? lead?.clientId ?? (await findClientByEmail(studioId, email));
  if (!clientId) {
    clientId = ids.client;
    batch.push(
      db
        .insert(clients)
        .values({ id: clientId, studioId, name: clientName.slice(0, 120), email: email || null, phone: phone || null, address: siteAddress || null, notes: lead?.notes ? `From the enquiry:\n${lead.notes}`.slice(0, 4000) : null })
        .onConflictDoNothing(),
    );
  }

  // The project, with its rooms. An existing project keeps its own details and rooms.
  const projectId = existing?.project.id ?? ids.project;
  const projectName = existing?.project.name ?? plan.name;
  if (!existing) {
    batch.push(
      db
        .insert(projects)
        .values({ id: projectId, studioId, clientId, name: plan.name, stage: "brief", siteAddress: plan.siteAddress, brief: plan.brief, scope: plan.scope, budgetCents: plan.budgetCents, gstInclusive: plan.gstInclusive, createdBy, assignedTo })
        .onConflictDoNothing(),
    );
    if (plan.rooms.length) batch.push(db.insert(rooms).values(plan.rooms.map((r, i) => ({ id: ids.rooms[i], studioId, projectId, name: r.name, type: r.type, sortOrder: i }))).onConflictDoNothing());
  } else if (!existing.project.clientId) {
    batch.push(db.update(projects).set({ clientId, updatedAt: new Date() }).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))));
  }

  // The signed agreement, kept with the project's documents. The PDF itself is added after, see storeSignedPdf.
  if (agreement && doc) {
    batch.push(
      db
        .insert(documents)
        .values({ id: ids.document, studioId, projectId, kind: "proposal", filename: `Signed Interior Design Agreement, Version ${agreement.version}.pdf`, contentType: "application/pdf", textContent: agreementPlainText(doc), status: "stored", createdBy })
        .onConflictDoNothing(),
    );
  }

  // The client portal, for the person who signed.
  let portal: Conversion["portal"] = "none";
  if (options.invitePortal && email) {
    const person = { name: options.signer?.name || content?.client.attention || clientName, email };
    const planUser = await planClientUser(studioId, person, derivedId(base, "user"));
    if (planUser.ok) {
      if (planUser.newUser) batch.push(db.insert(users).values({ ...planUser.newUser, emailVerified: true }).onConflictDoNothing());
      if (planUser.needsMembership) batch.push(db.insert(memberships).values({ studioId, userId: planUser.userId, role: "client" }).onConflictDoNothing());
      batch.push(db.insert(projectMembers).values({ id: derivedId(base, "member"), studioId, projectId, userId: planUser.userId, phone: normaliseMobile(phone), invitedBy: createdBy }).onConflictDoNothing());
      portal = "invited";
    } else portal = "skipped";
  }

  // The design fee deposit, as a draft invoice for the studio to check and send.
  let invoiceId: string | null = null;
  if (options.depositInvoice && content) {
    const fee = feeBreakdown(content.fee.exGstCents, content.fee.gstRegistered, content.fee.depositBps);
    if (fee.depositCents > 0) {
      invoiceId = ids.invoice;
      const label = `Design fee deposit, ${formatPercent(content.fee.depositBps)} of ${formatMoney(fee.incGstCents)}${content.fee.gstRegistered ? " including GST" : ""}`;
      batch.push(
        db
          .insert(invoices)
          .values({ id: invoiceId, studioId, projectId, clientId, kind: "deposit", status: "draft", title: "Design Fee Deposit", issueDate: today, dueDate: addDays(today, finance.paymentTermsDays), totalCents: fee.depositCents, createdBy })
          .onConflictDoNothing(),
        db.insert(invoiceLines).values({ id: ids.invoiceLine, studioId, invoiceId, description: label, quantity: 1, unitCents: fee.depositCents, sortOrder: 0 }).onConflictDoNothing(),
      );
    }
  }

  // Link everything up.
  const now = new Date();
  if (lead) batch.push(db.update(leads).set({ status: "signed", clientId, projectId, convertedAt: sql`coalesce(${leads.convertedAt}, now())`, updatedAt: now }).where(and(eq(leads.studioId, studioId), eq(leads.id, lead.id))));
  if (agreement) {
    batch.push(
      db.update(agreements).set({ projectId, status: "signed", signedAt: sql`coalesce(${agreements.signedAt}, now())`, updatedAt: now }).where(and(eq(agreements.studioId, studioId), eq(agreements.id, agreement.id))),
      db.update(signatureRequests).set({ projectId }).where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, agreement.id))),
    );
  }

  const created = !existing && !(await getProject(studioId, projectId));
  await db.batch(batch as [BatchItem<"pg">, ...BatchItem<"pg">[]]);

  if (created) await audit({ studioId, userId: options.actorUserId, action: "project.created", targetType: "project", targetId: projectId, meta: { via: agreement ? "signed_agreement" : "lead" } });
  if (lead && !lead.projectId) await audit({ studioId, userId: options.actorUserId, action: "lead.converted", targetType: "lead", targetId: lead.id, meta: { projectId, projectName, automatic: !options.actorUserId } });
  // The signed proposal becomes a schedule: phases and the Installation and Target Completion milestones. A new
  // project starts the day it is signed. Safe to repeat, and a problem here never undoes the conversion.
  try {
    await ensureProjectSchedule(studioId, projectId, { userId: options.actorUserId, fillDates: created });
  } catch (error) {
    console.error("Planning the converted project failed", safeError(error));
  }
  return { projectId, projectName, clientId, created, portal, portalEmail: portal === "invited" ? email : null, invoiceId, documentId: ids.document };
}

// After a client signs an agreement from the emailed link: everything happens straight away.
export async function convertSignedAgreement(studioId: string, agreementId: string, signer: { name: string; email: string }): Promise<Conversion | null> {
  const agreement = await getAgreement(studioId, agreementId);
  if (!agreement) return null;
  const lead = agreement.leadId ? await getLead(studioId, agreement.leadId) : null;
  return convert(studioId, { agreement, lead }, { actorUserId: null, signer, invitePortal: true, depositInvoice: agreement.content.depositInvoice });
}

// A designer starting the project for a signed lead by hand, such as one signed on paper. Uses the lead's newest
// signed agreement when there is one.
export async function convertLead(studioId: string, lead: Lead, agreement: Agreement | null, options: { actorUserId: string; invitePortal: boolean; depositInvoice: boolean }): Promise<Conversion | null> {
  const signer = agreement?.content.client.email || lead.email ? { name: lead.contactName || lead.clientName, email: (agreement?.content.client.email || lead.email || "").toLowerCase() } : null;
  return convert(studioId, { agreement, lead }, { actorUserId: options.actorUserId, signer, invitePortal: options.invitePortal, depositInvoice: options.depositInvoice && Boolean(agreement) });
}
