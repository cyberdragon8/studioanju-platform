// The wording and layout of every email, one builder per message. Pure: the senders fetch what they need and call
// these, and the preview page and the tests call them with sample data, so what is previewed is what is sent.
//
// House style: short, warm and plain. Australian spelling, Title Case subjects and titles, no dashes, no emoji. Nothing
// a client, an enquirer, a supplier or a trade receives mentions how the platform works behind the scenes.

import { dayLabel, eventKindLabels, windowText, type EventKind } from "@/lib/deliveries/calendar";
import type { ReminderEmail } from "@/lib/finance/reminders";
import { formatTimestamp } from "@/lib/format";
import { formatMoney } from "@/lib/pricing/money";
import { listText } from "@/lib/proposals/fees";
import { changeText, NOTICE_TITLE, type NoticePriceAlert, type NoticeSummary, type NoticeSupplierLine } from "@/lib/scraping/round-notice";
import { formatAuPhone } from "@/lib/validation/common";
import { budgetRangeLabel, heardFromLabel, projectTypeLabel, timingLabel, type Enquiry } from "@/lib/validation/enquiry";
import type { WeeklyContent, WeeklyFacts } from "@/lib/weekly/facts";
import { weekLabel } from "@/lib/weekly/week";
import { button, codeBlock, escapeHtml as esc, facts, layout, letter, link, note, para, preview, quote, subhead, tone } from "./layout";
import { formatSupplierPrice } from "@/lib/pricing/poa";

export type BuiltEmail = { subject: string; text: string; html: string };

const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "there";
const hi = (name: string | null | undefined) => `Hi ${firstName(name)},`;
const lines = (...parts: (string | null | false | undefined)[]) => parts.filter((p): p is string => Boolean(p)).join("\n\n");
const factText = (rows: [string, string | null | undefined][]) =>
  rows
    .filter((r): r is [string, string] => Boolean(r[1] && r[1].trim()))
    .map(([label, value]) => `${label}: ${value.replace(/\n/g, ", ")}`)
    .join("\n");
const portalSignIn = "Sign in with this email address. There is no password: we will email you a one time code.";

// ----- Account and sign in -----

export function signInCodeEmail(input: { code: string }): BuiltEmail {
  const { code } = input;
  return {
    subject: `${code} Is Your Studio Anju Sign In Code`,
    text: lines(`Your Studio Anju sign in code is ${code}. It expires in 10 minutes and works once.`, "If you did not ask for this code, you can ignore this email. Your account stays as it is."),
    html: layout(
      "Your Sign In Code",
      `${para("Enter this code on the sign in screen to continue. It works once.", true)}${codeBlock(code)}${note("If you did not ask for this code, someone may have typed your email address by mistake. You can ignore this email and your account stays as it is.")}`,
      { eyebrow: "Sign In", preheader: `${code} is your sign in code. It expires in 10 minutes.` },
    ),
  };
}

export function passkeyAddedEmail(input: { name: string }): BuiltEmail {
  const lead = "A passkey was just added to your Studio Anju account. Next time you can sign in with your face, fingerprint or device PIN instead of an email code.";
  const warn = "If this was not you, sign in with an email code, open Security and remove the passkey, then contact support.";
  return {
    subject: "A Passkey Was Added to Your Studio Anju Account",
    text: lines(hi(input.name), lead, warn),
    html: layout("A Passkey Was Added", `${para(esc(hi(input.name)))}${para(esc(lead), true)}${note(esc(warn))}`, { eyebrow: "Security", preheader: "You can now sign in with a passkey." }),
  };
}

export function teamInviteEmail(input: { name: string; inviterName: string; studioName: string; link: string }): BuiltEmail {
  const lead = `${input.inviterName} has added you to ${input.studioName} on Studio Anju, where the studio runs every project from first brief to final install.`;
  return {
    subject: `You Have Been Added to ${input.studioName} on Studio Anju`,
    text: lines(hi(input.name), lead, `Sign in with this email address:\n${input.link}`, "There is no password: we will email you a one time code."),
    html: layout("Welcome to the Team", `${para(esc(hi(input.name)))}${para(esc(lead), true)}${button(input.link, "Sign In", { fallback: true })}${note("Sign in with this email address. There is no password: we will email you a one time code.")}`, {
      eyebrow: "Team",
      preheader: `${input.inviterName} has added you to ${input.studioName}.`,
    }),
  };
}

// ----- Client portal -----

