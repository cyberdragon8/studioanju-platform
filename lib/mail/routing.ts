// Decides where an inbound email belongs. The order is fixed and tested:
//   1. a thread token in a To or Cc address (including the older orders+token supplier address),
//   2. the In-Reply-To and References message ids,
//   3. a project address such as ad-0042@ it was sent or copied to, then the [AD-0042] code in the subject,
//   4. the sender, when they are a known client, supplier or trade contact on exactly one active project, and the
//      sender's domain vouched for the From address (see authentication.ts),
//   5. otherwise Needs Sorting, for a person to file. Mail that would have been filed by a sender who could not be
//      confirmed is marked, so the person sorting it is warned.
// Mail that cannot be tied to any studio is ignored. The database lookups are passed in, so this file stays pure.

import { parseInboundAddress, parseMailbox, parseMessageIds } from "./address";
import { codeFromSubject } from "./codes";

export type RouteVia = "token" | "legacy" | "headers" | "subject" | "project_address" | "sender" | "sorting";

export type RouteDecision =
  | { ignored: true }
  | {
      ignored?: false;
      studioId: string;
      via: RouteVia;
      /** An existing thread to add the message to. */
      threadId?: string;
      /** A supplier request with no thread yet, from before project mail. A thread is made for it. */
      supplierRequestId?: string;
      projectId?: string;
      /** The mail came in through a project or studio address, so it may be a BCC or a forward from the studio. */
      viaStudioAddress: boolean;
      /** The From address matched a known contact but could not be confirmed, so it was not used to file the mail. */
      senderUnverified?: true;
    };

export type RouteLookups = {
  threadByToken(token: string): Promise<{ id: string; studioId: string } | null>;
  supplierRequestByToken(token: string): Promise<{ id: string; studioId: string } | null>;
  studioByDomain(domain: string): Promise<string | null>;
  studioBySlug(slug: string): Promise<string | null>;
  /** The thread holding any of these message ids. Limited to the studio when it is known. */
  threadByMessageIds(ids: string[], studioId: string | null): Promise<{ id: string; studioId: string } | null>;
  projectByCode(studioId: string, code: string): Promise<string | null>;
  /** The active projects this address is a known contact on. */
  projectsForSender(studioId: string, email: string): Promise<string[]>;
};

/**
 * `to` should include every address the provider says it was received for, so a blind copy is seen.
 * `senderVerified` is true only when the From address passed the checks in authentication.ts. Left out, the
 * sender is treated as unconfirmed.
 */
export type InboundEnvelope = { from: string; to: string[]; cc: string[]; subject: string; inReplyTo?: string | null; references?: string | null; senderVerified?: boolean };

export async function routeInbound(mail: InboundEnvelope, domains: { shared: string | null; own: string[] }, lookups: RouteLookups): Promise<RouteDecision> {
  const targets = [...mail.to, ...mail.cc].map((a) => parseInboundAddress(a, domains)).filter((t) => t !== null);

  // 1. A thread token. The newer thread address first, then the older supplier request address.
  for (const t of targets) {
    if (t.kind !== "thread" && t.kind !== "legacy") continue;
    const thread = await lookups.threadByToken(t.token);
    if (thread) return { studioId: thread.studioId, via: t.kind === "thread" ? "token" : "legacy", threadId: thread.id, viaStudioAddress: false };
    if (t.kind === "legacy") {
      const request = await lookups.supplierRequestByToken(t.token);
      if (request) return { studioId: request.studioId, via: "legacy", supplierRequestId: request.id, viaStudioAddress: false };
    }
  }

  // Which studio the mail was sent to, from its own reply domain or a studio or project address.
  let studioId: string | null = null;
  let projectCode: string | null = null;
  let viaStudioAddress = false;
  for (const t of targets) {
    let found: string | null = null;
    if (t.kind === "project" || t.kind === "studio") {
      found = t.slug ? await lookups.studioBySlug(t.slug) : await lookups.studioByDomain(t.domain);
      if (found) viaStudioAddress = true;
    } else if (domains.own.includes(t.domain)) {
      found = await lookups.studioByDomain(t.domain);
    }
    if (found && !studioId) studioId = found;
    if (found && found === studioId && t.kind === "project" && !projectCode) projectCode = t.code;
  }

  // 2. The message ids it answers. These are unique, so they can find the studio on their own.
  const ids = [...parseMessageIds(mail.inReplyTo), ...parseMessageIds(mail.references).reverse()];
  if (ids.length) {
    const thread = await lookups.threadByMessageIds(ids, studioId);
    if (thread) return { studioId: thread.studioId, via: "headers", threadId: thread.id, viaStudioAddress };
  }

  if (!studioId) return { ignored: true };

  // 3. A project address it was sent, copied or blind copied to, which is as explicit as a code, then the
  // project code in the subject.
  if (projectCode) {
    const projectId = await lookups.projectByCode(studioId, projectCode);
    if (projectId) return { studioId, via: "project_address", projectId, viaStudioAddress };
  }
  const subjectCode = codeFromSubject(mail.subject);
  if (subjectCode) {
    const projectId = await lookups.projectByCode(studioId, subjectCode);
    if (projectId) return { studioId, via: "subject", projectId, viaStudioAddress };
  }

  // 4. A sender the studio knows on exactly one active project, when the From address could be confirmed. A From
  // address is easy to forge, so an unconfirmed one goes to a person with a warning instead.
  const sender = parseMailbox(mail.from);
  if (sender) {
    const projects = [...new Set(await lookups.projectsForSender(studioId, sender.email))];
    if (projects.length === 1) {
      if (mail.senderVerified === true) return { studioId, via: "sender", projectId: projects[0], viaStudioAddress };
      return { studioId, via: "sorting", viaStudioAddress, senderUnverified: true };
    }
  }

  // 5. A person files it.
  return { studioId, via: "sorting", viaStudioAddress };
}
