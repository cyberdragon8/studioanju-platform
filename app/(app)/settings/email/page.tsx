import { ArrowLeft, ArrowRight, Building2, CircleCheck, CircleDashed, Clock, Eye, FileText, Hash, Inbox, PenLine, Reply, ScrollText, Send, Settings2, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SettingsHeader, SettingsGrid, SettingsPage } from "@/components/settings/page-parts";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Explain } from "@/components/section/explain";
import { cn } from "@/lib/utils";
import { SettingsCard } from "@/components/settings/kit";
import { CopyButton, CopyValue } from "@/components/mail/copy-button";
import { CodeAllButton, DigestToggle, InboxPreview, MergeFieldList, SignatureForm, StepWithPreview, StudioMailForm, TemplateForm, TemplateRow, TestEmailButton } from "@/components/mail/settings-forms";
import { SectionTabs } from "@/components/section/section-tabs";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { formatAbn, identityLines } from "@/lib/email/footer";
import { platformIdentity, studioIdentity } from "@/lib/email/identity";
import { subscribedTo } from "@/lib/email/preferences";
import { parseMailbox, projectAddress, studioInboxAddress, threadAddress } from "@/lib/mail/address";
import { requiredRecords } from "@/lib/mail/dns";
import { listSignatures, listTemplates } from "@/lib/mail/queries";
import { addressBook, codePrefixFor, getMailSettings, senderIdentity, sharedInboundDomain } from "@/lib/mail/settings";
import { exampleCode, inboxLine, sampleSubject, setupState } from "@/lib/mail/setup";
import { chooseSignature, renderSignature } from "@/lib/mail/signature";
import { resolveTab, tabHref } from "@/lib/section/tabs";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Email Settings" };

const tabs = ["setup", "signatures", "templates", "drafting"] as const;
type Tab = (typeof tabs)[number];
const tabLabels: Record<Tab, { label: string; icon: LucideIcon }> = {
  setup: { label: "Setup", icon: Settings2 },
  signatures: { label: "Signatures", icon: PenLine },
  templates: { label: "Templates", icon: FileText },
  drafting: { label: "Drafting", icon: Sparkles },
};
// Older links to a part of this page, by its anchor name.
const legacy: Record<string, Tab> = { sender: "setup", replies: "setup", signature: "signatures", digest: "drafting" };

// Setup is a guided setup like Accounting: four steps in a bar, and one panel under it for the chosen step
// (?step=). With no step asked for, the first one still to finish is shown.
const stepKeys = ["code", "from", "replies", "test"] as const;
type StepKey = (typeof stepKeys)[number];

// How a step stands: ready (green with a tick), still to finish (clay), waiting on something else, or optional.
type State = "ready" | "todo" | "waiting" | "optional";
type Step = { key: StepKey; name: string; status: string; state: State; icon: LucideIcon };

const stateText: Record<State, string> = { ready: "text-[var(--success)]", todo: "text-clay", waiting: "text-muted-foreground", optional: "text-muted-foreground" };
const StateIcon = ({ state }: { state: State }) => {
  const Icon = state === "ready" ? CircleCheck : state === "todo" ? CircleDashed : state === "waiting" ? Clock : ArrowRight;
  return <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />;
};

const stepHref = (key: StepKey) => `/settings/email?step=${key}`;