export function portalInviteEmail(input: { name: string; studioName: string; projectNames: string[]; link: string; signed?: boolean }): BuiltEmail {
  const projects = listText(input.projectNames);
  const lead = input.signed
    ? `Thank you for signing with ${input.studioName}. Your client portal${projects ? ` for ${projects}` : ""} is ready.`
    : `${input.studioName} has set up your client portal${projects ? ` for ${projects}` : ""}.`;
  const what = "It is the one place to see where your project is up to, review presentations, sign documents, pay invoices and message your designer.";
  return {
    subject: `Your Client Portal Is Ready: ${input.studioName}`,
    text: lines(hi(input.name), lead, what, `Open your portal:\n${input.link}`, portalSignIn),
    html: layout("Your Client Portal Is Ready", `${para(esc(hi(input.name)))}${para(esc(lead))}${para(esc(what), true)}${button(input.link, "Open Your Portal", { fallback: true })}${note(esc(portalSignIn))}`, { eyebrow: "Client Portal", preheader: lead }),
  };
}

export function presentationEmail(input: { name: string; studioName: string; title: string; projectName?: string | null; link: string; reminder?: boolean }): BuiltEmail {
  const lead = input.reminder ? `A gentle reminder that ${input.studioName} would love your feedback on "${input.title}".` : `${input.studioName} has shared "${input.title}" with you.`;
  const how = "Open it to look through each idea, leave comments and approve or decline each part. Your feedback goes straight to your designer.";
  return {
    subject: input.reminder ? `Reminder: ${input.title} Is Waiting for Your Feedback` : `Your Presentation Is Ready: ${input.title}`,
    text: lines(hi(input.name), lead, how, `View it here:\n${input.link}`, portalSignIn),
    html: layout(
      input.reminder ? "Waiting for Your Feedback" : "Your Presentation Is Ready",
      `${para(esc(hi(input.name)))}${para(esc(lead))}${para(esc(how), true)}${facts([["Presentation", input.title], ["Project", input.projectName]])}${button(input.link, "View Presentation", { fallback: true })}${note(esc(portalSignIn))}`,
      { eyebrow: input.reminder ? "Reminder" : "Presentation", preheader: lead },
    ),
  };
}

export function portalMessageEmail(input: { name: string; studioName: string; authorName: string; projectName: string; body: string; link: string }): BuiltEmail {
  const lead = `${input.authorName} from ${input.studioName} sent you a message about ${input.projectName}.`;
  return {
    subject: `New Message From ${input.studioName}`,
    text: lines(hi(input.name), lead, `"${input.body}"`, `Read it and reply:\n${input.link}`, portalSignIn),
    html: layout("You Have a New Message", `${para(esc(hi(input.name)))}${para(esc(lead), true)}${quote(input.body)}${button(input.link, "Read and Reply")}${note(esc(portalSignIn))}`, { eyebrow: "Message", preheader: preview(input.body, 90) }),
  };
}

// ----- Signing -----

export function signingRequestEmail(input: { name: string; studioName: string; title: string; link: string; expiresAt: Date; again?: boolean }): BuiltEmail {
  const lead = `${input.studioName} has ${input.again ? "sent you a new link for" : "sent you"} "${input.title}" to read and sign.`;
  const until = `The link works until ${formatTimestamp(input.expiresAt)}. It is meant only for you, so please do not forward it.`;
  return {
    subject: `Please Sign: ${input.title}`,
    text: lines(hi(input.name), lead, `Open it here to read it and sign:\n${input.link}`, until),
    html: layout("A Document to Sign", `${para(esc(hi(input.name)))}${para(esc(lead), true)}${facts([["Document", input.title], ["Link Works Until", formatTimestamp(input.expiresAt)]])}${button(input.link, "Read and Sign", { fallback: true })}${note("It is meant only for you, so please do not forward this email.")}`, {
      eyebrow: "Signature Requested",
      preheader: lead,
    }),
  };
}

export function agreementRequestEmail(input: { name: string; studioName: string; title: string; siteAddress: string; link: string; expiresAt: Date; again?: boolean; reminder?: boolean; message?: string }): BuiltEmail {
  const what = input.siteAddress ? `your ${input.title} for ${input.siteAddress}` : `your ${input.title}`;
  const lead = input.reminder
    ? `A gentle reminder that ${what} from ${input.studioName} is waiting for you to read and sign. Here is a fresh link.`
    : `${input.studioName} has ${input.again ? "sent you a new link to" : "prepared"} ${what}.`;
  const message = input.reminder ? "" : (input.message ?? "").trim();
  const how = "Read it through on any device. When you are ready, tick to accept the terms, type your name and press Sign and Accept. If something needs to change, you can decline and tell us what.";
  const until = `The link works until ${formatTimestamp(input.expiresAt)}. It is meant only for you, so please do not forward it.`;
  return {
    subject: input.reminder ? `Reminder, Please Sign: ${input.title}` : `Please Sign: ${input.title}`,
    text: lines(hi(input.name), lead, message, how, `Open it here:\n${input.link}`, until),
    html: layout(
      input.reminder ? "Your Agreement Is Still Waiting" : "Your Agreement Is Ready to Sign",
      `${para(esc(hi(input.name)))}${para(esc(lead))}${message ? para(esc(message).replace(/\n/g, "<br>")) : ""}${para(esc(how), true)}${facts([["Agreement", input.title], ["Site", input.siteAddress], ["Link Works Until", formatTimestamp(input.expiresAt)]])}${button(input.link, "Read and Sign", { fallback: true })}${note("It is meant only for you, so please do not forward this email.")}`,
      { eyebrow: input.reminder ? "Reminder" : "Agreement", preheader: lead },
    ),
  };
}

