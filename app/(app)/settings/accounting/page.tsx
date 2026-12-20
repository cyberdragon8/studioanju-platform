import type { Metadata } from "next";
import { ArrowLeft, ArrowRight, CircleCheck, CircleDashed, Clock, CreditCard, Landmark, Percent, Plug } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountingForms, CardAccountForm, CopyValue, FinanceSettingsForm, MappingForm } from "@/components/accounting/settings-forms";
import { DeliverySettingsForm } from "@/components/deliveries/deposit-forms";
import { MarginSettingsForm } from "@/components/finance/reminder-controls";
import { Explain } from "@/components/section/explain";
import { SettingsCard } from "@/components/settings/kit";
import { settingsHeaderLink, SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { StudioTimeSettingsForm } from "@/components/time/time-forms";
import { cardPaymentsEnabled, stripeTestMode, webhookConfigured } from "@/lib/payments/stripe";
import { requirePermission } from "@/lib/auth/session";
import { getMarginSettings } from "@/lib/finance/margin-guard";
import { getFinanceSettings } from "@/lib/finance/queries";
import { percentText } from "@/lib/finance/settings";
import { formatTimestamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import { moneyInputValue } from "@/lib/pricing/money";
import { getDeliverySettings } from "@/lib/orders/supplier-payments";
import { getStudioTimeSettings } from "@/lib/time/queries";
import { getConnection } from "@/lib/xero/client";
import { xeroConfigured } from "@/lib/xero/config";
import { loadXeroChoices, recentSyncLog, xeroProblem, type XeroChoices } from "@/lib/xero/sync";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Accounting" };

const notices: Record<string, { text: string; good: boolean }> = {
  connected: { text: "Xero is connected. Choose your accounts below to finish.", good: true },
  declined: { text: "The connection was not approved in Xero, so nothing was changed.", good: false },
  expired: { text: "That took too long or was started somewhere else. Start the connection again.", good: false },
  failed: { text: "Xero could not be connected just now. Try again shortly.", good: false },
  "no-organisation": { text: "No Xero organisation was chosen. Start again and pick the organisation to connect.", good: false },
  "not-set-up": { text: "Xero has not been set up for Studio Anju yet. How to Connect Xero, below, lists the steps.", good: false },
};

// The events the card payment webhook must send. Matches docs/ENVIRONMENT.md and app/api/webhooks/stripe.
const stripeEvents = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"];

// The address of the app as this visitor reached it, so the addresses to paste into Xero and Stripe are exact.
async function currentOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const protocol = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}

// The page is a guided setup: four steps in a bar, and one panel under it for the chosen step (?step=). With no
// step asked for, the first one that is not ready is shown.
const stepKeys = ["xero", "accounts", "cards", "gst"] as const;
type StepKey = (typeof stepKeys)[number];

// How a step stands: ready (green with a tick), needs setting up (clay), or waiting on something else (muted).
type State = "ready" | "todo" | "waiting";
type Step = { key: StepKey; name: string; status: string; state: State; icon: typeof Plug };

const stateText: Record<State, string> = { ready: "text-[var(--success)]", todo: "text-clay", waiting: "text-muted-foreground" };
const StateIcon = ({ state }: { state: State }) => {
  const Icon = state === "ready" ? CircleCheck : state === "todo" ? CircleDashed : Clock;
  return <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />;
};

const stepHref = (key: StepKey) => `/settings/accounting?step=${key}`;
const primaryLink = "inline-flex h-10 items-center gap-2 rounded-md bg-foreground px-5 text-sm font-medium text-background shadow-sm transition-colors hover:bg-foreground/85 pointer-coarse:h-11";
const quietLink = "inline-flex h-10 items-center gap-2 rounded-md bg-card px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11";

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ xero?: string; step?: string }> }) {
  const ctx = await requirePermission("studio.manage_accounting");
  const [{ xero: outcome, step: asked }, connection, log, finance, origin, timeSettings, marginSettings, deposits] = await Promise.all([searchParams, getConnection(ctx.studio.id), recentSyncLog(ctx.studio.id), getFinanceSettings(ctx.studio.id), currentOrigin(), getStudioTimeSettings(ctx.studio.id), getMarginSettings(ctx.studio.id), getDeliverySettings(ctx.studio.id)]);
  const notice = outcome ? notices[outcome] : undefined;
  const live = connection?.status === "connected";
  const xeroReady = xeroConfigured();
  const cardsOn = cardPaymentsEnabled();
  const cardsTest = stripeTestMode();
  const webhookReady = webhookConfigured();

  let choices: XeroChoices | null = null;
  let choicesProblem: string | null = null;
  if (live) {
    try {
      choices = await loadXeroChoices(ctx.studio.id);
    } catch (error) {
      choicesProblem = xeroProblem(error);
    }
  }
  const mapped = Boolean(connection?.salesAccountCode && connection.salesTaxType && connection.purchasesAccountCode && connection.purchasesTaxType);

  const steps: Step[] = [
    {
      key: "xero",
      name: "Xero",
      icon: Plug,
      ...(!xeroReady
        ? { status: "Not Set Up", state: "todo" as const }
        : !connection
          ? { status: "Ready to Connect", state: "todo" as const }
          : live
            ? { status: "Connected", state: "ready" as const }
            : { status: "Needs Reconnecting", state: "todo" as const }),
    },
    {
      key: "accounts",
      name: "Accounts and Tax",
      icon: Landmark,
      ...(!live ? { status: "Waiting on Xero", state: "waiting" as const } : mapped ? { status: "Ready", state: "ready" as const } : { status: "Needs Setting Up", state: "todo" as const }),
    },
    {
      key: "cards",
      name: "Card Payments",
      icon: CreditCard,
      ...(!cardsOn ? { status: "Not Set Up", state: "waiting" as const } : { status: cardsTest ? "Test Mode" : "Ready", state: cardsTest || !webhookReady ? ("todo" as const) : ("ready" as const) }),
    },
    { key: "gst", name: "GST and Invoice Defaults", icon: Percent, status: finance.saved ? "Ready" : "Using Defaults", state: finance.saved ? "ready" : "waiting" },
  ];
  const current: StepKey = stepKeys.find((k) => k === asked) ?? steps.find((s) => s.state !== "ready")?.key ?? "xero";
  const at = stepKeys.indexOf(current);
  const previous = at > 0 ? steps[at - 1] : null;
  const next = at < steps.length - 1 ? steps[at + 1] : null;
  const lastSync = log[0]?.createdAt;

  const panels: Record<StepKey, { title: string; intro: string; body: ReactNode }> = {
    xero: {
      title: "Connect Xero",
      intro: "Invoices and bills go to Xero, and payments come back.",
      body: (
        <>
          <Panel id="xero">
            {!xeroReady ? (
              <div className="grid gap-1">
                <p className="text-[15px] font-medium">Xero is not set up for Studio Anju yet.</p>
                <p className="text-sm text-muted-foreground">Follow How to Connect Xero below. It takes about five minutes.</p>
              </div>
            ) : connection ? (
              <div className="grid gap-5">
                <div className="grid gap-0.5">
                  <p className="text-sm text-muted-foreground">Connected Organisation</p>
                  <p className="text-lg font-semibold leading-7">{connection.tenantName}</p>
                  {live ? (
                    <p className="text-sm text-muted-foreground">
                      Connected {formatTimestamp(connection.connectedAt)}
                      {lastSync ? `. Last sync ${formatTimestamp(lastSync)}` : null}
                    </p>
                  ) : (
                    <p className="text-sm font-medium text-destructive">Xero stopped accepting the saved connection. Connect again. Nothing is lost.</p>
                  )}
                </div>
                <AccountingForms connected live={live} />
              </div>
            ) : (
              <div className="grid gap-6">
                <div>
                  <AccountingForms connected={false} live={false} />
                </div>
                <ol aria-label="What happens" className="grid gap-4 border-t border-border/70 pt-5 sm:grid-cols-3">
                  <WhatHappens n={1} title="Sign In to Xero">
                    Use the login you use for your books.
                  </WhatHappens>
                  <WhatHappens n={2} title="Pick Your Organisation">
                    Choose the one to connect.
                  </WhatHappens>
                  <WhatHappens n={3} title="Choose Your Accounts">
                    You come back here to finish.
                  </WhatHappens>
                </ol>
              </div>
            )}
            {!xeroReady ? (
              <Explain summary="How to Connect Xero" className="mt-4 border-t border-border/70 pt-3">
                <div id="what-is-needed" className="grid gap-3">
                  <p>Xero lets a platform connect through an app registered with Xero. It is free and takes about five minutes.</p>
                  <Needed>
                    <NeededStep title="Create a Xero App">
                      Sign in at{" "}
                      <a href="https://developer.xero.com/app/manage" target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
                        developer.xero.com
                      </a>{" "}
                      with the Xero login you use for your books. Choose New App, then Web App. Any name works, such as {ctx.studio.name}.
                    </NeededStep>
                    <NeededStep title="Add the Redirect Address">
                      <span className="mb-2 block">Paste this address into the app exactly.</span>
                      <CopyValue label="Redirect URI" value={`${origin}/api/xero/callback`} />
                    </NeededStep>
                    <NeededStep title="Send the Client ID and Secret">
                      Under Configuration, make a client secret. Send the Client ID and the secret to the Studio Anju team through{" "}
                      <Link href="/help/support" className="underline underline-offset-4">
                        Contact Support
                      </Link>
                      . Then Connect Xero appears here.
                    </NeededStep>
                  </Needed>
                </div>
              </Explain>
            ) : null}
          </Panel>

          {log.length ? (
            <SettingsCard title="Xero Activity" line="The latest sends to and from Xero.">
              <ul className="-mx-5 -mb-5 divide-y divide-border/70 border-t border-border/70 text-sm sm:-mx-6">
                {log.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-2.5 sm:px-6">
                    <span className={entry.ok ? "" : "font-medium text-destructive"}>
                      {entry.ok ? "" : "Problem: "}
                      {entry.message}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{formatTimestamp(entry.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </SettingsCard>
          ) : null}
        </>
      ),
    },
    accounts: {
      title: "Accounts and Tax Rates",
      intro: "The Xero accounts and tax rates to use. The first four are needed before anything is sent.",
      body: !live ? (
        <Panel id="accounts">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Clock aria-hidden className="size-4 shrink-0" strokeWidth={1.8} />
              Connect Xero first. Its accounts and tax rates then show here.
            </p>
            <Link href={stepHref("xero")} className={primaryLink}>
              Connect Xero First
            </Link>
          </div>
        </Panel>
      ) : choices ? (
        <Panel id="accounts">
          <Explain summary="Which Accounts to Choose" className="mt-0 mb-4">
            <p>Ask your bookkeeper if you are not sure. They are the same ones you would pick when entering an invoice or bill in Xero by hand.</p>
          </Explain>
          <MappingForm
            choices={choices}
            initial={{
              salesAccountCode: connection.salesAccountCode ?? "",
              salesTaxType: connection.salesTaxType ?? "",
              purchasesAccountCode: connection.purchasesAccountCode ?? "",
              purchasesTaxType: connection.purchasesTaxType ?? "",
              bankAccountId: connection.bankAccountId ?? "",
              trackingCategoryName: connection.trackingCategoryName ?? "",
              brandingThemeId: connection.brandingThemeId ?? "",
              approveInvoices: connection.approveInvoices,
            }}
          />
        </Panel>
      ) : (
        <Panel id="accounts">
          <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
            {choicesProblem}
          </p>
        </Panel>
      ),
    },
    cards: {
      title: "Card Payments",
      intro: "Clients pay invoices by card from their portal.",
      body: cardsOn ? (
        <Panel id="cards">
          <div className="grid flex-1 gap-4 text-sm">
            <p className="text-[15px] font-medium">{cardsTest ? "Card payments are on, in test mode." : "Card payments are on."}</p>
            {cardsTest ? (
              <p role="status" className="rounded-lg bg-brand/[0.06] px-4 py-2.5 leading-relaxed ring-1 ring-brand/20">
                <span className="font-semibold">Test mode.</span> No real money is taken. Use a test card to try it out.
              </p>
            ) : null}
            {webhookReady ? null : (
              <div className="grid gap-3 rounded-lg bg-destructive/10 px-4 py-3">
                <p role="alert" className="font-medium text-destructive">
                  Payments cannot be confirmed yet because the webhook signing secret is missing. Contact support before clients pay by card.
                </p>
                <CopyValue label="Webhook Endpoint" value={`${origin}/api/webhooks/stripe`} />
              </div>
            )}
            {live && choices ? (
              <CardAccountForm options={choices.paymentAccounts} initial={{ cardAccountId: connection.cardAccountId ?? "" }} />
            ) : (
              <p className="text-muted-foreground">Connect Xero to choose the account card payments are recorded against. Until then, payments are kept and sent to Xero once it is connected.</p>
            )}
            {live && !connection.cardAccountId ? <p className="text-muted-foreground">Until an account is chosen, card payments are marked paid here and wait to be recorded in Xero.</p> : null}
          </div>
        </Panel>
      ) : (
        <Panel id="cards">
          <p className="text-[15px] font-medium">Card payments are off, so clients pay through the Xero link on their invoices.</p>
          <details className="mt-4">
            <summary className={cn(primaryLink, "w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>Turn On Card Payments</summary>
            <div id="what-is-needed-cards" className="mt-4 grid gap-3 border-t border-border/70 pt-4 text-sm text-muted-foreground">
              <p>Card payments run through Stripe. There are three steps.</p>
              <Needed>
                <NeededStep title="A Stripe Account">
                  Open or sign in to a{" "}
                  <a href="https://dashboard.stripe.com/register" target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
                    Stripe account
                  </a>{" "}
                  in the studio&apos;s name, with the bank account payouts go to. Stripe takes a fee on each payment.
                </NeededStep>
                <NeededStep title="Add a Webhook">
                  <span className="mb-2 block">In Stripe, under Developers then Webhooks, add an endpoint at this address, sending these events:</span>
                  <CopyValue label="Webhook Endpoint" value={`${origin}/api/webhooks/stripe`} />
                  <ul className="mt-2 grid gap-1">
                    {stripeEvents.map((e) => (
                      <li key={e}>
                        <code className="rounded bg-background px-1.5 py-0.5 text-[13px] ring-1 ring-foreground/10">{e}</code>
                      </li>
                    ))}
                  </ul>
                </NeededStep>
                <NeededStep title="Send the Keys Securely">
                  Send the secret key and the webhook signing secret to the Studio Anju team through{" "}
                  <Link href="/help/support" className="underline underline-offset-4">
                    Contact Support
                  </Link>
                  . Start with test keys, then switch to live keys.
                </NeededStep>
              </Needed>
            </div>
          </details>
        </Panel>
      ),
    },
    gst: {
      title: "GST and Invoice Defaults",
      intro: "How the studio reports GST, and the starting terms for new invoices, orders and projects.",
      body: (
        <>
          <SettingsCard id="finance-settings" title="GST and Payment Terms" line="How the studio reports GST, and the terms on new client invoices.">
            <FinanceSettingsForm
              initial={{
                gstRegistered: finance.gstRegistered,
                basPeriod: finance.basPeriod,
                paymentTermsDays: String(finance.paymentTermsDays),
                depositPercent: percentText(finance.depositPercentBps),
                financialYearStartMonth: String(finance.financialYearStartMonth),
              }}
            />
          </SettingsCard>

          <SettingsCard
            id="deposit-defaults"
            title="Deposit Defaults"
            line="What suppliers want up front, and what clients pay before ordering."
            explain={<p>Used on a new order until you enter that order&apos;s own terms. Supplier Payments in Finance shows what falls due.</p>}
          >
            <DeliverySettingsForm key={`${deposits.customDepositBps}-${deposits.standardDepositBps}-${deposits.clientShareBps}`} initial={{ customDepositPercent: percentText(deposits.customDepositBps), standardDepositPercent: percentText(deposits.standardDepositBps), clientSharePercent: percentText(deposits.clientShareBps) }} />
          </SettingsCard>

          <SettingsCard
            id="margin-guardrails"
            title="Margin Guardrails"
            line="Checked when prices go to a client."
            explain={<p>Below Warn Below, a designer is warned and can carry on with a reason. Below Block Below, only a studio admin can carry on.</p>}
          >
            <MarginSettingsForm initial={{ warnBelow: marginSettings.warnBelowBps == null ? "" : percentText(marginSettings.warnBelowBps), blockBelow: marginSettings.blockBelowBps == null ? "" : percentText(marginSettings.blockBelowBps) }} />
          </SettingsCard>

          <SettingsCard
            id="hourly-rate"
            title="Hourly Rate and Revisions"
            line="Defaults for new projects. Each project can change them."
            explain={<p>The hourly rate is for work outside the design fee. Revision rounds are how many the fee includes.</p>}
          >
            <StudioTimeSettingsForm initial={{ hourlyRate: moneyInputValue(timeSettings.hourlyRateCents), revisionRounds: String(timeSettings.revisionRoundsIncluded) }} />
          </SettingsCard>
        </>
      ),
    },
  };
  const panel = panels[current];

  return (
    <SettingsPage className="max-w-5xl">
      <SettingsHeader
        title="Accounting"
        intro="Four steps: Xero, your accounts, card payments, then GST and invoice defaults."
        route="/settings/accounting"
        actions={
          <Link href="/finance" className={settingsHeaderLink}>
            Open Finance
          </Link>
        }
      />

      {notice ? (
        <p role="status" className={cn("rise mb-5 rounded-xl px-5 py-3 text-sm", notice.good ? "bg-card ring-1 ring-foreground/[0.06]" : "bg-destructive/10 font-medium text-destructive")}>
          {notice.text}
        </p>
      ) : null}

      <nav id="accounting-steps" aria-label="Accounting setup steps" data-guide="accounting.steps" className="rise mb-8 scroll-mt-24">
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

      <section aria-labelledby="accounting-step-title" data-guide="accounting.panel" className="rise grid gap-6">
        <header>
          <h2 id="accounting-step-title" className="font-sans text-xl font-semibold leading-7">
            {panel.title}
          </h2>
          <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{panel.intro}</p>
        </header>

        {panel.body}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5">
          {previous ? (
            <Link href={`${stepHref(previous.key)}#accounting-steps`} className={settingsHeaderLink}>
              <ArrowLeft aria-hidden className="size-4" strokeWidth={1.8} />
              Previous Step
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={`${stepHref(next.key)}#accounting-steps`} className={quietLink}>
              Next Step: {next.name}
              <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
            </Link>
          ) : (
            <Link href="/finance" className={quietLink}>
              All Done, Open Finance
              <ArrowRight aria-hidden className="size-4" strokeWidth={1.8} />
            </Link>
          )}
        </footer>
      </section>
    </SettingsPage>
  );
}

/** The card one step's content sits in. The same padding as a SettingsCard, so a form's save bar fits its foot. */
function Panel({ id, children }: { id?: string; children: ReactNode }) {
  return <section id={id} className="flex scroll-mt-24 flex-col rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6">{children}</section>;
}

function WhatHappens({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
      <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-muted text-[13px] font-semibold text-foreground/75">
        {n}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

function Needed({ children }: { children: ReactNode }) {
  return <ol className="grid gap-3 [counter-reset:needed]">{children}</ol>;
}

function NeededStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5 [counter-increment:needed]">
      <span aria-hidden className="flex size-6 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground/70 before:content-[counter(needed)]" />
      <div className="min-w-0">
        <p className="font-medium text-foreground">{title}</p>
        <div className="mt-0.5 text-sm leading-relaxed">{children}</div>
      </div>
    </li>
  );
}
