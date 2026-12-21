// The footer every email carries: who sent it, how to reach them, why the person is receiving it, the Privacy
// Policy, Terms of Use and a way to get in touch and, for an optional message, how to stop it. Built in one place
// and added by sendEmail, so no sender can leave it out. Pure.
//
// It follows the Spam Act 2003 (Cth) and the US CAN-SPAM Act: every message names the sender and how to reach
// them, and every optional message carries a working unsubscribe link that takes effect straight away.

import { reasonLine, type Audience, type MessageKind } from "./kinds";

export type SenderIdentity = {
  /** The business name, usually the legal name. */
  name: string;
  /** The name people know the business by, shown after the legal name when it adds something. */
  tradingName?: string | null;
  abn?: string | null;
  /** A postal or street address. */
  address?: string | null;
  email?: string | null;
  phone?: string | null;
};

/** Absolute links shown along the bottom of the footer. Any left empty is left out. */
export type FooterLinks = {
  privacy?: string | null;
  terms?: string | null;
  /** Usually a mailto: link to the sender's contact email. */
  contact?: string | null;
  /** Where a person with an account turns each optional email on or off. Only on optional emails. */
  preferences?: string | null;
};

/** sender: the studio's name, shown at the top of a laid out email when the studio is the sender. */
export type Footer = { identity: SenderIdentity; reason: string; unsubscribeUrl?: string | null; sender?: string | null; links?: FooterLinks };

/** Where layout() leaves room for the footer. sendEmail swaps it for the real thing. */
export const FOOTER_SLOT = "<!--message-footer-->";
/** Where layout() leaves room for the studio's name beside the wordmark, filled when a studio is the sender. */
export const SENDER_SLOT = "<!--message-sender-->";

const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** An ABN as it is usually written: 12 345 678 901. Anything that is not eleven digits is left as typed. */
export function formatAbn(abn: string | null | undefined): string {
  const digits = clean(abn).replace(/\D/g, "");
  return digits.length === 11 ? `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}` : clean(abn);
}

/**
 * The studio's name shown beside the wordmark when a studio is the sender. Left out when it would only repeat the
 * wordmark, or when the studio is not known.
 */
export function senderLabel(kind: { sender: string }, studioName: string): string | null {
  if (kind.sender !== "studio" || studioName === "your studio") return null;
  return studioName.replace(/\s+/g, "").toLowerCase() === "studioanju" ? null : studioName;
}

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The business name, with its trading name when that is not already part of it. */
function businessName(identity: SenderIdentity): string {
  const name = clean(identity.name);
  const trading = clean(identity.tradingName);
  if (!trading || !name) return name || trading;
  return squash(name).includes(squash(trading)) || squash(trading).includes(squash(name)) ? name : `${name} trading as ${trading}`;
}

/** The lines that say who sent the message. The name is always there. */
export function identityLines(identity: SenderIdentity): string[] {
  const abn = formatAbn(identity.abn);
  const contact = [clean(identity.email), clean(identity.phone)].filter(Boolean).join(" or ");
  return [`${businessName(identity)}${abn ? `, ABN ${abn}` : ""}`, clean(identity.address), contact ? `Contact: ${contact}` : ""].filter(Boolean);
}

/** The footer's links in the order they are shown, each with its label. Empty ones are left out. */
export function footerLinkList(footer: Footer): { label: string; href: string; text: boolean }[] {
  const l = footer.links ?? {};
  return [
    // A mailto link adds nothing to the text version, which already shows the address on the Contact line.
    { label: "Manage Email Preferences", href: clean(l.preferences), text: true },
    { label: "Privacy Policy", href: clean(l.privacy), text: true },
    { label: "Terms of Use", href: clean(l.terms), text: true },
    { label: "Contact Us", href: clean(l.contact), text: !clean(l.contact).startsWith("mailto:") },
  ].filter((x) => x.href);
}