export function signingOutcomeEmail(input: { signerName: string; outcome: "signed" | "declined"; title: string; reason?: string | null; link: string }): BuiltEmail {
  const what = input.outcome === "signed" ? "Signed" : "Declined";
  const lead = `${input.signerName} ${input.outcome} "${input.title}".`;
  return {
    subject: `${what} by ${input.signerName}: ${input.title}`,
    text: lines(lead, input.reason ? `"${input.reason}"` : null, `Open it here:\n${input.link}`),
    html: layout(`${what} by ${input.signerName}`, `${para(esc(lead), true)}${input.reason ? quote(input.reason) : ""}${button(input.link, "Open the Document")}`, { eyebrow: "Signatures", preheader: lead }),
  };
}

export function agreementOutcomeEmail(input: {
  signerName: string;
  clientName: string;
  title: string;
  outcome: "signed" | "declined";
  reason?: string | null;
  link: string;
  conversion?: { created: boolean; projectName: string; invoiceId: string | null; portal: "invited" | "skipped" | "none" } | null;
}): BuiltEmail {
  const c = input.conversion;
  const what = input.outcome === "signed" ? "Signed" : "Declined";
  const lead = `${input.signerName} ${input.outcome} the ${input.title} for ${input.clientName}.`;
  const done = c
    ? [
        `${c.created ? "The project" : "The existing project"} "${c.projectName}" ${c.created ? "has been set up with its rooms, budget and brief" : "has been linked"}.`,
        c.invoiceId ? "A draft design fee deposit invoice is waiting for you to check and send." : "",
        c.portal === "invited" ? `${input.signerName} has been invited to the client portal.` : c.portal === "skipped" ? "Their email could not be given client portal access. Invite them from the client page." : "",
      ].filter(Boolean)
    : [];
  return {
    subject: `${what} by ${input.signerName}: ${input.title}`,
    text: lines(lead, input.reason ? `"${input.reason}"` : null, done.join("\n"), `Open it here:\n${input.link}`),
    html: layout(
      `${what} by ${input.signerName}`,
      `${para(esc(lead), !input.reason && !done.length)}${input.reason ? quote(input.reason) : ""}${done.length ? `<div style="margin:${input.reason ? 24 : 0}px 0 0">${done.map((d, i) => para(esc(d), i === done.length - 1)).join("")}</div>` : ""}${button(input.link, c ? "Open the Project" : "Open the Proposal")}`,
      { eyebrow: "Proposals", preheader: lead },
    ),
  };
}

// ----- Studio notices -----

export function clientMessageNoticeEmail(input: { clientName: string; projectName: string; body: string; link: string }): BuiltEmail {
  return {
    subject: `New Message From ${input.clientName}: ${input.projectName}`,
    text: lines(`${input.clientName} sent a message about ${input.projectName}.`, `"${input.body}"`, `Reply in Studio Anju:\n${input.link}`),
    html: layout(`New Message From ${input.clientName}`, `${para(`About ${esc(input.projectName)}.`, true)}${quote(input.body)}${button(input.link, "Reply to Message")}`, { eyebrow: "Client Message", preheader: preview(input.body, 90) }),
  };
}

export function clientActivityNoticeEmail(input: { viewerName: string; what: string; detail?: string | null; title: string; projectName: string; link: string }): BuiltEmail {
  const lead = `On "${input.title}" for ${input.projectName}.`;
  return {
    subject: `${input.viewerName} ${input.what}: ${input.title}`,
    text: lines(`${input.viewerName} ${input.what} on "${input.title}" for ${input.projectName}.`, input.detail ? `"${input.detail}"` : null, `See all activity:\n${input.link}`),
    html: layout(`${input.viewerName} ${input.what}`, `${para(esc(lead), true)}${input.detail ? quote(input.detail) : ""}${button(input.link, "See All Activity")}`, { eyebrow: "Client Activity", preheader: `${input.viewerName} ${input.what} on "${input.title}".` }),
  };
}

