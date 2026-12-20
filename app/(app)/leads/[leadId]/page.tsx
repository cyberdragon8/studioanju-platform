import { ArrowUpRight, FileText, Globe, Mail, MapPin, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { DeleteLead, LeadStageControls, StartProject, StartProposal } from "@/components/leads/lead-actions";
import { LeadForm } from "@/components/leads/lead-form";
import { AutoRefresh } from "@/components/shell/auto-refresh";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { HelpLink } from "@/components/shell/page-header";
import { DangerZone, EmptyState, Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime, formatTimestamp } from "@/lib/format";
import { emailOriginFor } from "@/lib/leads/email-intake";
import { enquiryOriginFor } from "@/lib/leads/enquiry-intake";
import { leadSourceLabel, leadStatusAccent, leadStatusLabels, proposalState, proposalStateDetail, proposalStateLabels, proposalStateTones } from "@/lib/leads/pipeline";
import { activityLine, leadActivity, leadStatusOf } from "@/lib/leads/queries";
import { startProposalHref } from "@/lib/leads/start";
import { findLead, recordTitle } from "@/lib/metadata/records";
import { formatMoney, moneyInputValue } from "@/lib/pricing/money";
import { getProject } from "@/lib/projects/queries";
import { latestRequestByAgreement, listAgreements, requestsForAgreements } from "@/lib/proposals/queries";
import { isProposalType, proposalTypeLabels } from "@/lib/proposals/types";
import { accentSoft } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { formatAuPhone, telHref } from "@/lib/validation/common";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ leadId: string }> }): Promise<Metadata> {
  return recordTitle("projects.manage", (await params).leadId, findLead, (lead) => lead.clientName, "Lead");
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !["and", "&"].includes(w.toLowerCase()))
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export default async function LeadPage({ params }: { params: Promise<{ leadId: string }> }) {
  const ctx = await requirePermission("projects.manage");
  const { leadId } = await params;
  const lead = z.uuid().safeParse(leadId).success ? await findLead(ctx.studio.id, leadId) : null;
  if (!lead) notFound();
  const status = leadStatusOf(lead);
  const proposals = await listAgreements(ctx.studio.id, { leadIds: [lead.id] });
  const [requestRows, activity, project, origin, fromEmail] = await Promise.all([
    requestsForAgreements(ctx.studio.id, proposals.map((a) => a.id)),
    leadActivity(ctx.studio.id, lead.id, proposals.map((a) => a.id)),
    lead.projectId ? getProject(ctx.studio.id, lead.projectId) : null,
    enquiryOriginFor(ctx.studio.id, lead.id),
    emailOriginFor(ctx.studio.id, lead.id),
  ]);
  const latestRequest = latestRequestByAgreement(requestRows);
  const now = new Date();
  const rows = proposals.map((a) => {
    const request = latestRequest.get(a.id) ?? null;
    const state = proposalState(a.status, request, now);
    return { agreement: a, request, state, detail: proposalStateDetail(state, request) };
  });
  const latest = rows[0] ?? null;
  const type = latest?.agreement.type ?? lead.proposalType;
  const typeLabel = isProposalType(type) ? proposalTypeLabels[type] : "Not decided";
  const canPropose = status !== "signed";
  const openForSigning = rows.some((r) => ["sent", "viewed", "expired"].includes(r.state));

  const facts: { label: string; value: string }[] = [
    { label: "Stage", value: leadStatusLabels[status] },
    { label: "Proposal Type", value: typeLabel },
    { label: "Rooms", value: lead.rooms.length ? String(lead.rooms.length) : "None yet" },
    { label: "Budget Estimate", value: lead.budgetCents ? formatMoney(lead.budgetCents) : "Not set" },
    { label: "Proposed Fee", value: latest?.agreement.content.fee.exGstCents ? `${formatMoney(latest.agreement.content.fee.exGstCents)} + GST` : "None yet" },
    { label: "Proposal", value: latest ? proposalStateLabels[latest.state] : "Not started" },
  ];
  const lines = activity.map((a) => ({ ...a, line: activityLine(a) })).filter((a) => a.line);

  return (
    <>
      <Breadcrumbs items={[{ label: "Leads", href: "/leads" }, { label: lead.clientName }]} />
      {openForSigning ? <AutoRefresh /> : null}

      <header className="rise mt-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <span aria-hidden className={cn("flex size-14 shrink-0 items-center justify-center rounded-2xl font-heading text-2xl", accentSoft[leadStatusAccent[status]])}>
              {initialsOf(lead.clientName) || lead.clientName.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-4xl leading-tight">{lead.clientName}</h1>
                <Pill tone={leadStatusAccent[status]}>{leadStatusLabels[status]}</Pill>
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {lead.contactName && lead.contactName !== lead.clientName ? <span>{lead.contactName}</span> : null}
                {lead.email ? (
                  <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <Mail aria-hidden className="size-3.5" />
                    {lead.email}
                  </a>
                ) : (
                  <Pill tone="warn">No Email</Pill>
                )}
                {lead.phone ? (
                  <a href={telHref(lead.phone)} className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <Phone aria-hidden className="size-3.5" />
                    {formatAuPhone(lead.phone)}
                  </a>
                ) : null}
                {lead.siteAddress ? (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(lead.siteAddress)}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <MapPin aria-hidden className="size-3.5" />
                    {lead.siteAddress}
                  </a>
                ) : null}
                {origin ? (
                  <span>Received {formatTimestamp(lead.createdAt)}</span>
                ) : (
                  <span>
                    {leadSourceLabel(lead.source)}, added {formatTimestamp(lead.createdAt)}
                  </span>
                )}
              </p>
              {origin ? (
                <p aria-label="Where this lead came from" className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    <Globe aria-hidden className="size-3.5" />
                    <span className="font-medium text-foreground">From the Website Enquiry Form</span>
                    {origin.pageUrl ? (
                      <>
                        on the page
                        <a href={origin.pageUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4 hover:text-foreground">
                          {origin.pageLabel}
                        </a>
                      </>
                    ) : null}
                  </span>
                  {lead.source !== "website" ? <span>Heard about the studio through {leadSourceLabel(lead.source)}</span> : null}
                  {origin.referrer ? <span>Arrived from {origin.referrer}</span> : null}
                  {origin.campaign ? <span>Campaign: {origin.campaign}</span> : null}
                  <span>{origin.marketingConsent ? "Agreed to be contacted about this enquiry, and asked for news and offers" : "Agreed to be contacted about this enquiry only. Did not ask for news and offers"}</span>
                </p>
              ) : null}
              {fromEmail ? (
                <p aria-label="Where this lead came from" className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
                  <Mail aria-hidden className="size-3.5" />
                  <span className="font-medium text-foreground">Made From an Email</span>
                  <Link href={`/inbox/email?view=all&thread=${fromEmail.threadId}`} className="underline underline-offset-4 hover:text-foreground">
                    {fromEmail.subject}
                  </Link>
                  {fromEmail.from ? <span>from {fromEmail.from}</span> : null}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            {project && (status === "signed" || !latest) ? (
              <Link href={`/projects/${project.project.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-coarse:h-11">
                Open the Project
                <ArrowUpRight data-icon="inline-end" aria-hidden className="size-4" />
              </Link>
            ) : latest ? (
              <Link href={`/proposals/${latest.agreement.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-coarse:h-11">
                Open the Proposal
              </Link>
            ) : canPropose ? (
              <Link href={startProposalHref(lead)} data-guide="leads.start" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-coarse:h-11">
                Start Proposal
              </Link>
            ) : null}
            {canPropose && latest ? (
              <Link href={`/leads/${lead.id}/proposal`} className="inline-flex h-10 items-center gap-2 rounded-md px-5 font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11">
                Open Proposal Builder
              </Link>
            ) : null}
            {!project && status !== "lost" ? (
              <Link href={`/projects/new?lead=${lead.id}`} data-guide="wizard.shortcut.lead" className="inline-flex h-10 items-center gap-2 rounded-md px-5 font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11">
                Set Up Project
              </Link>
            ) : null}
            <HelpLink route="/leads/[leadId]" />
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/70 ring-1 ring-border/70 sm:grid-cols-3 lg:grid-cols-6">
          {facts.map((f) => (
            <div key={f.label} className="bg-background/60 px-4 py-3">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="mt-0.5 truncate text-[15px] font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {project ? (
        <p role="status" className="rise mt-6 rounded-2xl bg-[var(--success)]/[0.07] px-5 py-4 leading-relaxed ring-1 ring-[var(--success)]/25 sm:px-6">
          <span className="font-semibold">{status === "signed" ? "Signed and set up." : "Set up, waiting on the proposal."}</span> {status === "signed" ? "This lead is now the project" : "The project is ready for when they sign:"}{" "}
          <Link href={`/projects/${project.project.id}`} className="underline underline-offset-4">
            {project.project.name}
          </Link>
          {project.client ? (
            <>
              {" "}
              for the client{" "}
              <Link href={`/clients/${project.client.id}`} className="underline underline-offset-4">
                {project.client.name}
              </Link>
            </>
          ) : null}
          .
        </p>
      ) : null}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-6">
          <Panel className="rise" id="proposals" title="Proposals" description="Interior design agreements written for this lead, newest first." flush={rows.length > 0}>
            {rows.length ? (
              <PanelList label="Proposals">
                {rows.map(({ agreement, state, detail }) => (
                  <PanelRow key={agreement.id} className="items-start">
                    <span className="flex min-w-0 items-start gap-3">
                      <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-background text-brand ring-1 ring-foreground/[0.06]">
                        <FileText className="size-4" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0">
                        <Link href={`/proposals/${agreement.id}`} className="font-medium underline-offset-4 hover:underline">
                          Version {agreement.version}, {proposalTypeLabels[agreement.type]}
                        </Link>
                        <span className="mt-0.5 block text-sm text-muted-foreground">{detail}</span>
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      {agreement.content.fee.exGstCents ? <span className="text-sm text-muted-foreground">{formatMoney(agreement.content.fee.exGstCents)} + GST</span> : null}
                      <Pill tone={proposalStateTones[state]}>{proposalStateLabels[state]}</Pill>
                    </span>
                  </PanelRow>
                ))}
              </PanelList>
            ) : (
              <p className="text-muted-foreground">No proposal yet. Write one below.</p>
            )}
            {canPropose && !openForSigning ? (
              <div id="write-proposal" className={cn("scroll-mt-6", rows.length ? "rounded-b-2xl border-t border-border/70 bg-background/40 px-6 py-6 sm:px-8" : "mt-5")}>
                <h3 className="mb-3 font-heading text-[1.35rem]">{rows.length ? "Write Another Version" : "Write the Proposal"}</h3>
                <StartProposal target={{ leadId: lead.id }} defaultType={isProposalType(type) ? type : null} label={rows.length ? "Write a New Version" : "Write the Proposal"} />
              </div>
            ) : openForSigning ? (
              <p className="border-t border-border/70 px-6 py-5 text-sm text-muted-foreground sm:px-8">A proposal is out for signature. Cancel that request from the proposal before writing another version.</p>
            ) : null}
          </Panel>

          <Panel className="rise" title="Notes">
            {lead.notes ? <p className="whitespace-pre-wrap leading-relaxed">{lead.notes}</p> : <p className="text-muted-foreground">No notes yet. Add them in the details.</p>}
            {lead.rooms.length ? (
              <div className="mt-5 flex flex-wrap gap-2">
                {lead.rooms.map((r) => (
                  <Pill key={r}>{r}</Pill>
                ))}
              </div>
            ) : null}
          </Panel>

          <Panel className="rise" title="Activity" flush={lines.length > 0}>
            {lines.length ? (
              <PanelList label="Activity">
                {lines.map((a) => (
                  <PanelRow key={a.id} className="py-3 text-sm">
                    <span>{a.line}</span>
                    <time dateTime={a.at.toISOString()} className="text-xs text-muted-foreground">
                      {formatDateTime(a.at)}
                    </time>
                  </PanelRow>
                ))}
              </PanelList>
            ) : (
              <EmptyState title="Nothing Yet">Changes to the lead and its proposals show here.</EmptyState>
            )}
          </Panel>
        </div>

        <div className="grid min-w-0 gap-6 xl:sticky xl:top-6">
          {status === "signed" && !project ? (
            <Panel className="rise ring-brand/30" title="Start the Project" description="Set up the client and the project from this signed lead.">
              <StartProject
                leadId={lead.id}
                contact={lead.contactName || lead.clientName}
                canInvite={Boolean(lead.email || latest?.agreement.content.client.email)}
                hasFee={Boolean(latest?.agreement.content.fee.exGstCents)}
              />
            </Panel>
          ) : null}
          <Panel className="rise" title="Stage">
            <LeadStageControls leadId={lead.id} status={status} lostReason={lead.lostReason} />
          </Panel>
          <Panel className="rise" title="Details" bodyClassName="pt-4">
            <LeadForm
              leadId={lead.id}
              compact
              initial={{
                clientName: lead.clientName,
                contactName: lead.contactName ?? "",
                email: lead.email ?? "",
                phone: lead.phone ?? "",
                siteAddress: lead.siteAddress ?? "",
                source: lead.source,
                proposalType: isProposalType(lead.proposalType) ? lead.proposalType : "",
                rooms: lead.rooms.join(", "),
                budget: moneyInputValue(lead.budgetCents),
                notes: lead.notes ?? "",
              }}
            />
          </Panel>
          {!project ? (
            <DangerZone description="Delete a lead that went nowhere. Its proposals are deleted with it.">
              <DeleteLead leadId={lead.id} name={lead.clientName} />
            </DangerZone>
          ) : null}
        </div>
      </div>
    </>
  );
}