export function footerText(footer: Footer): string {
  return [
    "--",
    `Sent by ${identityLines(footer.identity).join("\n")}`,
    clean(footer.reason),
    footer.unsubscribeUrl ? `Unsubscribe from these emails: ${footer.unsubscribeUrl}` : "",
    ...footerLinkList(footer)
      .filter((x) => x.text)
      .map((x) => `${x.label}: ${x.href}`),
  ]
    .filter(Boolean)
    .join("\n");
}

export function footerHtml(footer: Footer): string {
  const [first, ...rest] = identityLines(footer.identity);
  const sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const who = [`Sent by <strong class="sa-muted" style="font-weight:600;color:#6f6a62">${esc(first)}</strong>`, ...rest.map(esc)].join("<br>");
  const why = esc(clean(footer.reason));
  const a = (href: string, label: string) => `<a href="${esc(href)}" class="sa-muted" style="color:#6f6a62;text-decoration:underline">${esc(label)}</a>`;
  const stop = footer.unsubscribeUrl ? `<p style="margin:10px 0 0">${a(footer.unsubscribeUrl, "Unsubscribe")} from these emails.</p>` : "";
  const links = footerLinkList(footer);
  const row = links.length ? `<p style="margin:10px 0 0">${links.map((x) => a(x.href, x.label)).join('<span aria-hidden="true" style="color:#b8b1a6">&nbsp;&nbsp;|&nbsp;&nbsp;</span>')}</p>` : "";
  return `<div data-message-footer class="sa-muted" style="font-family:${sans};font-size:12px;line-height:1.7;color:#8a847a;text-align:left"><p style="margin:0">${who}</p><p style="margin:10px 0 0">${why}</p>${stop}${row}</div>`;
}

/**
 * Puts the footer into an email. A message built with layout() has a slot for it. Anything else, such as project
 * mail written by a person, gets it underneath, set apart by a rule.
 */
export function applyFooter(message: { html: string; text: string }, footer: Footer): { html: string; text: string } {
  const html = footerHtml(footer);
  const sender = clean(footer.sender);
  const filled = message.html.replace(SENDER_SLOT, sender ? esc(sender) : "");
  const withFooter = filled.includes(FOOTER_SLOT)
    ? filled.replace(FOOTER_SLOT, html)
    : `${filled}<div style="margin:28px 0 0;padding:14px 0 0;border-top:1px solid #e7e2d9">${html}</div>`;
  return { html: withFooter, text: `${message.text.replace(/\s+$/, "")}\n\n${footerText(footer)}` };
}

// Audiences who sign in, so a link to their own Notifications settings works for them.
const SIGNS_IN: readonly Audience[] = ["studio_user", "client"];

/** The footer's standard links for a kind of message: legal pages on the app, a contact link and, when it helps, preferences. */
export function standardLinks(kind: MessageKind, identity: SenderIdentity, origin: string): FooterLinks {
  const base = origin.replace(/\/$/, "");
  const email = clean(identity.email);
  return {
    privacy: `${base}/privacy`,
    terms: `${base}/terms`,
    contact: /^[^\s@]+@[^\s@]+$/.test(email) ? `mailto:${email}` : null,
    preferences: kind.class === "optional" && kind.audience.every((a) => SIGNS_IN.includes(a)) ? `${base}/settings/notifications` : null,
  };
}

/**
 * The whole footer for one message: the sender, the reason, the standard links and, for an optional message, the
 * unsubscribe link. sendEmail, the previews and the tests all build it here, so what is previewed is what is sent.
 */
export function footerFor(input: { kind: MessageKind; identity: SenderIdentity; studioName: string; origin: string; reason?: string | null; unsubscribeUrl?: string | null }): Footer {
  return {
    identity: input.identity,
    reason: input.reason || reasonLine(input.kind, input.studioName),
    unsubscribeUrl: input.kind.class === "optional" ? (input.unsubscribeUrl ?? null) : null,
    sender: senderLabel(input.kind, input.studioName),
    links: standardLinks(input.kind, input.identity, input.origin),
  };
}
