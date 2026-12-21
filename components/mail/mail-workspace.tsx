import { ArrowLeft, FileText, Mail, Paperclip, PenLine, UserPlus } from "lucide-react";
import Link from "next/link";
import type { StudioContext } from "@/lib/auth/session";
import { EmptyState, Pill } from "@/components/ui/panel";
import { formatDateTime, formatFileSize } from "@/lib/format";
import { whenLabel } from "@/lib/inbox/group";
import type { EmailLeadOffer } from "@/lib/leads/email-lead";
import { emailLeadOfferFor } from "@/lib/leads/email-intake";
import { baseSubject } from "@/lib/mail/codes";
import type { ComposeInitial, ComposeKit } from "@/lib/mail/compose-types";
import { deliveryLabels, deliveryTone, intentLabels, isMailKind, isMailView, kindAccents, kindLabels, mailViews, statusLabels, type DeliveryStatus, type MailIntent, type MailView } from "@/lib/mail/labels";
import { contactDirectory, getThread, listProjectChoices, listSignatures, listTeam, listTemplates, listThreads, viewCounts, type ThreadDetail, type ThreadRow } from "@/lib/mail/queries";
import { hasRemoteImages } from "@/lib/mail/sanitize";
import { renderSignature } from "@/lib/mail/signature";
import { cn } from "@/lib/utils";
import { Composer } from "./composer";
import { EmailFrame } from "./email-frame";
import { MailFilters } from "./mail-filters";
import { ProjectCode } from "./project-code";
import { DraftEditor, NoteForm, ReadMarker, SortingCard, SuggestedActions, ThreadToolbar } from "./thread-controls";

export type MailParams = { view?: string; project?: string; kind?: string; mine?: string; q?: string; thread?: string; compose?: string; to?: string };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The mail screen, for the whole studio or one project: views down the side, the list of conversations, and the
 * open conversation. On a phone the list and the conversation take turns.
 */