export function cardPaymentNoticeEmail(input: { amountCents: number; title: string; number: string | null; projectName: string; recorded: boolean; link?: string | null }): BuiltEmail {
  const amount = formatMoney(input.amountCents);
  const lead = `Your client paid ${amount} by card for ${input.title} on ${input.projectName}.`;
  const xero = input.recorded ? "It has been recorded in Xero." : "It will be recorded in Xero at the next sync. Check Accounting settings if it does not appear.";
  return {
    subject: `Card Payment Received: ${amount} for ${input.projectName}`,
    text: lines(lead, factText([["Invoice", input.number ? `${input.title}, ${input.number}` : input.title], ["Amount", amount], ["Project", input.projectName]]), xero, input.link ? `Open the invoices:\n${input.link}` : null),
    html: layout(
      "Card Payment Received",
      `${para(esc(lead), true)}${facts([["Invoice", input.title], ["Number", input.number], ["Amount", amount], ["Project", input.projectName]])}${note(esc(xero))}${input.link ? button(input.link, "Open Invoices") : ""}`,
      { eyebrow: "Payments", preheader: `${amount} paid by card for ${input.projectName}.` },
    ),
  };
}

export function supportRequestEmail(input: { subject: string; fromName: string; fromEmail: string; studioName: string; topic: string; page: string | null; reference: string; message: string }): BuiltEmail {
  const rows: [string, string | null][] = [["From", `${input.fromName} <${input.fromEmail}>`], ["Studio", input.studioName], ["Topic", input.topic], ["Page", input.page ?? "Not recorded"], ["Reference", input.reference]];
  return {
    subject: `Support Request: ${input.subject}`,
    text: lines(factText(rows), input.message),
    html: layout(input.subject, `${facts(rows)}${quote(input.message)}`, { eyebrow: "Support Request", preheader: preview(input.message, 90) }),
  };
}

export function mailDigestEmail(input: { name: string; studioName: string; projects: { code: string | null; name: string; count: number }[]; link: string }): BuiltEmail {
  const total = input.projects.reduce((sum, p) => sum + p.count, 0);
  const label = (p: { code: string | null; name: string }) => `${p.code ? `${p.code} ` : ""}${p.name}`;
  const count = (n: number) => `${n} new ${n === 1 ? "email" : "emails"}`;
  const rows = input.projects.map((p): [string, string] => [label(p), count(p.count)]);
  return {
    subject: `Project Mail: ${total} New ${total === 1 ? "Email" : "Emails"}`,
    text: lines(hi(input.name), "New project mail since your last digest:", rows.map(([l, c]) => `${l}: ${c}`).join("\n"), `Read and reply in Studio Anju:\n${input.link}`),
    html: layout("Your Project Mail", `${para(esc(hi(input.name)))}${para(`New project mail since your last digest. Open Mail in ${esc(input.studioName)} to read and reply.`, true)}${facts(rows)}${button(input.link, "Open Mail")}`, {
      eyebrow: "Daily Digest",
      preheader: `${count(total)} across ${input.projects.length === 1 ? "one project" : `${input.projects.length} projects`}.`,
    }),
  };
}

// ----- Supplier updates -----

