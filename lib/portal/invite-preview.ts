// The portal invite email exactly as the client gets it: from line, subject and the finished message with the
// studio's name and footer. Pure, so the Portal page's live preview, Send Me a Test and the tests all share it,
// and what is previewed is what is sent.

import { applyFooter, senderLabel, type SenderIdentity } from "@/lib/email/footer";
import { requireKind, reasonLine } from "@/lib/email/kinds";
import { assetOrigin } from "@/lib/email/layout";
import { portalInviteEmail } from "@/lib/email/templates";

export type InvitePreviewInput = {
  /** The name typed into Give Someone Access. Blank greets them as "there". */
  name: string;
  studioName: string;
  projectNames: string[];
  /** The app's public address, for the sign in link. */
  origin: string;
  /** Who the footer says the email is from: the studio's own details from Settings. */
  identity: SenderIdentity;
  /** The platform's sending address, such as "Studio Anju <no-reply@studioanju.com.au>". */
  platformFrom: string;
  /** Points pictures at this app instead of the live site, for a preview inside the app. */
  localAssets?: boolean;
};

export type InvitePreview = { from: string; subject: string; html: string; text: string };

/** The from line mail apps show: the studio's name with the platform's sending address, as sendEmail sends it. */
export function inviteFromLine(studioName: string, platformFrom: string): string {
  const address = platformFrom.match(/<([^>]+)>/)?.[1] ?? platformFrom.trim();
  const name = studioName.replace(/[<>"]/g, "").trim();
  return name ? `${name} <${address}>` : platformFrom;
}

/** Builds the portal invite for one person, finished with the studio's footer, ready to show or send. */
export function buildInvitePreview(input: InvitePreviewInput): InvitePreview {
  const kind = requireKind("portal_invite");
  const name = input.name.trim().slice(0, 120);
  const built = portalInviteEmail({ name, studioName: input.studioName, projectNames: input.projectNames, link: `${input.origin.replace(/\/$/, "")}/sign-in` });
  const finished = applyFooter({ html: built.html, text: built.text }, { identity: input.identity, reason: reasonLine(kind, input.studioName), sender: senderLabel(kind, input.studioName) });
  return {
    from: inviteFromLine(input.studioName, input.platformFrom),
    subject: built.subject,
    html: input.localAssets ? finished.html.replaceAll(`${assetOrigin}/brand/`, "/brand/") : finished.html,
    text: finished.text,
  };
}