export async function MailWorkspace({ ctx, basePath, params, fixedProjectId, newEmailTo }: { ctx: StudioContext; basePath: string; params: MailParams; fixedProjectId?: string; newEmailTo?: string }) {
  const view: MailView = isMailView(params.view) ? params.view : "needs_reply";
  const projectId = fixedProjectId ?? (params.project && uuid.test(params.project) ? params.project : null);
  const kind = isMailKind(params.kind) ? params.kind : null;
  const mine = params.mine === "1";
  const q = params.q?.slice(0, 100) ?? null;
  const threadId = params.thread && uuid.test(params.thread) ? params.thread : null;
  const composing = params.compose === "new";
  const filters = { projectId, kind, mine, q };

  const [threads, counts, thread, kit, team] = await Promise.all([
    listThreads(ctx.studio.id, ctx.user.id, { view, ...filters }),
    viewCounts(ctx.studio.id, ctx.user.id, filters),
    threadId ? getThread(ctx.studio.id, threadId) : null,
    composeKit(ctx),
    listTeam(ctx.studio.id),
  ]);
  const open = thread && (!fixedProjectId || thread.thread.projectId === fixedProjectId) ? thread : null;
  // Mail from someone new, not on a project, can become a lead. On a project's own Email page it never can.
  const leadOffer = open && !fixedProjectId ? await emailLeadOfferFor(ctx.studio.id, open) : null;

  const href = (changes: Partial<MailParams>) => {
    const next = new URLSearchParams();
    const merged: MailParams = { view, project: fixedProjectId ? undefined : (projectId ?? undefined), kind: kind ?? undefined, mine: mine ? "1" : undefined, q: q ?? undefined, ...changes };
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    const s = next.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const reading = Boolean(open || composing);
  const activeView = mailViews.find((v) => v.key === view)!;

  return (
    <div className="grid gap-5">
      <div className={cn("rise flex flex-wrap items-center gap-3", reading && "max-lg:hidden")}>
        <Link href={href({ compose: "new", thread: undefined, to: newEmailTo })} className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground pointer-fine:h-10">
          <PenLine aria-hidden className="size-4" strokeWidth={1.8} />
          New Email
        </Link>
        <div className="min-w-0 flex-1">
          <MailFilters projects={kit.projects} fixedProject={Boolean(fixedProjectId)} />
        </div>
      </div>

      {/* Views as a row of choices below the widest screens, and down the side on them. */}
      <nav aria-label="Mail views" className={cn("rise -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 xl:hidden", reading && "max-lg:hidden")}>
        {mailViews.map((v) => (
          <Link key={v.key} href={href({ view: v.key })} aria-current={v.key === view ? "page" : undefined} className={cn("inline-flex h-10 shrink-0 items-center gap-2 rounded-md px-4 text-sm ring-1 ring-foreground/10 pointer-coarse:h-11", v.key === view ? "bg-foreground text-background" : "bg-card hover:ring-foreground/25")}>
            {v.label}
            <span className={cn("text-xs tabular-nums", v.key === view ? "text-background/70" : "text-muted-foreground")}>{counts[v.key]}</span>
          </Link>
        ))}
      </nav>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] xl:grid-cols-[12.5rem_minmax(0,20rem)_minmax(0,1fr)]">
        <nav aria-label="Mail views" className="rise hidden rounded-2xl bg-card p-2 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] xl:sticky xl:top-6 xl:block">
          {mailViews.map((v) => (
            <Link key={v.key} href={href({ view: v.key })} aria-current={v.key === view ? "page" : undefined} className={cn("flex h-10 items-center justify-between gap-3 rounded-md px-3 text-[14px] transition-colors", v.key === view ? "bg-foreground text-background" : "text-foreground/80 hover:bg-muted")}>
              {v.label}
              <span className={cn("text-xs tabular-nums", v.key === view ? "text-background/70" : "text-muted-foreground")}>{counts[v.key]}</span>
            </Link>
          ))}
        </nav>

        <section aria-label={`${activeView.label} conversations`} data-guide={fixedProjectId ? "projectmail.list" : "mail.list"} className={cn("rise min-w-0 overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]", reading && "max-lg:hidden")}>
          <header className="flex items-baseline justify-between gap-3 border-b border-border/60 px-4 py-3">
            <h2 className="font-heading text-[1.3rem] leading-none">{activeView.label}</h2>
            <span className="text-xs text-muted-foreground">{threads.length === 1 ? "1 conversation" : `${threads.length} conversations`}</span>
          </header>
          {threads.length ? (
            <ul aria-label="Conversations" className="divide-y divide-border/60">
              {threads.map((t) => (
                <li key={t.id}>
                  <ThreadListRow thread={t} href={href({ thread: t.id })} active={t.id === open?.thread.id} showProject={!fixedProjectId} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-8 text-sm text-muted-foreground">{q ? "Nothing matches that search." : activeView.empty}</div>
          )}
        </section>

        <section aria-label="Reading pane" className={cn("min-w-0", !reading && "max-lg:hidden")}>
          {reading ? (
            <Link href={href({ thread: undefined, compose: undefined })} className="mb-3 inline-flex h-11 items-center gap-2 text-sm text-muted-foreground lg:hidden">
              <ArrowLeft aria-hidden className="size-4" />
              Back to {activeView.label}
            </Link>
          ) : null}
          {composing ? (
            <div className="rise grid gap-3">
              <h2 className={cn("font-heading leading-tight", fixedProjectId ? "text-[1.25rem]" : "text-[1.75rem]")}>New Email</h2>
              <Composer kit={kit} initial={{ threadId: null, draftId: null, projectId, kind: null, to: params.to ?? "", cc: "", bcc: "", subject: "", body: "", signature: null }} />
            </div>
          ) : open ? (
            <ThreadView detail={open} ctx={ctx} kit={kit} team={team} basePath={basePath} leadOffer={leadOffer} />
          ) : (
            <EmptyState icon={Mail} title="Choose a Conversation" className="rise">
              Pick an email from the list to read it, reply, file it to a project or approve a draft.
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}

function ThreadListRow({ thread: t, href, active, showProject }: { thread: ThreadRow; href: string; active: boolean; showProject: boolean }) {
  const initials = t.assignedName
    ?.split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <Link href={href} aria-current={active ? "true" : undefined} className={cn("grid gap-1 px-4 py-3.5 transition-colors", active ? "bg-muted" : "hover:bg-muted/50")}>
      <span className="flex items-baseline justify-between gap-3">
        <span className={cn("truncate text-[14.5px]", t.unread ? "font-semibold" : "font-medium text-foreground/85")}>
          {t.unread ? <span className="sr-only">Unread. </span> : null}
          {t.sender}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">{whenLabel(t.lastMessageAt.toISOString(), new Date())}</span>
      </span>
      <span className={cn("truncate text-sm", t.unread ? "font-medium" : "text-foreground/80")}>{t.subject}</span>
      <span className="line-clamp-1 text-[13px] text-muted-foreground">{t.snippet || "No text"}</span>
      <span className="mt-1 flex flex-wrap items-center gap-1.5">
        {showProject && t.projectCode ? <ProjectCode code={t.projectCode} /> : null}
        {t.needsSorting ? <Pill tone="ochre">Needs Sorting</Pill> : null}
        <Pill tone={kindAccents[t.kind]}>{kindLabels[t.kind]}</Pill>
        {t.draftCount ? <Pill tone="plum">{t.draftCount === 1 ? "Draft" : `${t.draftCount} Drafts`}</Pill> : null}
        {t.scheduledFor ? <Pill>Scheduled</Pill> : null}
        {t.snoozedUntil ? <Pill>Snoozed</Pill> : null}
        {t.system ? <Pill>Sent Automatically</Pill> : null}
        {t.hasAttachments ? <Paperclip aria-label="Has attachments" className="size-3.5 text-muted-foreground" strokeWidth={1.8} /> : null}
        {initials ? (
          <span title={`Assigned to ${t.assignedName}`} className="ml-auto flex size-6 items-center justify-center rounded-full bg-foreground/[0.08] text-[10px] font-semibold text-foreground/75">
            <span className="sr-only">Assigned to </span>
            {initials}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** What the compose form needs: contacts, templates, signatures and projects. Loaded once per page. */
export async function composeKit(ctx: StudioContext): Promise<ComposeKit> {
  const [directory, templates, signatures, projects] = await Promise.all([contactDirectory(ctx.studio.id), listTemplates(ctx.studio.id), listSignatures(ctx.studio.id), listProjectChoices(ctx.studio.id)]);
  const own = signatures.find((s) => s.userId === ctx.user.id);
  const studio = signatures.find((s) => s.userId === null);
  const preview = (s: { name: string; title?: string | null; phone?: string | null; extra?: string | null }) => renderSignature(s, { name: ctx.studio.name }).text;
  const options = [
    { value: "", label: own ? "Your Signature" : studio ? "Studio Signature" : "Your Name and Studio", preview: preview(own ?? (studio ? { ...studio, name: ctx.user.name } : { name: ctx.user.name })) },
    ...(own && studio ? [{ value: studio.id, label: "Studio Signature", preview: preview({ ...studio, name: ctx.user.name }) }] : []),
    { value: "none", label: "No Signature", preview: "" },
  ];
  return {
    directory,
    templates: templates.map((t) => ({ id: t.id, name: t.name, category: t.category })),
    signatures: options,
    projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    uploadPrefix: `studios/${ctx.studio.id}/mail/uploads/${ctx.user.id}/`,
  };
}

function replyDrafts(detail: ThreadDetail, ctx: StudioContext, team: { email: string }[]) {
  const { thread, messages } = detail;
  const real = messages.filter((m) => m.direction !== "note" && (m.direction === "in" || ["sent", "delivered", "bounced", "complained"].includes(m.deliveryStatus ?? "")));
  const lastIn = [...real].reverse().find((m) => m.direction === "in" && m.fromAddress);
  const last = real.at(-1);
  const ours = new Set([...team.map((t) => t.email.toLowerCase()), ctx.user.email.toLowerCase()]);
  const isOurs = (e: string) => ours.has(e) || /^(orders\+|inbox@|mail\.|[a-z]{1,5}-\d{4})/.test(e);
  const sender = lastIn ? (lastIn.fromName ? `${lastIn.fromName} <${lastIn.fromAddress}>` : lastIn.fromAddress) : (last?.toAddresses ?? []).join(", ");
  const others = [...new Set([...(lastIn?.toAddresses ?? []), ...(lastIn?.ccAddresses ?? [])].filter((e) => !isOurs(e) && e !== lastIn?.fromAddress))];
  const subject = `Re: ${baseSubject(thread.subject)}`;
  const base = { threadId: thread.id, draftId: null, projectId: thread.projectId, kind: thread.kind, bcc: "", body: "", signature: null };
  const original = last ?? lastIn;
  const forwardBody = original
    ? `\n\nBegin forwarded message:\n\nFrom: ${original.fromName ? `${original.fromName} <${original.fromAddress}>` : original.fromAddress}\nDate: ${formatDateTime(original.sentAt ?? original.createdAt)}\nSubject: ${original.subject}\nTo: ${original.toAddresses.join(", ")}\n\n${original.bodyText}`
    : "";
  return {
    reply: { ...base, to: sender, cc: "", subject },
    replyAll: { ...base, to: sender, cc: others.join(", "), subject },
    forward: { ...base, to: "", cc: "", subject: `Fwd: ${baseSubject(thread.subject)}`, body: forwardBody },
  } satisfies Record<string, ComposeInitial>;
}

async function ThreadView({ detail, ctx, kit, team, basePath, leadOffer }: { detail: ThreadDetail; ctx: StudioContext; kit: ComposeKit; team: { id: string; name: string; email: string }[]; basePath: string; leadOffer: EmailLeadOffer }) {
  const { thread, project, messages } = detail;
  const shown = messages.filter((m) => !["draft", "awaiting_approval", "scheduled"].includes(m.deliveryStatus ?? ""));
  const pending = messages.filter((m) => ["draft", "awaiting_approval", "scheduled"].includes(m.deliveryStatus ?? ""));
  const latestInId = [...shown].reverse().find((m) => m.direction === "in")?.id;
  // Earlier messages fold away, leaving the last two open.
  const foldBefore = Math.max(0, shown.length - 2);
  const drafts = replyDrafts(detail, ctx, team);
  const canReply = !thread.system;
  const suggestion = detail.suggestedProject ? { ...detail.suggestedProject, reason: thread.suggestionReason } : null;

  return (
    <article aria-label={thread.subject} className="rise grid grid-cols-[minmax(0,1fr)] gap-4">
      <ReadMarker threadId={thread.id} />
      <header className="grid gap-3">
        <h2 className={cn("leading-tight", basePath.startsWith("/projects/") ? "text-[1.375rem]" : "text-[1.9rem] sm:text-[2.2rem]")}>{thread.subject}</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {project ? (
            <>
              <ProjectCode code={project.code} />
              {/* On the project's own Email page the project is already named above. */}
              {basePath.startsWith("/projects/") ? null : (
                <Link href={`/projects/${project.id}/mail`} className="font-medium underline-offset-4 hover:underline">
                  {project.name}
                </Link>
              )}
            </>
          ) : thread.needsSorting ? (
            <Pill tone="ochre">Needs Sorting</Pill>
          ) : (
            <Pill>No Project</Pill>
          )}
          <Pill tone={kindAccents[thread.kind]}>{kindLabels[thread.kind]}</Pill>
          {thread.system ? <Pill>Sent Automatically</Pill> : <Pill tone={thread.status === "needs_reply" ? "brand" : "neutral"}>{statusLabels[thread.status]}</Pill>}
          {detail.assignedName ? <span className="text-muted-foreground">Assigned to {detail.assignedName}</span> : null}
          {thread.snoozedUntil && thread.snoozedUntil > new Date() ? <span className="text-muted-foreground">Snoozed until {formatDateTime(thread.snoozedUntil)}</span> : null}
          {thread.followUpAt ? <span className="text-muted-foreground">Follow up {formatDateTime(thread.followUpAt)}</span> : null}
          {detail.request ? (
            <Link href={`/projects/${detail.request.projectId}/orders/${detail.request.id}`} className="text-muted-foreground underline underline-offset-4">
              {detail.request.kind === "order" ? `Order ${detail.request.poNumber ?? ""}`.trim() : "Stock Check"}, {detail.request.supplierName}
            </Link>
          ) : null}
        </div>
        {thread.summary ? (
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm leading-relaxed text-foreground/80">
            <span className="mr-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Summary</span>
            {thread.summary}
          </p>
        ) : null}
      </header>

      {leadOffer ? <EmailLeadCard offer={leadOffer} /> : null}

      {thread.needsSorting ? <SortingCard threadId={thread.id} suggestion={suggestion} projects={kit.projects} /> : null}

      <ThreadToolbar threadId={thread.id} kit={kit} drafts={drafts} status={thread.status} assignedTo={thread.assignedTo} projectId={thread.projectId} team={team} canReply={canReply} />

      <ol aria-label="Messages" className="grid gap-3">
        {shown.map((m, i) => (
          <li key={m.id}>
            {i < foldBefore ? (
              <details className="group rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
                  <span className="shrink-0 font-medium">{m.direction === "note" ? "Internal Note" : (m.fromName ?? m.fromAddress)}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{m.bodyText.replace(/\s+/g, " ").slice(0, 140)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(m.sentAt ?? m.createdAt)}</span>
                </summary>
                <div className="border-t border-border/60 px-4 pb-4 pt-3">
                  <MessageBody message={m} flags={detail.flags} latestIn={false} />
                </div>
              </details>
            ) : (
              <MessageCard message={m} flags={detail.flags} latestIn={m.id === latestInId} />
            )}
          </li>
        ))}
      </ol>

      {pending.map((m) =>
        m.deliveryStatus === "scheduled" ? (
          <DraftEditor
            key={m.id}
            kit={kit}
            label={
              <>
                <Pill>Scheduled</Pill> Sends {m.scheduledFor ? formatDateTime(m.scheduledFor) : "soon"}
              </>
            }
            initial={{ threadId: thread.id, draftId: m.id, projectId: thread.projectId, kind: thread.kind, to: m.toAddresses.join(", "), cc: m.ccAddresses.join(", "), bcc: m.bccAddresses.join(", "), subject: m.subject, body: m.bodyText, signature: m.signature }}
          />
        ) : (
          <DraftEditor
            key={m.id}
            kit={kit}
            label={m.aiDrafted ? <Pill tone="plum">Drafted Reply Awaiting Approval</Pill> : <Pill>Draft</Pill>}
            initial={{ threadId: thread.id, draftId: m.id, projectId: thread.projectId, kind: thread.kind, to: m.toAddresses.join(", "), cc: m.ccAddresses.join(", "), bcc: m.bccAddresses.join(", "), subject: m.subject, body: m.bodyText, signature: m.signature, aiDrafted: m.aiDrafted }}
          />
        ),
      )}

      {!thread.system ? (
        <div className="rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
          <NoteForm threadId={thread.id} />
        </div>
      ) : null}
    </article>
  );
}

// Make a Lead for an email from someone new, or Open Lead when the sender already has one.
function EmailLeadCard({ offer }: { offer: NonNullable<EmailLeadOffer> }) {
  const button = "inline-flex h-10 shrink-0 items-center gap-2 rounded-md px-4 text-sm font-medium pointer-coarse:h-11";
  return (
    <section aria-label="Lead" data-guide="mail.lead" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/[0.07]">
      <p className="min-w-0 flex-1 text-sm">
        {offer.action === "make" ? (
          <>
            <span className="font-medium">{offer.sender} is new to the studio.</span> <span className="text-muted-foreground">Make a lead from this email. The details are filled in for you.</span>
          </>
        ) : offer.madeHere ? (
          <>
            <span className="font-medium">A lead was made from this email:</span> <span className="text-muted-foreground">{offer.leadName}.</span>
          </>
        ) : (
          <>
            <span className="font-medium">The sender already has a lead:</span> <span className="text-muted-foreground">{offer.leadName}.</span>
          </>
        )}
      </p>
      {offer.action === "make" ? (
        <Link href={`/leads/new?email=${offer.messageId}`} className={cn(button, "bg-primary text-primary-foreground hover:bg-primary/90")}>
          <UserPlus aria-hidden className="size-4" strokeWidth={1.8} />
          Make a Lead
        </Link>
      ) : (
        <Link href={`/leads/${offer.leadId}`} className={cn(button, "ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35")}>
          Open Lead
        </Link>
      )}
    </section>
  );
}

type MessageRow = ThreadDetail["messages"][number];

function MessageCard({ message: m, flags, latestIn }: { message: MessageRow; flags: ThreadDetail["flags"]; latestIn: boolean }) {
  const note = m.direction === "note";
  return (
    <div className={cn("rounded-2xl p-4 sm:p-5", note ? "border border-dashed border-ochre/40 bg-ochre/[0.06]" : "bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]")}>
      <MessageBody message={m} flags={flags} latestIn={latestIn} />
    </div>
  );
}

function MessageBody({ message: m, flags, latestIn }: { message: MessageRow; flags: ThreadDetail["flags"]; latestIn: boolean }) {
  if (m.direction === "note") {
    return (
      <div className="grid gap-2">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone="ochre">Internal Note</Pill>
          <span className="font-medium">{m.senderName ?? m.fromName}</span>
          <span className="text-xs text-muted-foreground">{formatDateTime(m.sentAt ?? m.createdAt)}</span>
        </p>
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{m.bodyText}</p>
      </div>
    );
  }
  const status = m.deliveryStatus as DeliveryStatus | null;
  const flagged = [m.fromAddress, ...m.toAddresses].map((e) => e.toLowerCase()).filter((e) => flags[e]);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 text-sm">
          <p className="font-medium">
            {m.direction === "in" ? (m.fromName ? `${m.fromName} ` : "") : `${m.fromName ?? "The studio"} `}
            {m.fromAddress ? <span className="font-normal text-muted-foreground">&lt;{m.fromAddress}&gt;</span> : null}
          </p>
          {m.toAddresses.length ? <p className="break-words text-muted-foreground">To {m.toAddresses.join(", ")}</p> : null}
          {m.ccAddresses.length ? <p className="break-words text-muted-foreground">Cc {m.ccAddresses.join(", ")}</p> : null}
          {m.bccAddresses.length ? <p className="break-words text-muted-foreground">Bcc {m.bccAddresses.join(", ")}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {m.source === "platform" ? <Pill>Sent by Studio Anju</Pill> : null}
          {m.source === "logged" ? <Pill>Logged From Your Mailbox</Pill> : null}
          {m.source === "pasted" ? <Pill>Recorded by Hand</Pill> : null}
          {m.aiDrafted && m.approvedAt ? <Pill tone="plum">Drafted Reply, Approved</Pill> : null}
          {m.direction === "out" && status ? <Pill tone={deliveryTone[status]}>{deliveryLabels[status]}</Pill> : null}
          {m.intent && m.direction === "in" ? <Pill tone="slate">{intentLabels[m.intent as MailIntent] ?? "General"}</Pill> : null}
          <span>{formatDateTime(m.sentAt ?? m.createdAt)}</span>
        </div>
      </div>
      {m.deliveryDetail && status && ["bounced", "complained", "failed"].includes(status) ? <p className="text-sm font-medium text-destructive">{m.deliveryDetail}</p> : null}
      {m.direction === "in" && m.deliveryDetail ? <p className="rounded-xl bg-ochre/[0.08] px-3 py-2 text-sm font-medium text-foreground ring-1 ring-ochre/30">{m.deliveryDetail}</p> : null}
      {flagged.length ? <p className="text-sm text-destructive">{flagged.map((e) => `${e}: ${flags[e].status === "complained" ? "marked an email as spam" : "mail bounced"}`).join(". ")}.</p> : null}
      {m.bodyHtml && m.direction === "in" ? <EmailFrame html={m.bodyHtml} remoteImages={hasRemoteImages(m.bodyHtml)} title={`Email from ${m.fromName ?? m.fromAddress}`} /> : <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.bodyText}</p>}
      {m.attachments.length ? (
        <ul aria-label="Attachments" className="flex flex-wrap gap-2">
          {m.attachments.map((a) => (
            <li key={a.id}>
              {a.blobPath ? (
                <a href={`/api/mail/attachments/${a.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-muted px-3 py-1 text-xs font-medium hover:bg-muted/70 pointer-coarse:min-h-11">
                  <FileText aria-hidden className="size-3.5" strokeWidth={1.7} />
                  {a.filename}
                  <span className="text-muted-foreground">{formatFileSize(a.sizeBytes)}</span>
                  {a.documentId ? <span className="text-muted-foreground">, in project documents</span> : null}
                </a>
              ) : (
                <span className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-muted px-3 py-1 text-xs">
                  <FileText aria-hidden className="size-3.5" strokeWidth={1.7} />
                  {a.filename}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {latestIn && m.actions?.length ? <SuggestedActions messageId={m.id} actions={m.actions} /> : null}
    </div>
  );
}