const brisbaneWhen = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Australia/Brisbane" });
/** "Monday 21 December at 2:14 am", in Brisbane time. */
function finishedWhen(iso: string) {
  const parts = Object.fromEntries(brisbaneWhen.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month} at ${parts.hour}:${parts.minute} ${String(parts.dayPeriod ?? "").toLowerCase()}`.trim();
}
const supplierStatus = (l: NoticeSupplierLine) => (l.status === "failed" ? "Failed" : l.status === "partial" ? `Done with gaps, ${changeText(l)}` : `Done, ${changeText(l)}`);
const priceLine = (a: NoticePriceAlert) => `${a.productName} (${a.supplierName}), ${a.projectName}: ${formatSupplierPrice(a.oldCents)} to ${formatSupplierPrice(a.newCents)}`;

/**
 * The summary when a supplier update round finishes: the totals, a line for each supplier, price changes on products
 * chosen on projects, and any supplier that failed, each with a link to deal with it. For the studio's own team.
 */
export function supplierUpdateFinishedEmail(input: { name: string; studioName: string; summary: NoticeSummary; links: { catalogue: string; alerts: string; settings: string } }): BuiltEmail {
  const s = input.summary;
  const count = (v: number, one: string, many: string) => `${v.toLocaleString("en-AU")} ${v === 1 ? one : many}`;
  const lead = `The ${s.title.endsWith(" Night Update") ? s.title.replace(" Night Update", " night update") : `${s.title} run`} for ${input.studioName} finished on ${finishedWhen(s.finishedAt)}. ${count(s.suppliers, "supplier was", "suppliers were")} checked: ${changeText(s.totals)}${s.failed ? `, and ${count(s.failed, "supplier", "suppliers")} failed` : ""}.`;
  const totals: [string, string][] = [
    ["New Products", s.totals.productsNew.toLocaleString("en-AU")],
    ["Changed Products", s.totals.productsChanged.toLocaleString("en-AU")],
    ["Price Changes", s.totals.pricesChanged.toLocaleString("en-AU")],
    ["Possibly Discontinued", s.totals.discontinued.toLocaleString("en-AU")],
    ["Failed", s.failed.toLocaleString("en-AU")],
  ];
  const supplierRows: [string, string][] = s.lines.map((l) => [l.name, supplierStatus(l)]);
  const failed = s.lines.filter((l) => l.status === "failed");
  const moreAlerts = s.priceAlertCount - s.priceAlerts.length;
  const settingsNote = "You get this because you are on the list under Settings, Suppliers. Change who gets it there.";

  const text = lines(
    hi(input.name),
    lead,
    totals.map(([l, v]) => `${l}: ${v}`).join("\n"),
    `Each supplier:\n${supplierRows.map(([l, v]) => `${l}: ${v}`).join("\n")}`,
    s.priceAlertCount ? `Price changes on products in your projects:\n${s.priceAlerts.map(priceLine).join("\n")}${moreAlerts > 0 ? `\nAnd ${count(moreAlerts, "more", "more")}.` : ""}\nReview them: ${input.links.alerts}` : null,
    failed.length ? `Needs a retry:\n${failed.map((l) => `${l.name}: ${l.problem ?? "Nothing could be read from the supplier's site."}`).join("\n")}\nSee details and retry: ${input.links.catalogue}` : null,
    `Open the catalogue: ${input.links.catalogue}`,
    `${settingsNote} ${input.links.settings}`,
  );

  const alertList = s.priceAlertCount
    ? `${subhead("Price Changes on Products in Your Projects")}<ul class="sa-text" style="margin:0;padding-left:20px;font-family:${tone.sans};font-size:15px;line-height:1.6;color:${tone.body}">${s.priceAlerts.map((a) => `<li style="margin:0 0 6px">${esc(priceLine(a))}</li>`).join("")}${moreAlerts > 0 ? `<li style="margin:0 0 6px">And ${esc(count(moreAlerts, "more", "more"))}.</li>` : ""}</ul>${para(link(input.links.alerts, "Review Price Alerts"), true, 12)}`
    : "";
  const failedList = failed.length
    ? `${subhead("Needs a Retry")}${facts(failed.map((l): [string, string] => [l.name, l.problem ?? "Nothing could be read from the supplier's site."]))}${para(link(input.links.catalogue, "See Details and Retry"), true, 12)}`
    : "";
  const html = layout(
    NOTICE_TITLE,
    `${para(esc(hi(input.name)))}${para(esc(lead), true)}${facts(totals, { title: "Totals" })}${facts(supplierRows, { title: "Each Supplier" })}${alertList}${failedList}${button(input.links.catalogue, "Open the Catalogue")}${note(`You get this because you are on the list under ${link(input.links.settings, "Settings, Suppliers")}. Change who gets it there.`)}`,
    { eyebrow: s.title, preheader: lead },
  );
  return { subject: NOTICE_TITLE, text, html };
}

// ----- Summaries -----

export type SummaryLine = { label: string; value: string; change: string | null; detail?: string };
export type MonthlySummary = { studioName: string; monthLabel: string; previousLabel: string; lines: SummaryLine[]; reportsUrl: string };

function figuresTable(rows: SummaryLine[]) {
  const body = rows
    .map(
      (l) => `<tr>
<td class="sa-muted sa-rule" valign="top" style="padding:14px 0;border-top:1px solid ${tone.rule};font-family:${tone.sans};font-size:14px;line-height:1.5;color:${tone.muted}">${esc(l.label)}${l.detail ? `<br><span style="font-size:13px">${esc(l.detail)}</span>` : ""}</td>
<td class="sa-rule" align="right" valign="top" style="padding:14px 0 14px 12px;border-top:1px solid ${tone.rule};white-space:nowrap"><span class="sa-ink" style="font-family:${tone.serif};font-size:20px;line-height:1.3;color:${tone.ink}">${esc(l.value)}</span>${l.change ? `<br><span class="sa-muted" style="font-family:${tone.sans};font-size:13px;color:${tone.muted}">${esc(l.change)}</span>` : ""}</td>
</tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sa-rule" style="margin:28px 0 0;border-collapse:collapse;border-bottom:1px solid ${tone.rule}">${body}</table>`;
}