export default async function EmailSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; step?: string }> }) {
  const [ctx, params] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  const admin = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_branding");
  const tab = resolveTab(params.tab, tabs, legacy);
  const [settings, signatures, templates, sender, digestOn] = await Promise.all([
    getMailSettings(ctx.studio.id),
    listSignatures(ctx.studio.id),
    listTemplates(ctx.studio.id),
    studioIdentity(ctx.studio.id),
    // The digest choice lives with every other optional email. One made before that is still read.
    subscribedTo(ctx.studio.id, ctx.user.email, "mail_digest"),
  ]);
  const prefix = codePrefixFor(settings, ctx.studio.name);
  const book = addressBook(ctx.studio, settings);
  const sampleCode = `${prefix}-0042`;
  const records = requiredRecords({ fromAddress: settings.fromAddress, replyDomain: settings.replyDomain });
  const mine = signatures.find((s) => s.userId === ctx.user.id);
  const studioSig = signatures.find((s) => s.userId === null);
  const state = setupState({ missingDetails: sender?.missing.length ?? 0, replyDomain: settings.replyDomain, sharedReplies: Boolean(sharedInboundDomain()) });
  const platformAddress = parseMailbox(process.env.EMAIL_FROM ?? "")?.email ?? "projects@studioanju.com.au";
  const signature = renderSignature(chooseSignature(signatures, { id: ctx.user.id, name: ctx.user.name }), { name: ctx.studio.name }).text;
  const identity = senderIdentity(settings, ctx.studio.name, ctx.user.name);
  const mailInitial = { codePrefix: settings.codePrefix ?? prefix, fromNameStyle: settings.fromNameStyle === "studio" ? ("studio" as const) : ("designer" as const), fromAddress: settings.fromAddress ?? "", replyDomain: settings.replyDomain ?? "", aiDrafts: settings.aiDrafts, voice: settings.voice ?? "" };

  const sendingReady = state.sending === "ready";
  const repliesReady = state.replies === "ready";
  const missing = sender?.missing ?? [];
  const footer = identityLines(sender?.identity ?? { name: ctx.studio.name });
  const preview = { studioName: ctx.studio.name, userName: ctx.user.name, platformAddress, sharedReplies: Boolean(sharedInboundDomain()), signature, footer };
  const nextCode = exampleCode(prefix, settings.nextCodeNumber) ?? sampleCode;
  // The preview for a step with nothing to change on it, from the saved settings.
  const savedPreview = <InboxPreview subject={sampleSubject(nextCode)} from={inboxLine(identity.fromName, settings.fromAddress ?? platformAddress)} signature={signature} footer={footer} />;

  const steps: Step[] = [
    { key: "code", name: "Project Code", icon: Hash, status: `Next Is ${nextCode}`, state: "ready" },
    { key: "from", name: "Who It Comes From", icon: UserRound, ...(missing.length ? { status: missing.length === 1 ? "1 Detail Missing" : `${missing.length} Details Missing`, state: "todo" as const } : { status: "Ready", state: "ready" as const }) },
    { key: "replies", name: "Replies", icon: Reply, ...(repliesReady ? { status: settings.replyDomain ? "Own Domain" : "Shared Address", state: "ready" as const } : { status: "Not Set Up", state: "todo" as const }) },
    { key: "test", name: "Test", icon: Send, status: "Send One to Me", state: "optional" },
  ];
  const asked = params.step ?? (params.tab === "sender" ? "from" : params.tab === "replies" ? "replies" : undefined);
  const current: StepKey = stepKeys.find((k) => k === asked) ?? steps.find((s) => s.state === "todo")?.key ?? "code";
  const at = stepKeys.indexOf(current);
  const previous = at > 0 ? steps[at - 1] : null;
  const next = at < steps.length - 1 ? steps[at + 1] : null;
  const toFinish = steps.filter((s) => s.state === "todo").length;

  const setBy = <p className="text-sm text-muted-foreground">Set by a studio admin.</p>;

  // The studio's details for the footer, one tile each, with what is missing marked.
  const details = [
    { label: "ABN", value: sender?.identity.abn ? formatAbn(sender.identity.abn) : null },
    { label: "Address", value: sender?.identity.address ?? null },
    { label: "Contact Email or Phone", value: [sender?.identity.email, sender?.identity.phone].filter(Boolean).join(" or ") || null },
  ];
  const footerDetails = (
    <section id="sender" aria-labelledby="email-footer-title" className="grid scroll-mt-24 gap-3 border-t border-border/70 pt-5">
      <div>
        <h3 id="email-footer-title" className="text-sm font-medium">
          Studio Details in the Footer
        </h3>
        <p className="text-sm text-muted-foreground">Every email to a client, supplier or trade ends with these. They come from Settings, Proposals.</p>
      </div>
      <ul aria-label="Studio details" data-guide="email.details" className="grid gap-2 sm:grid-cols-3">
        {details.map((d) => (
          <li key={d.label} className="flex min-w-0 items-start gap-2.5 rounded-lg bg-background/60 px-3 py-2.5 ring-1 ring-foreground/[0.07]">
            {d.value ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--success)]" strokeWidth={2} /> : <CircleDashed aria-hidden className="mt-0.5 size-4 shrink-0 text-clay" strokeWidth={2} />}
            <span className="min-w-0">
              <span className="block text-sm font-medium">{d.label}</span>
              <span className={cn("block break-words text-[13px]", d.value ? "text-muted-foreground" : "font-medium text-clay")}>{d.value ?? "Still to Add"}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {admin ? (
          <Link href="/settings/proposals?section=studio" className={missing.length ? smallPrimary : smallAction}>
            <Building2 aria-hidden />
            {missing.length ? "Add Studio Details" : "Change Studio Details"}
          </Link>
        ) : missing.length ? (
          <p className="text-sm text-muted-foreground">Ask a studio admin to add them.</p>
        ) : null}
      </div>
      <Explain summary="Emails to Your Own Team" className="mt-0">
        <p className="mb-1">Sign in codes and summaries sent to your team name the platform instead:</p>
        {identityLines(platformIdentity()).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </Explain>
    </section>
  );

  const addresses = (
    <section aria-labelledby="email-addresses-title" data-guide="email.addresses" className="grid gap-3 border-t border-border/70 pt-5">
      <div>
        <h3 id="email-addresses-title" className="text-sm font-medium">
          Your Addresses
        </h3>
        <p className="text-sm text-muted-foreground">{book ? "Mail sent to these is filed on the right project." : "Your addresses show here once replies are set up."}</p>
      </div>
      {book ? (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="grid content-start gap-1">
              <dt className="font-medium">Studio Inbox</dt>
              <dd className="grid gap-1">
                <CopyValue value={studioInboxAddress(book)} label="studio inbox address" />
                <span className="text-[13px] text-muted-foreground">Forward your projects@ mailbox here.</span>
              </dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="font-medium">A Project&apos;s Address</dt>
              <dd className="grid gap-1">
                <CopyValue value={projectAddress(book, sampleCode)} label="example project address" />
                <span className="text-[13px] text-muted-foreground">Blind copy or forward mail here to log it on {sampleCode}.</span>
              </dd>
            </div>
          </dl>
          <p className="text-[13px] text-muted-foreground">Each conversation also gets its own reply address, such as {threadAddress(book, sampleCode, "a1b2c3d4e5f6a7b8c9d0e1f2")}, so answers land on the right thread.</p>
        </>
      ) : null}
    </section>
  );

  const domainRecords = records.length ? (
    <section aria-labelledby="email-records-title" className="grid gap-3 border-t border-border/70 pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="email-records-title" className="text-sm font-medium">
          Records for Your Domain
        </h3>
        <p className={cn("flex items-center gap-1 text-xs font-medium", repliesReady ? stateText.ready : stateText.waiting)}>
          <StateIcon state={repliesReady ? "ready" : "waiting"} />
          {repliesReady ? "Ready" : "Waiting on Your Domain"}
        </p>
      </div>
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted-foreground">
        <li>Add the records below where your domain is managed. Each value can be copied.</li>
        <li>Ask Studio Anju support to check your email domain and turn on replies for {settings.replyDomain ?? "your reply domain"}.</li>
        <li>Forward your projects@ mailbox to {book ? studioInboxAddress(book) : "your studio inbox address"}.</li>
        <li>Send a test email and reply to it.</li>
      </ol>
      <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/[0.08]">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <caption className="sr-only">DNS records to add</caption>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border/70">
              <th className="py-2 pr-3 pl-4 font-medium">Type</th>
              <th className="py-2 pr-3 font-medium">Host</th>
              <th className="py-2 pr-3 font-medium">Value</th>
              <th className="py-2 pr-4 font-medium">What It Does</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {records.map((r) => (
              <tr key={`${r.type}-${r.host}-${r.purpose}`} className="align-top">
                <td className="py-3 pr-3 pl-4 font-medium">
                  {r.type}
                  {r.priority ? <span className="block text-xs font-normal text-muted-foreground">Priority {r.priority}</span> : null}
                </td>
                <td className="py-3 pr-3">
                  <span className="flex items-center gap-2">
                    <span className="break-all">{r.host}</span>
                    <CopyButton value={r.host} label={`${r.type} host`} />
                  </span>
                </td>
                <td className="py-3 pr-3">
                  {r.copyFromProvider && !r.value.startsWith("v=") ? (
                    <span className="text-muted-foreground">{r.value}</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <span className="break-all">{r.value}</span>
                      <CopyButton value={r.value} label={`${r.type} value`} />
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4 text-muted-foreground">{r.purpose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  ) : null;

  const panels: Record<StepKey, { title: string; intro: string; body: ReactNode }> = {
    code: {
      title: "Your Project Code",
      intro: "A short code on every email subject, so replies find the right project.",
      body: admin ? (
        <StudioMailForm
          part="code"
          initial={mailInitial}
          nextNumber={settings.nextCodeNumber}
          preview={preview}
          extra={
            <section aria-labelledby="email-codes-title" className="grid gap-3 border-t border-border/70 pt-5">
              <div>
                <h3 id="email-codes-title" className="text-sm font-medium">
                  Projects Without a Code
                </h3>
                <p className="text-sm text-muted-foreground">Projects get a code the first time they send or receive mail. Give them all one now if you like.</p>
              </div>
              <div>
                <CodeAllButton />
              </div>
            </section>
          }
        />
      ) : (
        <StepWithPreview preview={savedPreview}>
          <div className="grid gap-1">
            <p className="text-[15px]">
              Project codes start with <span className="font-medium">{prefix}</span>. The next project gets <span className="font-medium">{nextCode}</span>.
            </p>
            {setBy}
          </div>
        </StepWithPreview>
      ),
    },
    from: {
      title: "Who It Comes From",
      intro: "The name a client sees in their inbox, and your studio's details at the foot of each email.",
      body: admin ? (
        <StudioMailForm part="from" initial={mailInitial} nextNumber={settings.nextCodeNumber} preview={preview} extra={footerDetails} />
      ) : (
        <StepWithPreview preview={savedPreview}>
          <div className="grid gap-1">
            <p className="text-[15px]">
              Emails come from <span className="font-medium">{identity.fromName}</span>.
            </p>
            {setBy}
          </div>
          {footerDetails}
        </StepWithPreview>
      ),
    },
    replies: {
      title: "Where Replies Arrive",
      intro: "When a client or supplier replies, the answer comes back to the right project here.",
      body: admin ? (
        <StudioMailForm
          part="replies"
          initial={mailInitial}
          nextNumber={settings.nextCodeNumber}
          preview={preview}
          extra={
            <>
              {addresses}
              {domainRecords}
            </>
          }
        />
      ) : (
        <StepWithPreview preview={savedPreview}>
          <div className="grid gap-1">
            <p className="text-[15px]">{repliesReady ? (settings.replyDomain ? `Replies come back to ${settings.replyDomain}.` : "Replies come back through the shared reply address.") : "Replies are not set up yet."}</p>
            {setBy}
          </div>
          {addresses}
        </StepWithPreview>
      ),
    },
    test: {
      title: "Send a Test",
      intro: "See an email arrive, then reply to it to check the reply comes back.",
      body: (
        <StepWithPreview preview={savedPreview}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid content-start gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
              <div>
                <p className="text-sm font-medium">Send a Test Email to Me</p>
                <p className="text-[13px] text-muted-foreground">Sends to {ctx.user.email}. Reply to it to test replies.</p>
              </div>
              <div>
                <TestEmailButton />
              </div>
            </div>
            {admin ? (
              <div className="grid content-start gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
                <div>
                  <p className="text-sm font-medium">Preview Every Email</p>
                  <p className="text-[13px] text-muted-foreground">Every email the platform sends, with your footer. Nothing is sent.</p>
                </div>
                <div>
                  <Link href="/settings/email/previews" className={smallAction}>
                    <Eye aria-hidden />
                    Preview Emails
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </StepWithPreview>
      ),
    },
  };
  const panel = panels[current];

  return (
    <SettingsPage className="max-w-5xl">
      <SettingsHeader
        title="Email"
        intro="How project mail is sent, signed and answered."
        route="/settings/email"
        actions={
          admin ? (
            <>
              <Link href="/settings/email/previews" className={smallAction} data-guide="email.previews">
                <Inbox aria-hidden />
                Preview Emails
              </Link>
              <Link href="/settings/email/log" className={smallAction}>
                <ScrollText aria-hidden />
                Email Log
              </Link>
            </>
          ) : null
        }
      />

      <SectionTabs
        label="Email settings"
        current={tab}
        sticky={false}
        className="mb-6"
        items={tabs.map((key) => {
          const { label, icon: Icon } = tabLabels[key];
          return { key, label, href: tabHref("/settings/email", key, tabs), icon: <Icon /> };
        })}
      />

      {tab === "setup" ? (
        <>
          <section aria-label="Email status" data-guide="email.status" className="rise mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-card px-4 py-3 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-5">
            <div className="min-w-0">
              <p role="status" className={cn("flex items-center gap-2 text-[15px] font-semibold", toFinish ? "text-clay" : "text-[var(--success)]")}>
                {toFinish ? <CircleDashed aria-hidden className="size-4 shrink-0" strokeWidth={2} /> : <CircleCheck aria-hidden className="size-4 shrink-0" strokeWidth={2} />}
                {toFinish ? `${toFinish} ${toFinish === 1 ? "Thing" : "Things"} to Finish` : "Ready"}
              </p>
              <p className="text-sm text-muted-foreground">{toFinish ? "Email still sends. Finish these so it is complete." : "Emails go out with your details, and replies come back to the project."}</p>
            </div>
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              {sendingReady ? null : (
                <Link href={stepHref("from")} scroll={false} className={smallAction}>
                  <Building2 aria-hidden />
                  Add Studio Details
                </Link>
              )}
              {repliesReady ? null : (
                <Link href={stepHref("replies")} scroll={false} className={smallAction}>
                  <Reply aria-hidden />
                  Set Up Replies
                </Link>
              )}
              {toFinish ? null : (
                <Link href={stepHref("test")} scroll={false} className={smallAction}>
                  <Send aria-hidden />
                  Send a Test
                </Link>
              )}
            </div>
          </section>

          <nav id="email-steps" aria-label="Email setup steps" data-guide="email.steps" className="rise mb-8 scroll-mt-24">
            <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {steps.map((step, i) => {
                const on = step.key === current;
                return (
                  <li key={step.key} className="min-w-0">
                    <Link
                      href={stepHref(step.key)}
                      scroll={false}
                      aria-current={on ? "step" : undefined}
                      className={cn(
                        "group flex h-full min-w-0 items-start gap-3 rounded-xl px-3.5 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:min-h-11 sm:px-4",
                        on ? "bg-card shadow-[var(--shadow-soft)] ring-2 ring-foreground/70" : "bg-card/50 ring-1 ring-foreground/[0.08] hover:bg-card hover:ring-foreground/25",
                      )}
                    >
                      <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors", on ? "bg-foreground text-background" : "bg-muted text-foreground/70")}>
                        <step.icon className="size-[18px]" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs text-muted-foreground">Step {i + 1}</span>
                        <span className="block text-sm font-semibold leading-5">{step.name}</span>
                        <span className={cn("mt-0.5 flex items-center gap-1 text-xs font-medium", stateText[step.state])}>
                          <StateIcon state={step.state} />
                          {step.status}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>

          <section aria-labelledby="email-step-title" data-guide="email.panel" className="rise grid gap-6">
            <header>
              <h2 id="email-step-title" className="font-sans text-xl font-semibold leading-7">
                {panel.title}
              </h2>
              <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{panel.intro}</p>
            </header>

            <div className="rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6">{panel.body}</div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5">
              {previous ? (
                <Link href={`${stepHref(previous.key)}#email-steps`} className={smallAction}>
                  <ArrowLeft aria-hidden />
                  Previous Step
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link href={`${stepHref(next.key)}#email-steps`} className={smallPrimary}>
                  Next Step: {next.name}
                  <ArrowRight aria-hidden />
                </Link>
              ) : (
                <Link href={tabHref("/settings/email", "signatures", tabs)} className={smallPrimary}>
                  All Done, Set Your Signature
                  <ArrowRight aria-hidden />
                </Link>
              )}
            </footer>
          </section>
        </>
      ) : null}

      {tab === "signatures" ? (
        <SettingsGrid>
          <SettingsCard title="Your Signature" line="Added under every email you send. You can pick another when writing.">
            <SignatureForm scope="mine" initial={{ name: mine?.name ?? ctx.user.name, title: mine?.title ?? "", phone: mine?.phone ?? "", showLogo: mine?.showLogo ?? true, extra: mine?.extra ?? "" }} />
          </SettingsCard>
          {admin ? (
            <SettingsCard title="Studio Signature" line="For anyone without their own. Their name replaces this one.">
              <SignatureForm scope="studio" initial={{ name: studioSig?.name ?? ctx.studio.name, title: studioSig?.title ?? "", phone: studioSig?.phone ?? "", showLogo: studioSig?.showLogo ?? true, extra: studioSig?.extra ?? "" }} />
            </SettingsCard>
          ) : null}
        </SettingsGrid>
      ) : null}

      {tab === "templates" ? (
        <SettingsGrid>
          <SettingsCard
            title="Templates"
            line="Pick one when writing and its fields fill in from the project."
            status={{ tone: "neutral", text: templates.length === 1 ? "1 Template" : `${templates.length} Templates` }}
            explain={
              <>
                <MergeFieldList />
                <p>Anything else in braces, such as {"{booking.date}"}, is highlighted when writing and must be filled in before sending.</p>
              </>
            }
          >
            <ul aria-label="Templates" className="-mx-5 divide-y divide-border/70 border-y border-border/70 sm:-mx-6">
              {templates.map((t) => (
                <li key={t.id} className="px-5 py-3.5 sm:px-6">
                  <TemplateRow template={t} />
                </li>
              ))}
            </ul>
            <details className="mt-4">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium pointer-fine:min-h-0">Add a Template</summary>
              <div className="mt-4">
                <TemplateForm templateId={null} />
              </div>
            </details>
          </SettingsCard>
        </SettingsGrid>
      ) : null}

      {tab === "drafting" ? (
        <SettingsGrid>
          {admin ? (
            <SettingsCard title="AI Drafts" line="For the whole studio." status={settings.aiDrafts ? { tone: "good", text: "On" } : { tone: "neutral", text: "Off" }}>
              <StudioMailForm initial={mailInitial} nextNumber={settings.nextCodeNumber} preview={preview} part="drafting" />
            </SettingsCard>
          ) : null}
          <SettingsCard title="Daily Digest" line="For you only.">
            <DigestToggle initial={digestOn} />
          </SettingsCard>
        </SettingsGrid>
      ) : null}
    </SettingsPage>
  );
}
