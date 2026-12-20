"use client";

import { ArrowUpRight, CircleAlert, CircleCheck, KeyRound, MonitorSmartphone } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DeviceIcon } from "@/components/team/device-icon";
import type { SignInRow } from "@/lib/team/view";
import { cn } from "@/lib/utils";
import { MemberRole, RemoveFromStudio, ResendInviteButton, SignOutEverywhere } from "./[userId]/member-forms";
import type { TeamRow } from "./team-forms";
import { StatusText } from "./team-forms";

/** What a person's open row shows, worked out on the server as plain values. */
export type MemberPanelData = {
  // "Added by Ada Admin on 1 Dec 2026", or when they joined when that was not recorded.
  addedLine: string;
  signIns: SignInRow[];
  passkeys: { id: string; name: string; added: string | null }[];
  activity: { id: string; text: string; when: string }[];
  // Why they cannot be removed, such as being the only studio admin. Null when they can be.
  blocked: string | null;
};

function Card({ title, children, action, className }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]", className)}>
      <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h3 className="text-base leading-tight">{title}</h3>
        {action}
      </header>
      <div className="flex-1 px-5 pb-4 text-sm">{children}</div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Everything about one person, opened under their row: access, recent sign ins, security and activity. */
export function MemberPanel({ member }: { member: TeamRow }) {
  const { panel } = member;
  return (
    <div className="grid gap-4 px-4 pt-1 pb-5 sm:px-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Access">
          <dl className="grid gap-3">
            <Fact label="Role">
              <MemberRole membershipId={member.membershipId} name={member.name} role={member.role} disabled={member.isYou} />
              {member.isYou ? <p className="mt-1 text-[13px] text-muted-foreground">You cannot change your own role. Ask another studio admin.</p> : null}
            </Fact>
            <Fact label="Status">
              <StatusText status={member.status} />
            </Fact>
            <Fact label="Added">
              <span className="text-muted-foreground">{panel.addedLine}</span>
            </Fact>
          </dl>
          {member.status === "invited" ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
              <span className="text-muted-foreground">{member.name} has not signed in yet.</span>
              <ResendInviteButton membershipId={member.membershipId} email={member.email} label={`Resend Invite to ${member.name}`} />
            </div>
          ) : null}
        </Card>

        <Card title="Recent Sign Ins">
          {panel.signIns.length ? (
            <ul aria-label={`Recent sign ins for ${member.name}`} className="grid gap-3">
              {panel.signIns.map((s) => (
                <li key={s.id} className="flex items-start gap-2.5">
                  {s.success ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--success)]" strokeWidth={1.8} /> : <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-clay" strokeWidth={1.8} />}
                  <span className="min-w-0">
                    <span className={cn("block", !s.success && "font-medium text-clay")}>{s.success ? `${s.method}, ${s.device}` : `Wrong ${s.method.toLowerCase()}, ${s.device}`}</span>
                    <span className="block text-muted-foreground">
                      {s.location}, {s.ago}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No sign ins yet.</p>
          )}
        </Card>

        <Card title="Security" action={<SignOutEverywhere userId={member.userId} isYou={member.isYou} count={member.sessions} />}>
          <dl className="grid gap-3">
            <Fact label="Passkeys">
              {panel.passkeys.length ? (
                <ul aria-label={`Passkeys for ${member.name}`} className="grid gap-1.5">
                  {panel.passkeys.map((p) => (
                    <li key={p.id} className="flex items-center gap-2">
                      <KeyRound aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                      <span>
                        {p.name}
                        <span className="text-muted-foreground">{p.added ? `, added ${p.added}` : ""}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted-foreground">None yet. They sign in with an email code.</span>
              )}
            </Fact>
            <Fact label="Signed In Now">
              <span className="inline-flex items-center gap-2">
                <MonitorSmartphone aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                {member.sessions === 1 ? "1 device" : `${member.sessions} devices`}
              </span>
            </Fact>
            {member.lastSignIn ? (
              <Fact label="Last Sign In">
                <span className="inline-flex items-center gap-2">
                  <DeviceIcon type={member.lastSignIn.deviceType} />
                  {member.lastSignIn.device}, {member.lastSignIn.ago}
                </span>
              </Fact>
            ) : null}
          </dl>
        </Card>

        <Card title="Activity">
          {panel.activity.length ? (
            <ul aria-label={`Activity for ${member.name}`} className="grid gap-2.5">
              {panel.activity.map((a) => (
                <li key={a.id}>
                  <span className="block">{a.text}</span>
                  <span className="block text-muted-foreground">{a.when}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No team or security changes yet.</p>
          )}
        </Card>
      </div>

      <footer className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-t border-border/70 pt-4">
        <Link href={`/settings/team/${member.userId}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0">
          Open Full Page
          <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.7} />
        </Link>
        <RemoveFromStudio membershipId={member.membershipId} name={member.name} blocked={panel.blocked} />
      </footer>
    </div>
  );
}