export function monthlySummaryEmail(to: { name: string }, summary: MonthlySummary): BuiltEmail {
  const lead = `Here is how ${summary.studioName} went in ${summary.monthLabel}, compared with ${summary.previousLabel}.`;
  const basis = "Money is before GST, by invoice and bill date, the same as the Finance page. You get this on the first of each month because you are a studio admin. The link to stop it is at the foot of this email.";
  return {
    subject: `Your Studio in ${summary.monthLabel}`,
    text: [hi(to.name), "", lead, "", ...summary.lines.map((l) => `${l.label}: ${l.value}${l.change ? ` (${l.change})` : ""}${l.detail ? `. ${l.detail}` : ""}`), "", `See the full reports: ${summary.reportsUrl}`, "", basis].join("\n"),
    html: layout(`Your Studio in ${summary.monthLabel}`, `${para(esc(hi(to.name)))}${para(esc(lead), true)}${figuresTable(summary.lines)}${button(summary.reportsUrl, "Open Reports")}${note(esc(basis))}`, { eyebrow: "Monthly Summary", preheader: lead }),
  };
}

type WeeklyProject = { id: string; name: string; facts: WeeklyFacts; content: WeeklyContent };

/** The Monday email for a set of project summaries. */
export function weeklyEmail(input: { firstName: string; weekStart: string; projects: WeeklyProject[]; origin: string }): BuiltEmail {
  const label = weekLabel(input.weekStart);
  const needing = input.projects.filter((p) => p.facts.stuck.length).length;
  const lead = needing
    ? `Here is where your projects got to in the week of ${label}. ${needing === 1 ? "One project has" : `${needing} projects have`} something waiting.`
    : `Here is where your projects got to in the week of ${label}. Nothing is stuck.`;
  // Projects with something stuck come first.
  const ordered = [...input.projects].sort((a, b) => b.facts.stuck.length - a.facts.stuck.length || a.name.localeCompare(b.name));
  const chaseHref = (p: WeeklyProject, id: string) => `${input.origin}${p.facts.chase.find((f) => f.id === id)?.href ?? `/projects/${p.id}`}`;

  const text = [
    `Hi ${input.firstName},`,
    lead,
    ...ordered.map((p) =>
      [p.name, p.content.headline, `What moved: ${p.content.moved}`, `What is stuck: ${p.content.stuck}`, "Chase next:", ...p.content.chase.map((c, i) => `${i + 1}. ${c.text} ${chaseHref(p, c.id)}`), `Open the project: ${input.origin}/projects/${p.id}`].join("\n"),
    ),
    `To stop this email, use the link at the end, or turn it off under Notifications: ${input.origin}/settings/notifications`,
  ].join("\n\n");

  const small = (html: string) => `<p class="sa-accent" style="margin:16px 0 4px;font-family:${tone.sans};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:${tone.accent}">${html}</p>`;
  const block = (p: WeeklyProject) => {
    const chase = p.content.chase.map((c) => `<li style="margin:0 0 6px">${link(chaseHref(p, c.id), c.text)}</li>`).join("");
    return `<div class="sa-rule" style="margin:32px 0 0;padding:4px 0 0;border-top:1px solid ${tone.rule}">${subhead(link(`${input.origin}/projects/${p.id}`, p.name).replace("text-decoration:underline", "text-decoration:none"))}
${para(`<strong class="sa-ink" style="color:${tone.ink}">${esc(p.content.headline)}</strong>`, true)}
${small("What Moved")}${para(esc(p.content.moved), true)}
${small("What Is Stuck")}${para(esc(p.content.stuck), true)}
${small("Chase Next")}<ol class="sa-text" style="margin:0;padding-left:20px;font-family:${tone.sans};font-size:16px;line-height:1.6;color:${tone.body}">${chase}</ol>
</div>`;
  };
  const html = layout(
    "Your Projects This Week",
    `${para(esc(`Hi ${input.firstName},`))}${para(esc(lead), true)}${ordered.map(block).join("")}${note(`The figures come from your studio's records. The wording is written from those figures. To stop this email, use the link below or turn it off under ${link(`${input.origin}/settings/notifications`, "Notifications")}.`)}`,
    { eyebrow: `Week of ${label}`, preheader: lead },
  );
  return { subject: `Your Projects This Week: ${label}`, text, html };
}

// ----- Money -----

/** A payment reminder in the studio's own words, then the invoice in a table and the ways to pay. */
export function paymentReminderHtml(email: ReminderEmail): string {
  const owing = email.summary.find((s) => s.label === "Amount Owing")?.value;
  const body = [
    ...email.paragraphs.map((p, i) => para(esc(p).replace(/\n/g, "<br>"), i === email.paragraphs.length - 1)),
    facts([...email.summary.map((s): [string, string] => [s.label, s.value]), ["Pay by Bank Transfer", email.bankDetails]]),
    email.payLink ? button(email.payLink, "Pay by Card", { fallback: true }) : "",
    email.onlineUrl ? para(link(email.onlineUrl, "View the invoice online"), true, 20) : "",
  ].join("");
  return layout(email.subject, body, { eyebrow: "Payment Reminder", preheader: owing ? `${owing} owing. ${email.paragraphs[0] ? preview(email.paragraphs[0], 80) : ""}`.trim() : preview(email.paragraphs.join(" ")) });
}

