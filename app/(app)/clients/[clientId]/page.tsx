import { and, desc, eq, inArray, max, notInArray } from "drizzle-orm";
import { ArrowUpRight, CircleAlert, FileText, Handshake, Mail, MapPin, Pencil, Phone, PhoneCall, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClientForm } from "@/components/clients/client-form";
import { CopyIcon } from "@/components/clients/client-panel";
import { DetailCard, iconButton, smallButton, smallPrimaryButton, StageText } from "@/components/clients/detail-card";
import { MessagingPanel } from "@/components/clients/messaging-panel";
import { PortalAccessList, type PortalPerson } from "@/components/clients/portal-access";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { HelpLink } from "@/components/shell/page-header";
import { Pill } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { loadClientActivity } from "@/lib/clients/overview";
import { owedBy } from "@/lib/clients/summary";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { invoices, projectMembers, sessions, users } from "@/lib/db/schema";
import { brisbaneDate } from "@/lib/finance/periods";
import { formatDate, formatTimestamp } from "@/lib/format";
import { leadStatusAccent, leadStatusLabels, proposalState, proposalStateDetail, proposalStateLabels, proposalStateTones } from "@/lib/leads/pipeline";
import { leadsForClient } from "@/lib/leads/queries";
import { formatMoney } from "@/lib/pricing/money";
import { installingIds } from "@/lib/projects/installation";
import { projectCovers } from "@/lib/projects/covers";
import { findClient, recordTitle } from "@/lib/metadata/records";
import { listProjects } from "@/lib/projects/queries";
import { latestRequestByAgreement, listAgreements, requestsForAgreements } from "@/lib/proposals/queries";
import { proposalTypeLabels } from "@/lib/proposals/types";
import { relativeTime } from "@/lib/team/rules";
import { cn } from "@/lib/utils";
import { formatAuPhone, telHref } from "@/lib/validation/common";
import { todayInBrisbane } from "@/lib/xero/drafts";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ clientId: string }> }): Promise<Metadata> {
  return recordTitle("projects.manage", (await params).clientId, findClient, (client) => client.name, "Client");
}

