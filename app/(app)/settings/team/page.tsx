import { Check, Minus, UserRound, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { StudioClientLogins } from "@/components/clients/studio-client-logins";
import { TeamLearnProgress } from "@/components/learn/team-progress";
import { SectionTabs } from "@/components/section/section-tabs";
import { SettingsCard } from "@/components/settings/kit";
import { SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { cn } from "@/lib/utils";
import { actionLabels, allActions, can, permissionsFor, roleLabels, type StudioRole } from "@/lib/auth/permissions";
import { deviceLabel, locationLabel } from "@/lib/auth/device";
import { loadStudioClientLogins } from "@/lib/portal/logins";
import { resolveTab, tabHref } from "@/lib/section/tabs";
import { requirePermission } from "@/lib/auth/session";
import { formatTimestamp } from "@/lib/format";
import { dayHeading, feedLine, personName, showInFeed, snapshotOf } from "@/lib/team/people";
import { loadMembers, loadTeamPanels, recentTeamActivity, teamActivityLabels } from "@/lib/team/queries";
import { teamProgress } from "@/lib/learn/queries";
import { memberStatus, relativeTime } from "@/lib/team/rules";
import { activityFor, activitySentence, asDeviceType, signInRow, upperFirst } from "@/lib/team/view";
import { ActivityFeed, type FeedItem } from "./activity-feed";
import { InviteTeamMember, TeamList, type TeamRow } from "./team-forms";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Team" };

const DAY = 24 * 60 * 60 * 1000;
// A list or table that runs to the edges of its card, under a hairline.
const flush = "-mx-5 -mb-5 border-t border-border/70 sm:-mx-6";
const roles: StudioRole[] = ["studio_admin", "designer", "client"];
const tabs = ["team", "clients"] as const;

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ open?: string; tab?: string; project?: string }> }) {
  const ctx = await requirePermission("studio.manage_team");
  const [everyone, activity, { open, tab: tabParam, project }, learning] = await Promise.all([loadMembers(ctx.studio.id), recentTeamActivity(ctx.studio.id, 60), searchParams, teamProgress(ctx.studio.id)]);
  const tab = resolveTab(tabParam, tabs);
  const clientLogins = tab === "clients" ? await loadStudioClientLogins(ctx.studio.id) : [];
  const clientProjects = [...new Map(clientLogins.flatMap((c) => c.projects).map((p) => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const now = new Date();
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const staff = everyone.filter((m) => m.role !== "client").sort(byName);
  const clients = everyone.filter((m) => m.role === "client").sort(byName);
  // What each person's row shows when it is opened, read for the whole team at once.
  const panels = await loadTeamPanels(ctx.studio.id, tab === "team" ? staff.map((m) => m.userId) : []);
  const adminCount = staff.filter((m) => m.role === "studio_admin").length;

  const rows: TeamRow[] = staff.map((m) => ({
    membershipId: m.membershipId,
    userId: m.userId,
    name: m.name,
    email: m.email,
    role: m.role as TeamRow["role"],
    isYou: m.userId === ctx.user.id,
    status: memberStatus(m.lastSeen, now),
    lastActive: m.lastSeen ? upperFirst(relativeTime(m.lastActive ?? m.lastSeen, now)) : "Never",
    lastSignIn: m.lastSignIn
      ? {
          ago: relativeTime(m.lastSignIn.at, now),
          device: deviceLabel(m.lastSignIn.browser, m.lastSignIn.os, m.lastSignIn.deviceType),
          deviceType: asDeviceType(m.lastSignIn.deviceType),
          location: locationLabel(m.lastSignIn.city, m.lastSignIn.country),
        }
      : null,
    passkeys: m.passkeys,
    sessions: m.activeSessions,
    panel: {
      addedLine: (() => {
        const added = panels.added.find((a) => a.targetId === m.userId);
        return added ? `Added by ${added.actorName ?? "a former member"} on ${formatTimestamp(added.at)}` : `In the studio since ${formatTimestamp(m.joinedAt)}`;
      })(),
      signIns: (panels.signIns.get(m.userId) ?? []).map((e) => signInRow(e, now)),
      passkeys: panels.keys.filter((k) => k.userId === m.userId).map((k, i) => ({ id: k.id, name: k.name?.trim() || `Passkey ${i + 1}`, added: k.createdAt ? formatTimestamp(k.createdAt) : null })),
      activity: activityFor(panels.activity, m.userId).map((a) => ({ id: a.id, text: activitySentence({ ...a, actorName: personName(a.actorName, snapshotOf(a.meta, "actor"), a.actorId != null) }, m.userId, roleLabels), when: `${formatTimestamp(a.at)}, ${relativeTime(a.at, now)}` })),
      blocked: m.userId === ctx.user.id ? "You cannot remove yourself. Ask another studio admin." : m.role === "studio_admin" && adminCount <= 1 ? "A studio needs at least one studio admin, so the only studio admin cannot be removed." : null,
    },
  }));
  // Changes made by or about test accounts are left out for real people. See showInFeed.
  const feed: FeedItem[] = activity
    .map((a) => feedLine(a, teamActivityLabels, roleLabels))
    .filter((line) => showInFeed(line.emails, ctx.user.email))
    .map((line) => ({ id: line.id, kind: line.kind, actor: line.actor, verb: line.verb, subject: line.subject, rest: line.rest, day: dayHeading(line.at, now), time: upperFirst(relativeTime(line.at, now)) }));

  const admins = staff.filter((m) => m.role === "studio_admin").length;
  const designers = staff.filter((m) => m.role === "designer").length;
  const clientsWithAccess = clients.filter((m) => m.projects.length).length;
  const recent = everyone.filter((m) => m.lastSignInAt && now.getTime() - m.lastSignInAt.getTime() < 7 * DAY).length;
  const noPasskey = staff.filter((m) => m.passkeys === 0).length;
  const invited = rows.filter((r) => r.status === "invited").length;

  return (
    <SettingsPage>
      <SettingsHeader title="Team" intro="Who works in your studio, what each person can do, and how they sign in." route="/settings/team" />

      <dl className="rise mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border/70 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Members", value: staff.length, sub: invited ? `${invited} not signed in yet` : "All signed in" },
          { label: "Studio Admins", value: admins, sub: "Team, branding, accounts" },
          { label: "Designers", value: designers, sub: "Projects and costs" },
          { label: "Clients", value: clientsWithAccess, sub: `with access, of ${clients.length}` },
          { label: "Active This Week", value: recent, sub: `of ${everyone.length} people` },
          { label: "Without a Passkey", value: noPasskey, sub: noPasskey ? "email codes only" : "Everyone has one", warn: noPasskey > 0 },
        ].map((f) => (
          <div key={f.label} className="bg-card px-4 py-4 sm:px-5">
            <dt className="text-xs font-medium text-muted-foreground">{f.label}</dt>
            <dd className={cn("mt-1 font-heading text-[1.75rem] leading-none tabular-nums lining-nums", f.warn && "text-clay")}>{f.value}</dd>
            <p className="mt-1.5 truncate text-xs text-muted-foreground">{f.sub}</p>
          </div>
        ))}
      </dl>

      <SectionTabs
        label="Team sections"
        current={tab}
        sticky={false}
        className="mb-6"
        items={[
          { key: "team", label: "Team", href: tabHref("/settings/team", "team", tabs), icon: <Users /> },
          { key: "clients", label: "Clients", href: tabHref("/settings/team", "clients", tabs), icon: <UserRound />, count: clients.length },
        ]}
      />

      {tab === "clients" ? (
        <SettingsCard
          title="Client Sign Ins"
          line="Every client who can sign in to the portal, across all projects."
          explain={<p>Give, resend and remove access for one project on that project&apos;s Portal page. Here you can sign a client out everywhere, remove their passkeys or remove all their access at once.</p>}
          className="overflow-hidden"
        >
          <div className={flush} data-guide="team.clients">
            <StudioClientLogins people={clientLogins} projects={clientProjects} project={project ?? null} canAdmin={can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team")} />
          </div>
        </SettingsCard>
      ) : (
      <div className="grid gap-6">
        <SettingsCard title="Team" line="Designers and studio admins. Select a person to see their access and security." className="overflow-hidden">
          <div className={flush}>
            <TeamList members={rows} initialOpen={open ?? null} />
          </div>
        </SettingsCard>

        <TeamLearnProgress people={learning.filter((p) => p.role !== "client") as { id: string; name: string; role: StudioRole; records: typeof learning[number]["records"] }[]} />

        <div className="grid items-start gap-6 xl:grid-cols-2">
          <SettingsCard title="Add a Team Member" line="They sign in with a code sent by email. There is no password.">
            <InviteTeamMember taken={staff.map((m) => m.email.toLowerCase())} />
          </SettingsCard>

          <SettingsCard title="Recent Team Activity" line="People added or removed, sign outs, roles and passkeys." className="overflow-hidden">
            <div className={flush}>
              <ActivityFeed items={feed} />
            </div>
          </SettingsCard>
        </div>

        <SettingsCard title="Roles and Permissions" line="What each role can do. Roles are fixed so everyone knows where they stand." className="overflow-hidden">
          <div className={flush}>
          <div className="overflow-x-auto">
            <table aria-label="Roles and permissions" className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr>
                  <th scope="col" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground sm:pl-6">
                    Permission
                  </th>
                  {roles.map((r) => (
                    <th key={r} scope="col" className="w-32 px-4 py-3 text-center text-xs font-medium text-muted-foreground">
                      {roleLabels[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {allActions.map((action) => (
                  <tr key={action}>
                    <th scope="row" className="px-5 py-3 text-left font-normal sm:pl-6">
                      <span className="block font-medium">{actionLabels[action].name}</span>
                      <span className="block text-muted-foreground">{actionLabels[action].detail}</span>
                    </th>
                    {roles.map((r) => (
                      <td key={r} className="px-4 py-3 text-center">
                        {permissionsFor(r).includes(action) ? (
                          <>
                            <Check aria-hidden className="mx-auto size-4 text-foreground" strokeWidth={2} />
                            <span className="sr-only">Yes</span>
                          </>
                        ) : (
                          <>
                            <Minus aria-hidden className="mx-auto size-4 text-muted-foreground/60" strokeWidth={1.7} />
                            <span className="sr-only">No</span>
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border/70 px-5 py-4 text-sm text-muted-foreground sm:px-6">
            Clients only see client prices. Trade cost, supplier discounts and studio margin are hidden from them everywhere. See{" "}
            <Link href="/help/roles-and-permissions" className="underline underline-offset-4">
              Roles and Permissions
            </Link>{" "}
            in Help.
          </p>
          </div>
        </SettingsCard>
      </div>
      )}
    </SettingsPage>
  );
}
