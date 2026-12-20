// The shared look of every email the platform sends. Pure, so the senders, the preview page and the tests share it.
//
// Built for the mail apps people actually use: Gmail on the web and on phones, Apple Mail on iPhone and Mac, and
// Outlook on Windows and the web. That means tables for layout, every style inline, a 600px column, no web fonts,
// no rounded pills, and a dark scheme that Apple Mail and Outlook can switch to without turning anything
// unreadable. The footer that names the sender, says why the person is receiving it and carries the unsubscribe
// link is put in by sendEmail (see footer.ts), where the kind and the recipient are known.

import { FOOTER_SLOT, SENDER_SLOT } from "./footer";

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// Images in mail must load from a public address. The production domain always serves them.
export const assetOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://app.studioanju.com.au";

/** The colours and type every email shares. Exported for the few senders that lay out their own rows. */
export const tone = {
  ink: "#141311",
  body: "#3a3732",
  muted: "#6f6a62",
  faint: "#8a847a",
  rule: "#e7e2d9",
  paper: "#f4f2ee",
  wash: "#faf8f4",
  card: "#ffffff",
  accent: "#9a3f25",
  serif: "Georgia,'Times New Roman',Times,serif",
  sans: "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif",
} as const;

const { ink, body: bodyInk, muted, rule, paper, wash, card, accent, serif, sans } = tone;

/** A paragraph of body copy. Pass escaped or trusted HTML. last drops the space under it, top adds space above. */
export const para = (html: string, last = false, top = 0) => `<p class="sa-text" style="margin:${top}px 0 ${last ? 0 : 18}px;font-family:${sans};font-size:16px;line-height:1.6;color:${bodyInk}">${html}</p>`;

/** Small grey copy for notes and reassurance. */
export const note = (html: string) => `<p class="sa-muted" style="margin:28px 0 0;font-family:${sans};font-size:14px;line-height:1.6;color:${muted}">${html}</p>`;

/** A short heading inside the body, such as a project's name in a summary. */
export const subhead = (html: string) => `<p class="sa-ink" style="margin:32px 0 10px;font-family:${sans};font-size:17px;font-weight:600;line-height:1.4;color:${ink}">${html}</p>`;

/** A link set in the body copy's colour, underlined. */
export const link = (href: string, label: string) => `<a href="${escapeHtml(href)}" class="sa-ink" style="color:${ink};text-decoration:underline">${escapeHtml(label)}</a>`;

/**
 * The one clear action in a message, as a square button that holds up in Outlook: the colour sits on the table
 * cell, so Outlook on Windows draws it even though it ignores padding on links. fallback adds a plain line with the
 * address underneath, for the messages where the link matters most.
 */
