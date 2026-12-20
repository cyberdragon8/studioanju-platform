import { and, count, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { SettingsCard } from "@/components/settings/kit";
import { SettingsGrid, SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SessionList } from "@/components/team/session-list";
import { SignInHistory } from "@/components/team/sign-in-history";
import { DangerZone, Stat, StatGrid } from "@/components/ui/panel";
import { actionLabels, permissionsFor, roleLabels } from "@/lib/auth/permissions";
import { getCurrentSessionId, requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { memberships } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { findMember, recordTitle } from "@/lib/metadata/records";
import { latest, memberStatus, relativeTime } from "@/lib/team/rules";
import { sessionRow, signInRow, upperFirst } from "@/lib/team/view";
import { Avatar, StatusPill } from "../team-forms";
import { MemberPasskeys, MemberRole, NameEditor, RemoveFromStudio, ResendInviteButton, SignOutEverywhere } from "./member-forms";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

const validUserId = (id: string) => /^[A-Za-z0-9_-]{1,100}$/.test(id);

export async function generateMetadata({ params }: { params: Promise<{ userId: string }> }): Promise<Metadata> {
  return recordTitle("studio.manage_team", (await params).userId, findMember, (detail) => detail.member.name, "Team Member", validUserId);
}

export default async function MemberPage({ params }: { params: Promise<{ userId: string }> }) {
  const ctx = await requirePermission("studio.manage_team");
  const { userId } = await params;
  if (!validUserId(userId)) notFound();
  const [detail, currentSessionId] = await Promise.all([findMember(ctx.studio.id, userId), getCurrentSessionId()]);
  if (!detail) notFound();
  const { member } = detail;
  const now = new Date();
  const isYou = member.userId === ctx.user.id;
  const isClient = member.role === "client";

  const history = detail.history.map((e) => signInRow(e, now));
  const devices = detail.devices.map((s) => sessionRow(s, currentSessionId, now));
  const lastSignIn = detail.history.find((e) => e.success) ?? null;
  const lastActive = latest(detail.devices[0]?.updatedAt ?? null, lastSignIn?.at ?? null);
  const status = memberStatus(latest(lastActive, member.inboxSeenAt), now);
  const failed30 = detail.history.filter((e) => !e.success && now.getTime() - e.at.getTime() < 30 * 24 * 60 * 60 * 1000).length;

  let blocked: string | null = null;
  if (isYou) blocked = "You cannot remove yourself. Ask another studio admin.";
  else if (member.role === "studio_admin") {
    const [{ n }] = await db.select({ n: count() }).from(memberships).where(and(eq(memberships.studioId, ctx.studio.id), eq(memberships.role, "studio_admin")));
    if (n <= 1) blocked = "A studio needs at least one studio admin, so the only studio admin cannot be removed.";
  }

  const perms = permissionsFor(member.role);

  return (
    <SettingsPage>
      <SettingsHeader
        title={member.name}
        intro={`${roleLabels[member.role]} at ${ctx.studio.name}.`}
        route="/settings/team/[userId]"
        back={
          <Link href="/settings/team" className="inline-flex min-h-11 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground pointer-fine:min-h-0">
            <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.8} />
            Team
          </Link>
        }
      />

      <StatGrid className="rise mb-6 lg:grid-cols-4">
        <Stat label="Last Active" value={lastActive ? upperFirst(relativeTime(lastActive, now)) : "Never"} sub={lastActive ? formatTimestamp(lastActive) : "Has not signed in yet"} />
        <Stat label="Signed-In Devices" value={`${devices.length}`} sub={devices.length === 1 ? "device signed in now" : "devices signed in now"} />
        <Stat label="Passkeys" value={`${detail.keys.length}`} tone={detail.keys.length ? undefined : "warn"} sub={detail.keys.length ? "plus email codes" : "Email codes only"} />
        <Stat label="Wrong Codes" value={`${failed30}`} tone={failed30 >= 5 ? "warn" : undefined} sub="in the last 30 days" />
      </StatGrid>

      <SettingsGrid
        aside={
          <>
          <SettingsCard title="Profile" status={status === "invited" ? { tone: "attention", text: "Invited" } : status === "active" ? { tone: "good", text: "Active" } : { tone: "waiting", text: "Inactive" }}>
            <div className="mb-4 flex items-center gap-3.5">
              <Avatar name={member.name} className="size-12 text-lg" />
              <StatusPill status={status} />
            </div>
            <dl className="grid gap-3.5 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Name</dt>
                <dd>
                  <NameEditor userId={member.userId} name={member.name} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Email Address</dt>
                <dd className="break-all">{member.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Role</dt>
                <dd className="mt-1">
                  {isClient ? (
                    <span>Client</span>
                  ) : (
                    <MemberRole membershipId={member.membershipId} name={member.name} role={member.role as "studio_admin" | "designer"} disabled={isYou} />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">In the Studio Since</dt>
                <dd>{formatTimestamp(member.joinedAt)}</dd>
              </div>
              {isClient ? (
                <div>
                  <dt className="text-xs text-muted-foreground">Projects They Can See</dt>
                  <dd>
                    {detail.projects.length ? (
                      <ul className="mt-1 grid gap-1">
                        {detail.projects.map((p) => (
                          <li key={p.id}>
                            <Link href={`/projects/${p.id}`} className="underline underline-offset-4">
                              {p.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      "None"
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
            {status === "invited" && !isClient ? (
              <div className="mt-4 border-t border-border/70 pt-4">
                <p className="mb-3 text-sm text-muted-foreground">{member.name} has not signed in yet.</p>
                <ResendInviteButton membershipId={member.membershipId} email={member.email} />
              </div>
            ) : null}
          </SettingsCard>

          <SettingsCard title="What They Can Do" line={`As a ${roleLabels[member.role].toLowerCase()}.`}>
            <ul aria-label={`Permissions for ${member.name}`} className="grid gap-3 text-sm">
              {perms.map((a) => (
                <li key={a} className="flex gap-2.5">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
                  <span>
                    <span className="block font-medium">{actionLabels[a].name}</span>
                    <span className="block text-muted-foreground">{actionLabels[a].detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </SettingsCard>

          {isClient ? (
            <SettingsCard title="Client Access" line="Clients are added to and removed from each project on its Portal page." />
          ) : (
            <DangerZone description="Removing someone ends their access to the studio straight away. Their past work, such as projects and proposals, is kept.">
              <RemoveFromStudio membershipId={member.membershipId} name={member.name} blocked={blocked} />
            </DangerZone>
          )}
          </>
        }
      >
          <SettingsCard title="Sign-In History" line="The last 50 sign ins and wrong codes, with device and approximate place." className="overflow-hidden">
            <div className="-mx-5 -mb-5 border-t border-border/70 sm:-mx-6">
              <SignInHistory rows={history} label={`Sign-in history for ${member.name}`} />
            </div>
          </SettingsCard>

          <SettingsCard
            title="Signed-In Devices"
            line={isYou ? "Devices signed in to your account now." : "Signing one out ends that session at once."}
            action={<SignOutEverywhere userId={member.userId} isYou={isYou} count={devices.length} />}
            className="overflow-hidden"
          >
            <div className="-mx-5 -mb-5 border-t border-border/70 sm:-mx-6">
              <SessionList rows={devices} userId={member.userId} label={`Devices signed in as ${member.name}`} />
            </div>
          </SettingsCard>

          <SettingsCard title="Passkeys" line="Remove one if a device is lost. The email code always still works." className="overflow-hidden">
            <div className="-mx-5 -mb-5 border-t border-border/70 sm:-mx-6">
            <MemberPasskeys userId={member.userId} name={member.name} rows={detail.keys.map((p, i) => ({ id: p.id, name: p.name?.trim() || `Passkey ${i + 1}`, added: p.createdAt ? formatTimestamp(p.createdAt) : null, synced: p.backedUp }))} />
            </div>
          </SettingsCard>
      </SettingsGrid>
    </SettingsPage>
  );
}