export default async function ClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const ctx = await requirePermission("projects.manage");
  const { clientId } = await params;
  const client = z.uuid().safeParse(clientId).success ? await findClient(ctx.studio.id, clientId) : null;
  if (!client) notFound();
  const showMoney = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const projects = (await listProjects(ctx.studio.id)).filter((p) => p.project.clientId === client.id);
  const ids = projects.map((p) => p.project.id);

  const [covers, billed, members, leads, projectAgreements, activity] = await Promise.all([
    projectCovers(ctx.studio.id, ids),
    ids.length
      ? db
          .select({ projectId: invoices.projectId, totalCents: invoices.totalCents, paidCents: invoices.amountPaidCents, dueDate: invoices.dueDate })
          .from(invoices)
          .where(and(eq(invoices.studioId, ctx.studio.id), inArray(invoices.projectId, ids), notInArray(invoices.status, ["draft", "voided"])))
      : [],
    ids.length
      ? db
          .select({ userId: users.id, name: users.name, email: users.email, projectId: projectMembers.projectId, invitedAt: projectMembers.createdAt, lastSeen: max(sessions.updatedAt) })
          .from(projectMembers)
          .innerJoin(users, eq(projectMembers.userId, users.id))
          .leftJoin(sessions, eq(sessions.userId, users.id))
          .where(and(eq(projectMembers.studioId, ctx.studio.id), inArray(projectMembers.projectId, ids)))
          .groupBy(users.id, users.name, users.email, projectMembers.projectId, projectMembers.createdAt)
          .orderBy(desc(max(sessions.updatedAt)))
      : [],
    leadsForClient(ctx.studio.id, client),
    listAgreements(ctx.studio.id, { projectIds: ids }),
    loadClientActivity(ctx.studio.id, client.id, ids, { canSeeMoney: showMoney, limit: 6 }),
  ]);

  // Proposals written on the client's projects, with where each is up to.
  const agreementRequests = latestRequestByAgreement(await requestsForAgreements(ctx.studio.id, projectAgreements.map((a) => a.id)));
  const now = new Date();
  const projectName = new Map(projects.map((p) => [p.project.id, p.project.name]));
  const proposalRows = [
    ...leads.map(({ lead, status, agreement, request, proposal }) => ({
      key: `lead-${lead.id}`,
      href: agreement ? `/proposals/${agreement.id}` : `/leads/${lead.id}`,
      title: agreement ? `${proposalTypeLabels[agreement.type]}, Version ${agreement.version}` : `Lead: ${lead.clientName}`,
      detail: agreement && proposal ? proposalStateDetail(proposal, request) : `Lead ${leadStatusLabels[status].toLowerCase()}, added ${formatTimestamp(lead.createdAt)}`,
      context: lead.siteAddress ?? lead.clientName,
      pill: proposal ? { label: proposalStateLabels[proposal], tone: proposalStateTones[proposal] } : { label: leadStatusLabels[status], tone: leadStatusAccent[status] },
      icon: agreement ? FileText : Handshake,
      leadHref: `/leads/${lead.id}` as string | null,
      open: proposal ? ["draft", "sent", "viewed", "expired"].includes(proposal) : status !== "signed" && status !== "lost",
    })),
    ...projectAgreements
      .filter((a) => !leads.some((l) => l.agreement?.id === a.id))
      .map((a) => {
        const request = agreementRequests.get(a.id) ?? null;
        const state = proposalState(a.status, request, now);
        return {
          key: `agreement-${a.id}`,
          href: `/proposals/${a.id}`,
          title: `${proposalTypeLabels[a.type]}, Version ${a.version}`,
          detail: proposalStateDetail(state, request),
          context: a.projectId ? (projectName.get(a.projectId) ?? "") : "",
          pill: { label: proposalStateLabels[state], tone: proposalStateTones[state] },
          icon: FileText,
          leadHref: null as string | null,
          open: ["draft", "sent", "viewed", "expired"].includes(state),
        };
      }),
  ];

  // Everyone with portal access, with the projects each can see and when they last signed in.
  const byPerson = new Map<string, PortalPerson & { lastSeen: Date | null; invitedAt: Date }>();
  for (const m of members) {
    const existing = byPerson.get(m.userId);
    const project = { id: m.projectId, name: projectName.get(m.projectId) ?? "A project" };
    if (existing) {
      if (!existing.projects.some((p) => p.id === project.id)) existing.projects.push(project);
      if (m.invitedAt < existing.invitedAt) existing.invitedAt = m.invitedAt;
    } else byPerson.set(m.userId, { userId: m.userId, name: m.name, email: m.email, projects: [project], status: "", signedIn: Boolean(m.lastSeen), lastSeen: m.lastSeen, invitedAt: m.invitedAt });
  }
  const people: PortalPerson[] = [...byPerson.values()].map(({ lastSeen, invitedAt, ...p }) => ({
    ...p,
    status: lastSeen ? `Last signed in ${formatTimestamp(lastSeen)}` : `Invited ${formatTimestamp(invitedAt)}, not signed in yet`,
  }));

  const active = projects.filter((p) => p.project.stage !== "complete").length;
  const arrived = await installingIds(ctx.studio.id, projects.map((p) => p.project));
  const budget = projects.reduce((sum, p) => sum + (p.project.budgetCents ?? 0), 0);
  const money = owedBy(billed, todayInBrisbane());
  const openProposals = proposalRows.filter((r) => r.open).length;
  const initials = client.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !["and", "&"].includes(w.toLowerCase()))
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const latest = projects[0]?.project ?? null;
  const projectCount = projects.length === 1 ? "1 project" : `${projects.length} projects`;

  const tiles: { label: string; value: string; sub?: string; warn?: boolean }[] = [
    { label: "Projects", value: String(projects.length), sub: active ? `${active} active` : projects.length ? "None active" : "None yet" },
    { label: "Total Value", value: budget ? formatMoney(budget) : "Not Set", sub: "Project budgets added up" },
    ...(showMoney
      ? [
          { label: "Invoiced", value: formatMoney(money.invoicedCents), sub: `${formatMoney(money.paidCents)} paid` },
          { label: "Owed", value: formatMoney(money.owedCents), sub: money.overdueCents > 0 ? `${formatMoney(money.overdueCents)} overdue` : money.owedCents ? "Nothing overdue" : "All paid", warn: money.overdueCents > 0 },
        ]
      : [
          { label: "Proposals", value: String(proposalRows.length), sub: openProposals ? `${openProposals} open` : "None open" },
          { label: "Portal Access", value: String(people.length), sub: people.length === 1 ? "person" : "people" },
        ]),
  ];

  return (
    <>
      <Breadcrumbs items={[{ label: "Clients", href: "/clients" }, { label: client.name }]} />

      <header className="rise mt-5 flex flex-wrap items-start justify-between gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06] sm:p-5">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-plum/12 font-heading text-xl text-plum">
            {initials || client.name.slice(0, 1)}
          </span>
          <div className="min-w-0">
            <h1 className="text-3xl leading-tight">{client.name}</h1>
            <ul aria-label="Contact" className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {client.phone ? (
                <li className="flex min-w-0 items-center gap-1.5">
                  <Phone aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                  <span className="truncate">{formatAuPhone(client.phone)}</span>
                  <CopyIcon value={formatAuPhone(client.phone)} label="phone number" />
                  <a href={telHref(client.phone)} aria-label={`Call ${client.name}`} title={`Call ${client.name}`} className={cn(iconButton, "-ml-1.5")}>
                    <PhoneCall aria-hidden className="size-4" strokeWidth={1.7} />
                  </a>
                </li>
              ) : null}
              {client.email ? (
                <li className="flex min-w-0 items-center gap-1.5">
                  <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                  <span className="truncate">{client.email}</span>
                  <CopyIcon value={client.email} label="email address" />
                  <a href={`mailto:${client.email}`} aria-label={`Email ${client.name}`} title={`Email ${client.name}`} className={cn(iconButton, "-ml-1.5")}>
                    <Send aria-hidden className="size-4" strokeWidth={1.7} />
                  </a>
                </li>
              ) : (
                <li className="flex items-center gap-1.5 font-medium text-clay">
                  <CircleAlert aria-hidden className="size-4" strokeWidth={1.8} />
                  No Email
                </li>
              )}
              {client.address ? (
                <li className="flex min-w-0 items-center gap-1.5">
                  <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                  <span className="truncate">{client.address}</span>
                  <CopyIcon value={client.address} label="address" />
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(client.address)}`} target="_blank" rel="noreferrer noopener" aria-label="Open in Google Maps" title="Open in Google Maps" className={cn(iconButton, "-ml-1.5")}>
                    <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.7} />
                  </a>
                </li>
              ) : null}
            </ul>
            <p className="mt-1 text-[13px] text-muted-foreground">Client since {formatDate(client.createdAt.toISOString().slice(0, 10))}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="#details" className={smallButton()}>
            <Pencil aria-hidden strokeWidth={1.8} />
            Edit
          </a>
          <Link href={`/projects/new?client=${client.id}`} className={smallPrimaryButton()}>
            New Project
          </Link>
          <HelpLink route="/clients/[clientId]" />
        </div>
      </header>

      <dl className="rise mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/[0.06]">
            <dt className="text-[13px] text-muted-foreground">{t.label}</dt>
            <dd className={cn("mt-0.5 flex items-center gap-1.5 truncate text-xl font-medium tabular-nums lining-nums", t.warn && "text-clay")}>
              {t.warn ? <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.8} /> : null}
              {t.value}
            </dd>
            {t.sub ? <dd className={cn("truncate text-[13px] text-muted-foreground", t.warn && "text-clay")}>{t.sub}</dd> : null}
          </div>
        ))}
      </dl>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <DetailCard className="rise" title="Projects" intro={projects.length ? `${projectCount}${active ? `, ${active} active` : ""}` : undefined}>
            {projects.length ? (
              <ul className="-mx-2 grid grid-cols-1 gap-0.5">
                {projects.map(({ project }) => {
                  const cover = covers.get(project.id)?.cover ?? null;
                  const rooms = covers.get(project.id)?.rooms ?? 0;
                  return (
                    <li key={project.id} className="min-w-0">
                      <Link href={`/projects/${project.id}`} className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                          {cover ? (
                            // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                            <img src={cover} alt="" className="size-full object-cover" />
                          ) : (
                            <span className="font-heading text-xl italic text-foreground/30">{project.name.slice(0, 1)}</span>
                          )}
                        </span>
                        <span className="grid min-w-0 flex-1">
                          <span className="truncate font-medium" title={project.name}>
                            {project.name}
                          </span>
                          <span className="flex min-w-0 items-center gap-2 text-[13px]">
                            <StageText stage={project.stage} arrived={arrived.has(project.id)} />
                            <span className="truncate text-muted-foreground">{rooms === 1 ? "1 room" : `${rooms} rooms`}</span>
                          </span>
                        </span>
                        <span className="grid shrink-0 justify-items-end">
                          <span className={cn("tabular-nums lining-nums", project.budgetCents == null && "text-muted-foreground")}>{project.budgetCents != null ? formatMoney(project.budgetCents) : "No Budget"}</span>
                          <span className="text-[13px] text-muted-foreground">Updated {formatDate(brisbaneDate(project.updatedAt))}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="text-muted-foreground">No projects yet</p>
                <Link href={`/projects/new?client=${client.id}`} className={smallButton()}>
                  New Project
                </Link>
              </div>
            )}
          </DetailCard>

          <DetailCard className="rise" id="proposals" title="Leads and Proposals" intro="Enquiries and agreements for this client, signed or not.">
            {proposalRows.length ? (
              <ul aria-label="Leads and proposals" className="grid grid-cols-1 divide-y divide-border/60">
                {proposalRows.map((r) => {
                  const detail = [r.context, r.detail].filter(Boolean).join(". ");
                  return (
                    <li key={r.key} className="flex min-w-0 items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-brand ring-1 ring-foreground/[0.06]">
                        <r.icon className="size-4" strokeWidth={1.7} />
                      </span>
                      <Link href={r.href} className="group grid min-w-0 flex-1">
                        <span className="truncate font-medium underline-offset-4 group-hover:underline">{r.title}</span>
                        <span className="truncate text-[13px] text-muted-foreground" title={detail}>
                          {detail}
                        </span>
                      </Link>
                      <span className="flex shrink-0 items-center gap-2">
                        <Pill tone={r.pill.tone}>{r.pill.label}</Pill>
                        {r.leadHref && r.href !== r.leadHref ? (
                          <Link href={r.leadHref} className={smallButton()}>
                            Open Lead
                          </Link>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="text-muted-foreground">No leads or proposals yet</p>
                <Link href="/leads/new" className={smallButton()}>
                  New Lead
                </Link>
              </div>
            )}
          </DetailCard>

          <DetailCard className="rise" id="details" title="Details" intro="Name, contact details and private notes.">
            <ClientForm clientId={client.id} initial={{ name: client.name, email: client.email ?? "", phone: client.phone ?? "", address: client.address ?? "", notes: client.notes ?? "" }} />
          </DetailCard>
        </div>

        <div className="grid min-w-0 gap-4">
          <DetailCard className="rise" id="portal" title="Portal Access" intro="Who can sign in. Given on each project's Portal page.">
            <PortalAccessList people={people} projects={projects.map((p) => ({ id: p.project.id, name: p.project.name }))} />
          </DetailCard>
          <MessagingPanel studioId={ctx.studio.id} clientId={client.id} />
          <DetailCard
            className="rise"
            title="Recent Activity"
            action={
              activity.length && latest ? (
                <Link href={`/projects/${latest.id}/activity`} title={`All activity on ${latest.name}`} className={smallButton()}>
                  Show All
                </Link>
              ) : null
            }
          >
            {activity.length ? (
              <ul className="grid grid-cols-1 divide-y divide-border/60">
                {activity.map((a) => (
                  <li key={a.id} className="flex min-w-0 items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0 flex-1 truncate" title={a.text}>
                      {a.text}
                    </span>
                    <time dateTime={a.at} className="shrink-0 whitespace-nowrap text-[13px] text-muted-foreground">
                      {relativeTime(new Date(a.at)).replace(/^./, (x) => x.toUpperCase())}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing recorded yet</p>
            )}
          </DetailCard>
        </div>
      </div>
    </>
  );
}