// ----- Deliveries and trades -----

export type EventForEmail = { id: string; kind: string; title: string; eventDate: string; startTime: string | null; endTime: string | null; location: string | null; status: string; updatedAt: Date };

const year = (date: string) => date.slice(0, 4);
const when = (e: EventForEmail) => `${dayLabel(e.eventDate)} ${year(e.eventDate)}, ${windowText(e.startTime, e.endTime).replace(/^All Day$/, "all day").replace(/^From /, "from ").replace(/^By /, "by ")}`;

export function tradeBookingEmail(input: { studioName: string; senderName: string; senderEmail: string; event: EventForEmail; tradeName: string | null; message: string }): BuiltEmail {
  const { event } = input;
  const rows: [string, string | null][] = [["What", event.title], ["When", when(event)], ["Where", event.location]];
  const lead = `${input.studioName} would like to book you in. The details are below, and a calendar file is attached so you can add it to your calendar.`;
  const confirm = "Please reply to this email to confirm, or to let us know if the time does not suit.";
  return {
    subject: `Booking: ${event.title}, ${dayLabel(event.eventDate)}`,
    text: lines(hi(input.tradeName), lead, factText(rows), input.message, confirm, `Thank you,\n${input.senderName}\n${input.studioName}`),
    html: layout(
      "A Booking for You",
      `${para(esc(hi(input.tradeName)))}${para(esc(lead), true)}${facts(rows)}${input.message ? quote(input.message) : ""}${note(`${esc(confirm)} Replies go to ${esc(input.senderName)} at ${esc(input.studioName)}.`)}`,
      { eyebrow: "Trade Booking", preheader: `${event.title}, ${when(event)}` },
    ),
  };
}

export function clientDeliveryEmail(input: { studioName: string; senderName: string; clientName: string | null; event: EventForEmail; message: string }): BuiltEmail {
  const { event } = input;
  const install = event.kind === "install";
  const title = install ? "Your Install Day Is Booked" : "Your Delivery Is Booked";
  const lead = install ? "We have booked the day to install your pieces." : "We have booked a delivery for your project.";
  const rows: [string, string | null][] = [["What", event.title], ["When", when(event)], ["Where", event.location]];
  const access = "Please make sure someone is home and there is clear access. If the day does not suit, reply to this email and we will find another.";
  return {
    subject: `${title} for ${dayLabel(event.eventDate)}`,
    text: lines(hi(input.clientName), `${lead} A calendar file is attached.`, factText(rows), input.message, access, `Thank you,\n${input.senderName}\n${input.studioName}`),
    html: layout(
      title,
      `${para(esc(hi(input.clientName)))}${para(`${esc(lead)} A calendar file is attached so you can add it to your calendar.`, true)}${facts(rows)}${input.message ? quote(input.message) : ""}${note(`${esc(access)} You can see everything that is arriving, and when, on your project home page.`)}`,
      { eyebrow: eventKindLabels[event.kind as EventKind] ?? "Delivery", preheader: `${event.title}, ${when(event)}` },
    ),
  };
}

// ----- Enquiries from the website -----

/** The rooms as a short list, such as "Living, Kitchen and Main Bedroom". */
const roomsText = (rooms: string[]) => listText(rooms);
const excerpt = (text: string, max = 160) => preview(text, max);

/** Every answer the person gave on the enquiry form, for the studio. */
export function enquiryAnswers(e: Enquiry): [string, string | null | undefined][] {
  return [
    ["Name", e.fullName],
    ["Email", e.email],
    ["Mobile", e.mobile ? formatAuPhone(e.mobile) : null],
    ["Suburb", e.suburb],
    ["Project Type", projectTypeLabel(e.projectType)],
    ["Rooms", e.rooms.length ? roomsText(e.rooms) : null],
    ["Budget", budgetRangeLabel(e.budgetRange)],
    ["Timing", timingLabel(e.timing)],
    ["Heard About Us", heardFromLabel(e.heardFrom)],
    ["News and Offers", e.marketingConsent ? "Yes, ticked the box" : "No"],
    ["Sent From", e.context?.pageUrl],
  ];
}

