import { and, desc, eq, inArray, max, notInArray } from "drizzle-orm";
import { FileText, Handshake, Mail, MapPin, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClientForm } from "@/components/clients/client-form";
import { MessagingPanel } from "@/components/clients/messaging-panel";
import { PortalAccess, type PortalPerson } from "@/components/clients/portal-access";
import { ProjectCard } from "@/components/projects/project-card";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { HelpLink } from "@/components/shell/page-header";
import { EmptyState, Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { invoices, projectMembers, sessions, users } from "@/lib/db/schema";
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
import { cn } from "@/lib/utils";
import { formatAuPhone, telHref } from "@/lib/validation/common";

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

  const [covers, billed, members, leads, projectAgreements] = await Promise.all([
    projectCovers(ctx.studio.id, ids),
    ids.length
      ? db
          .select({ total: invoices.totalCents, paid: invoices.amountPaidCents })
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
  const invoiced = billed.reduce((sum, i) => sum + i.total, 0);
  const paid = billed.reduce((sum, i) => sum + i.paid, 0);
  const openProposals = proposalRows.filter((r) => r.open).length;
  const initials = client.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !["and", "&"].includes(w.toLowerCase()))
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const facts: { label: string; value: string; tone?: "warn"; href?: string }[] = [
    { label: "Projects", value: `${projects.length}${active ? `, ${active} active` : ""}` },
    { label: "Total Budget", value: budget ? formatMoney(budget) : "Not set" },
    ...(showMoney
      ? [
          { label: "Invoiced", value: formatMoney(invoiced) },
          { label: "Owing", value: formatMoney(Math.max(0, invoiced - paid)), tone: invoiced - paid > 0 ? ("warn" as const) : undefined },
        ]
      : []),
    { label: "Proposals", value: proposalRows.length ? `${proposalRows.length}${openProposals ? `, ${openProposals} open` : ""}` : "None", href: "#proposals" },
    { label: "Portal Access", value: people.length ? `${people.length} ${people.length === 1 ? "person" : "people"}` : "Not invited", href: "#portal" },
  ];

  return (
    <>
      <Breadcrumbs items={[{ label: "Clients", href: "/clients" }, { label: client.name }]} />

      <header className="rise mt-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-plum/12 font-heading text-2xl text-plum">
              {initials || client.name.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <h1 className="text-4xl leading-tight">{client.name}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {client.email ? (
                  <a href={`mailto:${client.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <Mail aria-hidden className="size-3.5" />
                    {client.email}
                  </a>
                ) : (
                  <Pill tone="warn">No Email</Pill>
                )}
                {client.phone ? (
                  <a href={telHref(client.phone)} className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <Phone aria-hidden className="size-3.5" />
                    {formatAuPhone(client.phone)}
                  </a>
                ) : null}
                {client.address ? (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(client.address)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-foreground">
                    <MapPin aria-hidden className="size-3.5" />
                    {client.address}
                  </a>
                ) : null}
                <span>Client since {formatDate(client.createdAt.toISOString().slice(0, 10))}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <Link href={`/projects/new?client=${client.id}`} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-coarse:h-11">
              New Project
            </Link>
            <HelpLink route="/clients/[clientId]" />
          </div>
        </div>
        <dl className={cn("mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/70 ring-1 ring-border/70 sm:grid-cols-3", showMoney ? "lg:grid-cols-6" : "lg:grid-cols-4")}>
          {facts.map((f) => (
            <div key={f.label} className="bg-background/60 px-4 py-3">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className={cn("mt-0.5 truncate text-[15px] font-medium", f.tone === "warn" && "text-destructive")}>
                {f.href ? (
                  <a href={f.href} className="underline-offset-4 hover:underline">
                    {f.value}
                  </a>
                ) : (
                  f.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-6">
          <section aria-label="Projects" className="rise min-w-0">
            <div className="mb-4 flex items-end justify-between gap-3">
              <h2 className="text-[1.75rem]">Projects</h2>
              {projects.length ? <span className="text-sm text-muted-foreground">{projects.length === 1 ? "1 project" : `${projects.length} projects`}</span> : null}
            </div>
            {projects.length ? (
              <ul className="grid gap-5 sm:grid-cols-2">
                {projects.map(({ project, clientName }) => (
                  <li key={project.id}>
                    <ProjectCard
                      p={{
                        id: project.id,
                        name: project.name,
                        clientName,
                        stage: project.stage,
                        arrived: arrived.has(project.id),
                        budgetCents: project.budgetCents,
                        rooms: covers.get(project.id)?.rooms ?? 0,
                        cover: covers.get(project.id)?.cover ?? null,
                        updated: formatTimestamp(project.updatedAt),
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No Projects Yet">Start a project for this client to begin the brief, rooms and budget. A lead that signs its proposal becomes a project by itself.</EmptyState>
            )}
          </section>

          <Panel className="rise" id="proposals" title="Leads and Proposals" description="Enquiries from this client and every interior design agreement written for them, signed or not." flush={proposalRows.length > 0}>
            {proposalRows.length ? (
              <PanelList label="Leads and proposals">
                {proposalRows.map((r) => (
                  <PanelRow key={r.key} className="items-start">
                    <span className="flex min-w-0 items-start gap-3">
                      <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-background text-brand ring-1 ring-foreground/[0.06]">
                        <r.icon className="size-4" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0">
                        <Link href={r.href} className="font-medium underline-offset-4 hover:underline">
                          {r.title}
                        </Link>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {[r.context, r.detail].filter(Boolean).join(". ")}
                          {r.leadHref && r.href !== r.leadHref ? (
                            <>
                              {". "}
                              <Link href={r.leadHref} className="underline underline-offset-4">
                                Open the lead
                              </Link>
                            </>
                          ) : null}
                        </span>
                      </span>
                    </span>
                    <Pill tone={r.pill.tone}>{r.pill.label}</Pill>
                  </PanelRow>
                ))}
              </PanelList>
            ) : (
              <p className="text-muted-foreground">
                No leads or proposals yet. Proposals are written from a{" "}
                <Link href="/leads" className="underline underline-offset-4">
                  lead
                </Link>{" "}
                or from a project&apos;s Proposal page.
              </p>
            )}
          </Panel>
        </div>

        <div className="grid min-w-0 gap-6 xl:sticky xl:top-6">
          <Panel
            className="rise"
            id="portal"
            title="Portal Access"
            description="Clients sign in with an emailed code to see where their project is up to, presentations to review, documents to sign, invoices and messages. They never see costs or margin."
            flush
          >
            <PortalAccess
              clientId={client.id}
              people={people}
              projects={projects.map((p) => ({ id: p.project.id, name: p.project.name }))}
              defaults={{ name: people.length ? "" : client.name, email: people.length ? "" : (client.email ?? ""), phone: "" }}
            />
          </Panel>
          <MessagingPanel studioId={ctx.studio.id} clientId={client.id} />
          <Panel className="rise" title="Details" bodyClassName="pt-4">
            <ClientForm clientId={client.id} initial={{ name: client.name, email: client.email ?? "", phone: client.phone ?? "", address: client.address ?? "", notes: client.notes ?? "" }} />
          </Panel>
        </div>
      </div>
    </>
  );
}
