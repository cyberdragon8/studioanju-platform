// Who did a team or security change, and to whom, as the Team page names them. Each audit entry keeps a copy of
// both people's names and emails when it is written, so an entry still reads properly after someone is deleted.
// Pure, so it is unit tested.

export type PersonSnapshot = { name?: string | null; email?: string | null };

/** The names and emails to keep in an audit entry's meta. Missing people and blank values are left out. */
export function peopleMeta(actor: PersonSnapshot | null | undefined, subject: PersonSnapshot | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (key: string, value: string | null | undefined) => {
    const text = value?.trim();
    if (text) out[key] = text;
  };
  put("actorName", actor?.name);
  put("actorEmail", actor?.email);
  put("subjectName", subject?.name);
  put("subjectEmail", subject?.email);
  return out;
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** The actor or subject kept in an entry's meta. */
export function snapshotOf(meta: Record<string, unknown> | null | undefined, who: "actor" | "subject"): { name: string | null; email: string | null } {
  return { name: text(meta?.[`${who}Name`]), email: text(meta?.[`${who}Email`]) };
}

/**
 * The name to show for a person in an entry: their name today when they still exist, otherwise the name kept when
 * the entry was written, marked as no longer on the team. Null only when nothing at all is known.
 */
export function personName(live: string | null | undefined, kept: { name: string | null; email: string | null }, idKnown: boolean): string | null {
  if (live) return live;
  const name = kept.name ?? kept.email;
  if (name) return `${name}, no longer on the team`;
  return idKnown ? "A former member" : null;
}

/** Test accounts, such as those the automated checks create, use addresses ending in .test. */
export const isTestEmail = (email: string | null | undefined) => Boolean(email && /\.test$/i.test(email.trim()));

/**
 * Whether an entry belongs in a studio's activity feed. Entries made by or about test accounts are hidden from
 * real people. Someone signed in with a test account still sees them, so a test studio's feed can be checked.
 */
export function showInFeed(emails: (string | null | undefined)[], viewerEmail: string | null | undefined): boolean {
  if (isTestEmail(viewerEmail)) return true;
  return !emails.some(isTestEmail);
}

export type FeedKind = "added" | "removed" | "key" | "signout" | "shield";

export type FeedSource = {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail?: string | null;
  targetId: string | null;
  targetName: string | null;
  targetEmail?: string | null;
  meta: Record<string, unknown> | null;
  at: Date;
};

export type FeedLine = { id: string; kind: FeedKind; actor: string; verb: string; subject: string | null; rest: string; emails: (string | null)[]; at: Date };

const kinds: Record<string, FeedKind> = {
  "team.member_added": "added",
  "team.member_removed": "removed",
  "security.passkey_added": "key",
  "security.passkey_removed": "key",
  "security.passkeys_removed": "key",
  "team.client_access_removed": "removed",
  "security.sessions_revoked": "signout",
  "security.session_revoked": "signout",
};

/**
 * One entry of the Recent Team Activity feed in parts, so the names can be set in bold: "Parker Manager", "added",
 * "Tessa Trialled", " as Designer". Names come from the people as they are today, or from the copy the entry kept.
 */
export function feedLine(entry: FeedSource, labels: Record<string, string>, roleNames: Record<string, string>): FeedLine {
  const keptActor = snapshotOf(entry.meta, "actor");
  const keptSubject = snapshotOf(entry.meta, "subject");
  const own = entry.action.startsWith("security.") && entry.actorId != null && entry.actorId === entry.targetId;
  const role = (key: unknown) => (typeof key === "string" ? (roleNames[key] ?? key) : null);
  const rest =
    entry.action === "team.role_changed" && role(entry.meta?.to)
      ? ` to ${role(entry.meta?.to)}`
      : entry.action === "team.member_added" && role(entry.meta?.role)
        ? ` as ${role(entry.meta?.role)}`
        : entry.action === "security.sessions_revoked"
          ? " everywhere"
          : "";
  return {
    id: entry.id,
    kind: kinds[entry.action] ?? "shield",
    actor: personName(entry.actorName, keptActor, entry.actorId != null) ?? "Someone",
    verb: labels[entry.action] ?? entry.action,
    subject: own ? null : (personName(entry.targetName, keptSubject, entry.targetId != null) ?? "someone"),
    rest: own ? ` their own account${rest}` : rest,
    emails: [entry.actorEmail ?? keptActor.email, entry.targetEmail ?? keptSubject.email],
    at: entry.at,
  };
}

const brisbaneDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(at);

/** The heading of the day an entry falls on, in Brisbane time: Today, Yesterday, or the date. */
export function dayHeading(at: Date, now: Date): string {
  const day = brisbaneDay(at);
  if (day === brisbaneDay(now)) return "Today";
  if (day === brisbaneDay(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(at);
}