/** Tells a studio admin about a new enquiry, with every answer and a way into the lead. Replies go to the enquirer. */
export function enquiryNoticeEmail(input: { adminName: string; studioName: string; enquiry: Enquiry; link: string }): BuiltEmail {
  const e = input.enquiry;
  const them = firstName(e.fullName);
  const lead = `${e.fullName} sent an enquiry through the ${input.studioName} website. It is saved in your leads, and their answers are below.`;
  const reply = `Reply to this email to write straight back to ${them}.`;
  return {
    subject: `New Enquiry From ${e.fullName}`,
    text: lines(hi(input.adminName), lead, factText(enquiryAnswers(e)), `Their message:\n${e.message}`, `Open the lead:\n${input.link}`, reply),
    html: layout(
      `New Enquiry From ${e.fullName}`,
      `${para(esc(hi(input.adminName)))}${para(esc(lead), true)}${facts(enquiryAnswers(e), { title: "Their Answers" })}${subhead("Their Message")}${quote(e.message)}${button(input.link, "Open the Lead", { fallback: true })}${note(esc(reply))}`,
      { eyebrow: "New Lead", preheader: `${projectTypeLabel(e.projectType) ?? "An enquiry"}${e.suburb ? ` in ${e.suburb}` : ""}. ${excerpt(e.message, 70)}` },
    ),
  };
}

/**
 * Thanks the person who enquired, in the studio's name: what they asked about, what happens next and how to reach
 * the studio. replyWithin is said only when the studio has stated one. The message is never echoed back in full.
 */
export function enquiryAcknowledgementEmail(input: {
  enquiry: Pick<Enquiry, "fullName" | "projectType" | "suburb" | "rooms" | "timing" | "message">;
  studioName: string;
  contact: { phone?: string | null; email?: string | null };
  projectsUrl: string;
  canReply: boolean;
  replyWithin?: string | null;
}): BuiltEmail {
  const e = input.enquiry;
  const first = firstName(e.fullName);
  const thanks = `Thank you for getting in touch with ${input.studioName}. Your enquiry has reached us safely, and we are looking forward to hearing more about your home.`;
  const asked: [string, string | null | undefined][] = [
    ["Project", e.projectType && e.projectType !== "not_sure" ? projectTypeLabel(e.projectType) : null],
    ["Suburb", e.suburb],
    ["Rooms", e.rooms.length ? roomsText(e.rooms) : null],
    ["Timing", timingLabel(e.timing)],
    ["Your Note", excerpt(e.message)],
  ];
  const within = input.replyWithin?.trim();
  const next = `One of our designers will read through your enquiry and contact you to talk about what you have in mind. ${within ? `We aim to reply within ${within}.` : "We will be in touch shortly."}`;
  const phone = input.contact.phone ? formatAuPhone(input.contact.phone) : null;
  const email = input.contact.email?.trim() || null;
  const reach: [string, string | null][] = [["Phone", phone], ["Email", email]];
  const reply = input.canReply ? "If anything else comes to mind before then, simply reply to this email." : null;
  const browse = "In the meantime, you are welcome to look through some of our recent projects.";
  return {
    subject: `Thank You for Your Enquiry, ${first}`,
    text: lines(`Hi ${first},`, thanks, factText(asked) ? `What you told us:\n${factText(asked)}` : null, next, reply, phone || email ? `To reach us:\n${factText(reach)}` : null, `${browse}\n${input.projectsUrl}`, `Warm regards,\n${input.studioName}`),
    html: layout(
      "Thank You for Getting in Touch",
      `${para(`Hi ${esc(first)},`)}${para(esc(thanks), true)}${facts(asked, { title: "What You Told Us" })}${subhead("What Happens Next")}${para(esc(next), !reply)}${reply ? para(esc(reply), true) : ""}${facts(reach, { title: "To Reach Us" })}${para(esc(browse), true, 32)}${button(input.projectsUrl, "View Our Projects")}${para(`Warm regards,<br>${esc(input.studioName)}`, true, 32)}`,
      { eyebrow: "Enquiry Received", preheader: `Thank you, ${first}. Your enquiry has reached us and we will be in touch shortly.` },
    ),
  };
}

// ----- Messages one person writes to another -----

/** Project mail and supplier emails: the person's own words, a signature, any earlier message quoted underneath. */
export function personalEmail(input: { bodyHtml: string; bodyText: string; subject?: string }): string {
  return letter(input.bodyHtml, { preheader: preview(input.bodyText), title: input.subject });
}

/** A supplier request (a stock check, a purchase order or a claim), written by the studio as plain text. */
export function supplierOrderEmail(input: { subject: string; body: string }): BuiltEmail {
  const html = esc(input.body)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return { subject: input.subject, text: input.body, html: personalEmail({ bodyHtml: html, bodyText: input.body, subject: input.subject }) };
}

export function testEmail(input: { name: string; fromAddress: string | null; replyNote: string | null }): { subject: string; body: string } {
  const body = `${hi(input.name)}\n\nThis is a test from Studio Anju. If it arrived, project mail can be sent from ${input.fromAddress ?? "the Studio Anju address"}.${input.replyNote ? `\n\n${input.replyNote}` : ""}`;
  return { subject: "Test Email From Studio Anju", body };
}