export function button(href: string, label: string, opts: { fallback?: boolean } = {}) {
  const url = escapeHtml(href);
  const btn = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0;border-collapse:separate"><tr>
<td class="sa-btn" align="center" bgcolor="${ink}" style="background:${ink};border-radius:2px;mso-padding-alt:16px 32px">
<a href="${url}" class="sa-btn-a" target="_blank" style="display:inline-block;padding:16px 32px;border-radius:2px;font-family:${sans};font-size:13px;line-height:16px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#ffffff;text-decoration:none">${escapeHtml(label)}</a>
</td></tr></table>`;
  if (!opts.fallback) return btn;
  return `${btn}<p class="sa-muted" style="margin:16px 0 0;font-family:${sans};font-size:13px;line-height:1.6;color:${muted};word-break:break-all">Or open this link: <a href="${url}" class="sa-muted" style="color:${muted};text-decoration:underline">${url}</a></p>`;
}

/** Someone else's words, set apart from ours. */
export const quote = (text: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr><td class="sa-wash" bgcolor="${wash}" style="background:${wash};border-left:2px solid ${accent};padding:16px 20px;font-family:${sans};font-size:15px;line-height:1.6;color:${ink};white-space:pre-line"><span class="sa-ink" style="color:${ink}">${escapeHtml(text)}</span></td></tr></table>`;

/**
 * Key facts as a tidy two column table, such as an invoice number, an amount and a due date. Rows with no value are
 * left out. Values are text, escaped here.
 */
export function facts(rows: [string, string | null | undefined][], opts: { title?: string } = {}) {
  const kept = rows.filter((r): r is [string, string] => Boolean(r[1] && r[1].trim()));
  if (!kept.length) return "";
  const title = opts.title ? `<p class="sa-accent" style="margin:32px 0 10px;font-family:${sans};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:${accent}">${escapeHtml(opts.title)}</p>` : "";
  const body = kept
    .map(
      ([label, value]) =>
        `<tr><td class="sa-muted sa-rule" valign="top" width="38%" style="padding:12px 16px 12px 0;border-top:1px solid ${rule};font-family:${sans};font-size:14px;line-height:1.5;color:${muted}">${escapeHtml(label)}</td><td class="sa-ink sa-rule" valign="top" style="padding:12px 0;border-top:1px solid ${rule};font-family:${sans};font-size:15px;line-height:1.5;font-weight:500;color:${ink};white-space:pre-line">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sa-rule" style="margin:${title ? 0 : 28}px 0 0;border-collapse:collapse;border-bottom:1px solid ${rule}">${body}</table>`;
}

/** A one time code, large and spaced, as one unbroken string so a double click or a long press selects all of it. */
export function codeBlock(code: string, expires = "Expires in 10 minutes") {
  const c = escapeHtml(code);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0"><tr><td class="sa-wash sa-rule" align="center" bgcolor="${wash}" style="background:${wash};border:1px solid ${rule};border-radius:2px;padding:28px 16px 26px">
<p class="sa-accent" style="margin:0;font-family:${sans};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:${accent}">Your Code</p>
<p class="sa-ink" style="margin:12px 0 0;padding-left:12px;font-family:${sans};font-size:40px;line-height:48px;font-weight:600;letter-spacing:12px;color:${ink};-webkit-user-select:all;user-select:all">${c}</p>
<p class="sa-muted" style="margin:12px 0 0;font-family:${sans};font-size:13px;line-height:1.5;color:${muted}">${escapeHtml(expires)}. Double click or press and hold to copy it.</p>
</td></tr></table>`;
}

/** Hidden text that mail apps show beside the subject in the inbox list. Padded so the body does not follow it. */
function preheaderHtml(text: string) {
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(text)}${"&#8199;&#65279;&#847;".repeat(40)}</div>`;
}

// Dark mode. Apple Mail and Outlook on the Mac follow prefers-color-scheme. Outlook on the web marks what it
// recolours with [data-ogsc] (text) and [data-ogsb] (backgrounds). Gmail's apps choose their own colours and cannot
// be steered, so the light colours are kept quiet enough to survive its inversion, and the wordmark carries a thin
// white edge so it still reads when Gmail darkens what is behind it.
const darkBackgrounds = (s: string) => `${s} .sa-bg{background:#151413!important}
${s} .sa-card{background:#1f1d1b!important;border-color:#37332e!important}
${s} .sa-wash{background:#2a2724!important}
${s} .sa-btn{background:#f3efe8!important}`;
const darkText = (s: string) => `${s} .sa-rule{border-color:#37332e!important}
${s} .sa-ink,${s} .sa-ink a{color:#f3efe8!important}
${s} .sa-text{color:#ddd7cd!important}
${s} .sa-muted,${s} .sa-muted a{color:#aaa397!important}
${s} .sa-accent{color:#e39a7f!important}
${s} .sa-btn-a{color:#141311!important}`;
const darkLogo = `.sa-logo-light{display:none!important}
.sa-logo-dark{display:block!important;max-height:none!important;overflow:visible!important}`;

const css = `:root{color-scheme:light dark;supported-color-schemes:light dark}
body{margin:0!important;padding:0!important;width:100%!important}
@media (max-width:520px){.sa-outer{padding:24px 12px 36px!important}.sa-card{padding:32px 24px 32px!important}.sa-title{font-size:26px!important;line-height:1.25!important}.sa-head{padding:0 4px 20px!important}}
@media (prefers-color-scheme:dark){${darkBackgrounds("")}
${darkText("")}
${darkLogo}}
${darkBackgrounds("[data-ogsb]")}
${darkText("[data-ogsc]")}`;

function shell(input: { title: string; preheader: string; inner: string; bg: string }) {
  return `<!doctype html>
<html lang="en-AU" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(input.title)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>table,td,p,a,h1{font-family:Arial,sans-serif!important}</style><![endif]-->
<style>${css}</style></head>
<body class="sa-bg" style="margin:0;padding:0;background:${input.bg};-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">${preheaderHtml(input.preheader)}
${input.inner}
</body></html>`;
}

/**
 * The look of every platform email: the wordmark above a white card on a warm background, a serif title, the body,
 * then the footer under a hairline. eyebrow is a short label over the title, such as "Sign In". preheader is the
 * line mail apps show beside the subject, and every email has one.
 */
export function layout(title: string, body: string, opts: { preheader: string; eyebrow?: string }) {
  const eyebrow = opts.eyebrow ? `<p class="sa-accent" style="margin:0 0 16px;font-family:${sans};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:${accent}">${escapeHtml(opts.eyebrow)}</p>` : "";
  const logo = `${assetOrigin}/brand/studio-anju-logo-email.png`;
  const logoDark = `${assetOrigin}/brand/studio-anju-logo-white.png`;
  const inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sa-bg" bgcolor="${paper}" style="background:${paper}"><tr><td class="sa-outer" align="center" style="padding:40px 16px 48px">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td class="sa-head" style="padding:0 4px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle"><img class="sa-logo-light" src="${logo}" width="140" height="36" alt="Studio Anju" style="display:block;border:0;outline:none;width:140px;height:36px;font-family:${serif};font-size:20px;color:${ink}"><!--[if !mso]><!--><img class="sa-logo-dark" src="${logoDark}" width="138" height="34" alt="Studio Anju" style="display:none;max-height:0;overflow:hidden;border:0;outline:none;width:138px;height:34px"><!--<![endif]--></td>
<td valign="middle" align="right" class="sa-muted" style="font-family:${sans};font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${muted}">${SENDER_SLOT}</td>
</tr></table>
</td></tr>
<tr><td class="sa-card" bgcolor="${card}" style="background:${card};border:1px solid ${rule};border-radius:2px;padding:48px 48px 44px">
${eyebrow}<h1 class="sa-title sa-ink" style="margin:0 0 20px;font-family:${serif};font-size:30px;line-height:1.2;font-weight:400;color:${ink}">${escapeHtml(title)}</h1>
${body}
</td></tr>
<tr><td style="padding:36px 8px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="sa-rule" style="border-top:1px solid #d9d3c8;font-size:0;line-height:0;height:1px">&nbsp;</td></tr></table></td></tr>
<tr><td style="padding:20px 8px 0">${FOOTER_SLOT}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>`;
  return shell({ title, preheader: opts.preheader, inner, bg: paper });
}

/**
 * A message one person wrote to another, such as project mail or a supplier order: plain and personal, with no
 * wordmark or card, set in the same type and column, and the same footer under a hairline. html is trusted.
 */
export function letter(html: string, opts: { preheader: string; title?: string }) {
  const inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sa-bg" bgcolor="${card}" style="background:${card}"><tr><td class="sa-outer" align="left" style="padding:24px 16px 36px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td class="sa-text" style="font-family:${sans};font-size:16px;line-height:1.6;color:${ink}">${html}</td></tr>
<tr><td style="padding:32px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="sa-rule" style="border-top:1px solid ${rule};font-size:0;line-height:0;height:1px">&nbsp;</td></tr></table></td></tr>
<tr><td style="padding:16px 0 0">${FOOTER_SLOT}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>`;
  return shell({ title: opts.title ?? "", preheader: opts.preheader, inner, bg: card });
}

/** The first words of a message, on one line, for a preheader. */
export function preview(text: string, max = 110) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).replace(/\s+\S*$/, "")}...` : line;
}
