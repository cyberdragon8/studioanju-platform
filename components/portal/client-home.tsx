import { ArrowUpRight, Check, FileText, MessageSquare, PenLine, Presentation, Receipt } from "lucide-react";
import Link from "next/link";
import { PayByCard } from "@/components/payments/pay-by-card";
import { MessageThread } from "@/components/messages/message-thread";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import type { StudioContext } from "@/lib/auth/session";
import { formatDate, formatTimestamp } from "@/lib/format";
import { todayIn } from "@/lib/inbox/group";
import { unreadText } from "@/lib/messages/unread";
import { loadClientHome, type ClientHome as Home, type HomeInvoice } from "@/lib/portal/home";
import { isOverdue, isOwing } from "@/lib/portal/invoices";
import type { Timeline } from "@/lib/portal/timeline";
import { formatMoney } from "@/lib/pricing/money";
import { accentSolid, accentText, stageAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { ClientArriving } from "./arriving";
import { InstallHint } from "./install-hint";
import { TourViewerLoader } from "@/components/tour/tour-viewer-loader";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { RenderGallery } from "./render-gallery";

const zone = "Australia/Brisbane";
const solid = "inline-flex h-10 shrink-0 items-center rounded-md bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11";
const quiet = "inline-flex h-10 shrink-0 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function greeting(now: Date) {
  const hour = Number(new Intl.DateTimeFormat("en-AU", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(now));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function invoiceLine(invoice: HomeInvoice, today: string) {
  const owing = invoice.totalCents - invoice.paidCents;
  if (invoice.status === "paid" || owing <= 0) return "Paid, thank you";
  const late = invoice.dueDate < today;
  if (invoice.status === "part_paid") return `${formatMoney(invoice.paidCents)} paid, ${formatMoney(owing)} ${late ? "was due" : "due"} ${formatDate(invoice.dueDate)}`;
  return `${late ? "Was due" : "Due"} ${formatDate(invoice.dueDate)}`;
}

/** The project's stage as seven plain steps. On a phone only the bar and the current step are shown. */
function StageTimeline({ timeline, targetDate }: { timeline: Timeline; targetDate: string | null }) {
  return (
    <Panel className="rise mt-6" eyebrow={timeline.progressText} title={timeline.current.label} description={timeline.current.text} action={targetDate ? <span className="text-muted-foreground">Aiming to finish by {formatDate(targetDate)}</span> : undefined}>
      <ol aria-label="Project stages" className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {timeline.steps.map((step) => (
          <li key={step.value} aria-current={step.state === "current" ? "step" : undefined}>
            <span aria-hidden className={cn("block rounded-full", step.state === "current" ? "h-2" : "h-1.5", step.state === "upcoming" ? "bg-foreground/10" : accentSolid[stageAccent[step.value] ?? "clay"], step.state === "done" && "opacity-70")} />
            <span className={cn("mt-2.5 flex items-center gap-1 text-sm max-md:sr-only", step.state === "current" ? "font-semibold text-foreground" : step.state === "done" ? "text-foreground/70" : "text-muted-foreground")}>
              {step.state === "done" ? <Check aria-hidden className={cn("size-3.5 shrink-0", accentText[stageAccent[step.value] ?? "clay"])} strokeWidth={2.4} /> : null}
              {step.label}
              <span className="sr-only">{step.state === "done" ? ", done" : step.state === "current" ? ", where things are now" : ", still to come"}</span>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Hero({ name, picture }: { name: string; picture: NonNullable<Home["current"]>["hero"] }) {
  return (
    <section aria-label="Your project" className="rise relative isolate overflow-hidden rounded-2xl bg-foreground text-background shadow-[var(--shadow-soft)]">
      {picture ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- served privately to people allowed to see the presentation */}
          <img src={picture.src} alt={picture.room ? `${picture.room}, ${picture.title}` : picture.title} className="absolute inset-0 -z-10 size-full object-cover" />
          <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
        </>
      ) : (
        <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(110%_80%_at_0%_100%,rgb(176_72_43/0.5),transparent_60%)]" />
      )}
      <div className={cn("flex flex-col justify-end p-7 sm:p-10", picture ? "min-h-[22rem] text-white sm:min-h-[28rem]" : "min-h-56")}>
        <p className={cn("text-xs font-semibold uppercase tracking-[0.2em]", picture ? "text-white/80" : "text-background/75")}>Your Project</p>
        <h2 className="mt-3 break-words font-heading text-[2.5rem] leading-[1.02] sm:text-6xl">{name}</h2>
        {picture ? <p className="mt-3 text-sm text-white/80">{picture.room ? `${picture.room}, the latest design` : picture.title}</p> : null}
      </div>
    </section>
  );
}

/**
 * The client's home: their project at a glance, what is waiting on them, the latest pictures, presentations,
 * invoices and a conversation with the studio. Used on /portal and on the dashboard for clients.
 */
export async function ClientHome({ ctx, projectId, basePath, preview }: { ctx: StudioContext; projectId?: string | null; basePath: string; /** Shown to the studio as this client sees it: nothing is marked as read. */ preview?: boolean }) {
  const home = await loadClientHome(ctx, projectId);
  const now = new Date();
  const today = todayIn(now);
  const firstName = ctx.user.name.split(" ")[0];
  const current = home.current;

  const header = <PageHeader eyebrow={home.studio.name} title={`${greeting(now)}, ${firstName}`} intro="Everything about your project in one place." route="/portal" />;

  if (!current) {
    return (
      <>
        {header}
        <InstallHint />
        <div className="rise rounded-2xl border border-dashed border-foreground/15 bg-card/60 px-6 py-10 sm:px-8">
          <p className="max-w-xl text-[17px] leading-relaxed text-muted-foreground">Nothing has been shared with you yet. You will get an email when your designer shares a presentation.</p>
        </div>
      </>
    );
  }

  const reviews = current.presentations.filter((p) => p.waiting > 0);
  const owing = current.invoices.filter(isOwing);
  const toSign = home.signatures.filter((d) => d.state === "sent");
  const waitingCount = reviews.length + owing.length + toSign.length;
  const approved = current.presentations.filter((p) => p.decisions > 0 && p.waiting === 0 && p.declined === 0);

  return (
    <>
      {header}
      <InstallHint />

      {home.projects.length > 1 ? (
        <nav aria-label="Your projects" className="rise -mt-6 mb-8">
          <ul className="flex flex-wrap gap-2.5">
            {home.projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`${basePath}?project=${p.id}`}
                  aria-current={p.id === current.id ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-sm font-medium ring-1 ring-inset transition-colors",
                    p.id === current.id ? "bg-foreground text-background ring-foreground" : "bg-card ring-foreground/15 hover:ring-foreground/35",
                  )}
                >
                  {p.name}
                  {p.unread ? <span className={p.id === current.id ? "text-background/75" : "text-brand"}>{unreadText(p.unread)}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <Hero name={current.name} picture={current.hero} />
      <StageTimeline timeline={current.timeline} targetDate={current.targetDate} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Waiting on You" description={waitingCount ? `${plural(waitingCount, "thing needs", "things need")} you.` : undefined} flush={waitingCount > 0}>
          {waitingCount ? (
            <PanelList label="Waiting on you">
              {reviews.map((p) => (
                <PanelRow key={p.id}>
                  <span className="flex min-w-0 items-start gap-3">
                    <Presentation aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.6} />
                    <span className="min-w-0">
                      <span id={`review-${p.id}`} className="block font-medium">
                        {p.title}
                      </span>
                      <span className="block text-sm text-muted-foreground">{plural(p.waiting, "decision is", "decisions are")} waiting for you</span>
                    </span>
                  </span>
                  <Link href={`/present/view/${p.id}`} aria-describedby={`review-${p.id}`} className={solid}>
                    Review Now
                  </Link>
                </PanelRow>
              ))}
              {owing.map((i) => (
                <PanelRow key={i.id}>
                  <span className="flex min-w-0 items-start gap-3">
                    <Receipt aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.6} />
                    <span className="min-w-0">
                      <span id={`owing-${i.id}`} className="block font-medium">
                        {i.title}
                        {i.number ? `, ${i.number}` : ""}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {formatMoney(i.totalCents - i.paidCents)} to pay. {invoiceLine(i, today)}
                      </span>
                    </span>
                  </span>
                  {i.onlineUrl ? (
                    <a href={i.onlineUrl} target="_blank" rel="noreferrer noopener" aria-describedby={`owing-${i.id}`} className={solid}>
                      Pay Now
                    </a>
                  ) : null}
                </PanelRow>
              ))}
              {toSign.map((d) => (
                <PanelRow key={d.id}>
                  <span className="flex min-w-0 items-start gap-3">
                    <PenLine aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.6} />
                    <span className="min-w-0">
                      <span className="block font-medium">{d.title}</span>
                      <span className="block text-sm text-muted-foreground">Ready for you to read and sign.</span>
                    </span>
                  </span>
                  <Link href={`/portal/signatures/${d.id}`} className={solid}>
                    Read and Sign
                  </Link>
                </PanelRow>
              ))}
            </PanelList>
          ) : (
            <p className="text-[15px] leading-relaxed text-muted-foreground">Nothing needs you right now. We will email you when something does.</p>
          )}
        </Panel>

        <Panel title="Your Studio">
          <div className="grid gap-4">
            {home.studio.logoUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- the studio's own logo */}
                <img src={home.studio.logoUrl} alt={home.studio.name} className={cn("h-10 w-auto max-w-[14rem] object-contain object-left", home.studio.logoOnDarkUrl && "dark:hidden")} />
                {home.studio.logoOnDarkUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the studio's own logo for dark backgrounds
                  <img src={home.studio.logoOnDarkUrl} alt={home.studio.name} className="hidden h-10 w-auto max-w-[14rem] object-contain object-left dark:block" />
                ) : null}
              </>
            ) : null}
            <div>
              <p className="font-heading text-[1.6rem] leading-tight">{home.studio.name}</p>
              {current.designerName ? <p className="mt-1 text-[15px] text-muted-foreground">Your designer is {current.designerName}.</p> : null}
            </div>
            <div>
              <a href="#messages" className="inline-flex h-10 items-center gap-2 rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11">
                <MessageSquare aria-hidden className="size-4" strokeWidth={1.7} />
                Message Your Designer
              </a>
            </div>
          </div>
        </Panel>
      </div>

      <section aria-labelledby="home-presentations" className="mt-14">
        <h2 id="home-presentations" className="mb-5 text-[2rem]">
          Your Presentations
        </h2>
        {current.presentations.length ? (
          <ul className="grid gap-5 md:grid-cols-2">
            {current.presentations.map((p, i) => (
              <li key={p.id}>
                <Link href={`/present/view/${p.id}`} className={`card-link group relative flex h-full min-h-56 flex-col justify-between gap-8 overflow-hidden rounded-2xl p-7 shadow-[var(--shadow-soft)] sm:p-9 ${i === 0 ? "bg-foreground text-background" : "bg-card ring-1 ring-foreground/[0.06]"}`}>
                  {i === 0 ? <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_80%_at_0%_100%,rgb(176_72_43/0.5),transparent_60%)]" /> : null}
                  <span className="relative flex items-start justify-between gap-4">
                    <span className={`text-xs font-semibold uppercase tracking-[0.2em] ${i === 0 ? "text-background/75" : "text-brand"}`}>{p.waiting ? `${p.waiting} waiting for you` : p.decisions ? "All looked at" : "To look through"}</span>
                    <span aria-hidden className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-colors ${i === 0 ? "bg-background/10 text-background group-hover:bg-background group-hover:text-foreground" : "bg-background text-brand group-hover:bg-foreground group-hover:text-background"}`}>
                      <ArrowUpRight className="size-5" strokeWidth={1.6} />
                    </span>
                  </span>
                  <span className="relative">
                    <span className="block break-words font-heading text-[2.25rem] leading-[1.05] sm:text-5xl">{p.title}</span>
                    <span className={`mt-3 block text-sm ${i === 0 ? "text-background/75" : "text-muted-foreground"}`}>{p.publishedAt ? `Shared ${formatTimestamp(new Date(p.publishedAt))}` : ""}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-foreground/15 bg-card/60 px-6 py-10 sm:px-8">
            <p className="max-w-xl text-[17px] leading-relaxed text-muted-foreground">Nothing has been shared with you yet. You will get an email when your designer shares a presentation.</p>
          </div>
        )}
      </section>

      {current.walk ? (
        <section aria-labelledby="home-walk" className="mt-14">
          <Link href={current.walk.href} className="card-link group flex flex-col gap-4 rounded-2xl bg-card p-7 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:flex-row sm:items-center sm:justify-between sm:p-9">
            <span>
              <h2 id="home-walk" className="text-[2rem] leading-tight">
                Walk Your Home in 3D
              </h2>
              <span className="mt-2 block max-w-xl text-[15px] leading-relaxed text-muted-foreground">Step inside and walk from room to room, with the finishes and furniture chosen for you. From {current.walk.title}.</span>
            </span>
            <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-background text-brand transition-colors group-hover:bg-foreground group-hover:text-background">
              <ArrowUpRight className="size-5" strokeWidth={1.6} />
            </span>
          </Link>
        </section>
      ) : null}

      {current.renders.length ? (
        <section aria-labelledby="home-renders" className="mt-14">
          <h2 id="home-renders" className="mb-1.5 text-[2rem]">
            Your Rooms
          </h2>
          <p className="mb-5 text-[15px] text-muted-foreground">The latest design for each room. Pictures show the look and feel, and details may differ from the finished room.</p>
          <RenderGallery pictures={current.renders} />
        </section>
      ) : null}

      {current.tour ? (
        <section aria-labelledby="home-tour" className="mt-14">
          <h2 id="home-tour" className="mb-1.5 text-[2rem]">
            Walk Through Your Home
          </h2>
          <p className="mb-5 text-[15px] text-muted-foreground">Drag to look around each room, and tap a circle in a doorway to walk through. {RENDER_CAPTION}</p>
          <TourViewerLoader view={current.tour} />
        </section>
      ) : null}

      <ClientArriving studioId={ctx.studio.id} projectId={current.id} />

      <Panel
        id="messages"
        className="mt-14 scroll-mt-24"
        title="Messages"
        description={current.unread ? `${unreadText(current.unread)} from ${home.studio.name}.` : `Ask anything, any time. ${home.studio.name} is emailed straight away.`}
        action={
          current.messageTotal > current.messages.length ? (
            <Link href={`/messages?project=${current.id}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:min-h-0">
              See All Messages
            </Link>
          ) : undefined
        }
      >
        <MessageThread projectId={current.id} side="client" preview={preview} messages={current.messages} emptyText="No messages yet. Write to your designer below. They will reply here, and we will email you when they do." />
      </Panel>

      {approved.length ? (
        <Panel className="mt-6" title="Documents" description="Presentations you have approved in full, to look back on." flush>
          <PanelList label="Documents">
            {approved.map((p) => (
              <PanelRow key={p.id}>
                <span className="flex min-w-0 items-start gap-3">
                  <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.6} />
                  <span className="min-w-0">
                    <span id={`document-${p.id}`} className="block font-medium">
                      {p.title}
                    </span>
                    <span className="block text-sm text-muted-foreground">Approved, {plural(p.approved, "decision", "decisions")}</span>
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  <Pill tone="good">Approved</Pill>
                  <Link href={`/present/view/${p.id}`} aria-describedby={`document-${p.id}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:min-h-0">
                    Open
                  </Link>
                </span>
              </PanelRow>
            ))}
          </PanelList>
        </Panel>
      ) : null}

      {home.signatures.length ? (
        <section aria-label="Documents to sign" className="mt-6">
          <Panel as="div" title="Documents to Sign" description="Proposals, sign-offs and variations your studio has sent you." flush>
            <PanelList>
              {home.signatures.map((d) => (
                <PanelRow key={d.id}>
                  <Link href={`/portal/signatures/${d.id}`} className="min-w-0 font-medium underline-offset-4 hover:underline">
                    {d.title}
                  </Link>
                  <Pill tone={d.state === "signed" ? "good" : "brand"}>{d.state === "signed" ? "Signed" : "Waiting for You"}</Pill>
                </PanelRow>
              ))}
            </PanelList>
          </Panel>
        </section>
      ) : null}

      {current.invoices.length ? (
        <section aria-label="Your invoices">
        <Panel className="mt-6" as="div" title="Your Invoices" description="Amounts include GST." flush>
          <ul aria-label="Invoices" className="divide-y divide-border/70">
            {current.invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-5 sm:px-8">
                <span>
                  <span className="font-medium">
                    {invoice.title}
                    {invoice.number ? `, ${invoice.number}` : ""}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{invoiceLine(invoice, today)}</span>
                </span>
                <span className="flex items-center gap-5">
                  {isOverdue(invoice, today) ? <Pill tone="warn">Overdue</Pill> : invoice.status === "paid" ? <Pill tone="good">Paid</Pill> : invoice.status === "part_paid" ? <Pill>Part Paid</Pill> : null}
                  <span className="font-heading text-[1.75rem] leading-none">{formatMoney(invoice.totalCents)}</span>
                  {invoice.canPayByCard ? <PayByCard invoiceId={invoice.id} label="Pay by Card" /> : null}
                  {invoice.status !== "paid" && invoice.onlineUrl ? (
                    <a href={invoice.onlineUrl} target="_blank" rel="noreferrer noopener" className={invoice.canPayByCard ? quiet : solid}>
                      {invoice.canPayByCard ? "View Invoice" : "View and Pay"}
                    </a>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        </section>
      ) : null}
    </>
  );
}
