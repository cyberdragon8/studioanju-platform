"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronRight, CircleCheck, Clock, KeyRound, MailCheck, MonitorSmartphone, MoonStar, PenTool, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Controller, FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyServerErrors, EmailField, FormError, genericFailure, TextField } from "@/components/form/field";
import { DeviceIcon } from "@/components/team/device-icon";
import { Button } from "@/components/ui/button";
import type { DeviceType } from "@/lib/auth/device";
import { actionLabels, allActions, permissionsFor, roleLabels, type StudioRole } from "@/lib/auth/permissions";
import { initials, statusLabels, type MemberStatus } from "@/lib/team/rules";
import { teamInviteSchema, teamRoles, type TeamInviteInput } from "@/lib/validation/team";
import { cn } from "@/lib/utils";
import { changeTeamRole, inviteTeamMember } from "./actions";
import { MemberPanel, type MemberPanelData } from "./member-panel";

export type TeamRow = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: "studio_admin" | "designer";
  isYou: boolean;
  status: MemberStatus;
  lastActive: string;
  lastSignIn: { ago: string; device: string; deviceType: DeviceType; location: string } | null;
  passkeys: number;
  sessions: number;
  panel: MemberPanelData;
};

const cols = "xl:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_minmax(0,0.7fr)_auto]";

const statusLook: Record<MemberStatus, { icon: LucideIcon; className: string }> = {
  active: { icon: CircleCheck, className: "text-[var(--success)]" },
  invited: { icon: Clock, className: "text-clay" },
  inactive: { icon: MoonStar, className: "text-muted-foreground" },
};

/** A person's status as coloured words with an icon: Active in green with a tick, Invited in clay with a clock. */
export function StatusText({ status, className }: { status: MemberStatus; className?: string }) {
  const { icon: Icon, className: tone } = statusLook[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", tone, className)}>
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.8} />
      {statusLabels[status]}
    </span>
  );
}

/** The same as StatusText, for pages that still use the older name. */
export const StatusPill = StatusText;

export const roleIcons: Record<StudioRole, LucideIcon> = { studio_admin: ShieldCheck, designer: PenTool, client: UserRound };

/** A role as text with a small icon, for calm rows. */
export function RoleText({ role }: { role: StudioRole }) {
  const Icon = roleIcons[role];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
      {roleLabels[role]}
    </span>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-11 shrink-0 items-center justify-center rounded-full bg-brand/10 font-heading text-lg text-brand", className)}>
      {initials(name)}
    </span>
  );
}

/** The role picker, labelled "Role for {name}". Your own role cannot be changed. */
export function RoleSelect({ membershipId, name, role, disabled, onError }: { membershipId: string; name: string; role: TeamRow["role"]; disabled: boolean; onError: (message: string | null) => void }) {
  const router = useRouter();
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="sr-only">
        Role for {name}
      </label>
      <select
        id={id}
        value={role}
        disabled={disabled}
        className="h-9 w-full max-w-52 rounded-md border border-input bg-card px-3.5 text-[13.5px] disabled:bg-muted/50 disabled:text-muted-foreground pointer-coarse:h-11"
        onChange={async (e) => {
          onError(null);
          const result = await changeTeamRole(membershipId, e.target.value).catch(() => null);
          if (!result?.ok) onError(result?.formError ?? genericFailure);
          else toast.success("Role changed");
          router.refresh();
        }}
      >
        {teamRoles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </>
  );
}

function Cell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center justify-between gap-3 text-sm xl:block", className)}>
      <span className="text-[13px] text-muted-foreground xl:hidden">{label}</span>
      <div className="min-w-0 text-right xl:text-left">{children}</div>
    </div>
  );
}

// Clicks on these, inside a row, do their own thing rather than open the row.
const ownControls = "a, button, input, textarea, select, label";

// One person. The whole row opens their details under it, as a card on a phone. The chevron opens their full page.
function Member({ member, open, onToggle }: { member: TeamRow; open: boolean; onToggle: (id: string) => void }) {
  const detailId = `member-detail-${member.userId}`;
  // The panel is built the first time it opens, then kept so closing can animate.
  const [built, setBuilt] = useState(open);
  if (open && !built) setBuilt(true);

  return (
    <li id={`member-${member.userId}`} className={cn("scroll-mt-24 transition-colors", open && "bg-muted/30")}>
      <div className="relative">
        <div
          data-open={open || undefined}
          tabIndex={0}
          aria-expanded={open}
          aria-controls={detailId}
          onClick={(e) => {
            const target = e.target as Element;
            if (target.closest(ownControls) || window.getSelection()?.toString()) return;
            onToggle(member.userId);
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            onToggle(member.userId);
          }}
          className={cn(
            "grid cursor-pointer gap-x-4 gap-y-2.5 px-5 py-4 pr-16 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 sm:pr-16 xl:items-center",
            !open && "hover:bg-muted/20",
            cols,
          )}
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <Avatar name={member.name} />
            <p className="min-w-0 text-sm">
              <span className="font-heading text-[1.2rem] leading-tight">{member.name}</span>
              {member.isYou ? <span className="text-muted-foreground"> (You)</span> : null}
              <span className="block truncate text-muted-foreground">{member.email}</span>
            </p>
          </div>

          <Cell label="Role">
            <RoleText role={member.role} />
          </Cell>

          <Cell label="Status">
            <StatusText status={member.status} />
          </Cell>

          <Cell label="Last Active">
            <span className="text-muted-foreground">{member.lastActive}</span>
          </Cell>

          <Cell label="Last Sign In">
            {member.lastSignIn ? (
              <span className="block text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <DeviceIcon type={member.lastSignIn.deviceType} />
                  {member.lastSignIn.device}
                </span>
                <span className="block truncate">
                  {member.lastSignIn.location}, {member.lastSignIn.ago}
                </span>
              </span>
            ) : (
              <span className="text-muted-foreground">{member.status === "invited" ? "Never Signed In" : "Not Recorded"}</span>
            )}
          </Cell>

          <Cell label="Security">
            <span className="inline-flex items-center gap-4 text-muted-foreground">
              <span title={member.passkeys === 1 ? "1 passkey" : `${member.passkeys} passkeys`} className={cn("inline-flex items-center gap-1.5", member.passkeys > 0 && "text-foreground")}>
                <KeyRound aria-hidden className="size-4" strokeWidth={1.7} />
                {member.passkeys}
                <span className="sr-only">{member.passkeys === 1 ? " passkey" : " passkeys"}</span>
              </span>
              <span title={member.sessions === 1 ? "1 device signed in" : `${member.sessions} devices signed in`} className="inline-flex items-center gap-1.5">
                <MonitorSmartphone aria-hidden className="size-4" strokeWidth={1.7} />
                {member.sessions}
                <span className="sr-only">{member.sessions === 1 ? " device signed in" : " devices signed in"}</span>
              </span>
            </span>
          </Cell>

          <span aria-hidden className="hidden w-10 xl:block" />
        </div>
        <Link
          href={`/settings/team/${member.userId}`}
          aria-label={`Open ${member.name}`}
          title="Open Full Page"
          className="absolute top-4 right-3 flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:right-4 xl:top-1/2 xl:-translate-y-1/2 pointer-coarse:size-11"
        >
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      </div>

      <div
        id={detailId}
        role="region"
        aria-label={`${member.name} details`}
        inert={!open}
        className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
      >
        <div className="min-h-0 overflow-hidden">{built ? <MemberPanel member={member} /> : null}</div>
      </div>
    </li>
  );
}

export function TeamList({ members, initialOpen = null }: { members: TeamRow[]; initialOpen?: string | null }) {
  const [openId, setOpenId] = useState<string | null>(() => (initialOpen && members.some((m) => m.userId === initialOpen) ? initialOpen : null));

  // A person opened from a link is brought into view once, when the page first shows.
  const arrived = useRef(openId);
  useEffect(() => {
    if (!arrived.current) return;
    document.getElementById(`member-${arrived.current}`)?.scrollIntoView({ block: "start" });
    arrived.current = null;
  }, []);

  // One person is open at a time. The address keeps ?open= so a refresh or a shared link opens the same one.
  const toggle = (id: string) => {
    const next = openId === id ? null : id;
    setOpenId(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("open", next);
    else params.delete("open");
    const search = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  };

  return (
    <>
      <div aria-hidden className={cn("hidden gap-4 border-b border-border/70 bg-muted/40 px-6 py-3 pr-16 text-xs font-medium text-muted-foreground xl:grid", cols)}>
        <span>Member</span>
        <span>Role</span>
        <span>Status</span>
        <span>Last Active</span>
        <span>Last Sign In</span>
        <span>Security</span>
        <span className="w-10" />
      </div>
      <ul aria-label="Team members" data-guide="team.list" className="divide-y divide-border/70">
        {members.map((m) => (
          <Member key={`${m.membershipId}-${m.role}`} member={m} open={openId === m.userId} onToggle={toggle} />
        ))}
      </ul>
    </>
  );
}

// Two short lines for each role, drawn from the permissions themselves: what it can do, and what it cannot.
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const listed = (items: string[], last: "and" | "or") => (items.length > 1 ? `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}` : (items[0] ?? ""));
function roleLines(role: "studio_admin" | "designer") {
  const designer = new Set(permissionsFor("designer"));
  const adminOnly = allActions.filter((a) => !designer.has(a)).map((a) => lower(actionLabels[a].name));
  if (role === "studio_admin") return { can: `Everything a designer can, plus ${listed(adminOnly, "and")}.`, cannot: "Cannot change their own role or remove themselves." };
  const main = permissionsFor("designer")
    .filter((a) => a !== "presentations.review" && a !== "support.request")
    .map((a, i) => (i === 0 ? actionLabels[a].name : lower(actionLabels[a].name)));
  return { can: `${listed(main, "and")}.`, cannot: `Cannot ${listed(adminOnly, "or")}.` };
}

/** Adds someone to the team. Emails already on the team are caught here, before anything is sent. */
export function InviteTeamMember({ taken = [] }: { taken?: string[] }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; emailed: boolean } | null>(null);
  const form = useForm<TeamInviteInput>({ resolver: zodResolver(teamInviteSchema), mode: "onTouched", defaultValues: { name: "", email: "", role: "designer" } });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    setSent(null);
    if (taken.includes(values.email.trim().toLowerCase())) return form.setError("email", { message: "That person is already on your team." });
    const result = await inviteTeamMember(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return applyServerErrors<TeamInviteInput>(form.setError, result.fieldErrors);
    setSent({ email: values.email.trim().toLowerCase(), emailed: result.emailed });
    if (result.emailed) toast.success("Added to the team and emailed");
    else toast.warning("Added to the team, but the email could not be sent", { description: "Let them know they can sign in with their email address." });
    form.reset({ name: "", email: "", role: values.role });
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Add a team member" data-guide="team.invite" className="@container grid gap-4">
        <div className="grid gap-x-4 gap-y-1 @xl:grid-cols-2">
          <TextField<TeamInviteInput> name="name" label="Name" maxLength={120} autoComplete="off" />
          <EmailField<TeamInviteInput> name="email" label="Email Address" />
        </div>
        <Controller
          control={form.control}
          name="role"
          render={({ field, fieldState }) => (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Role</legend>
              <div className="grid gap-3 @xl:grid-cols-2">
                {(["studio_admin", "designer"] as const).map((value) => {
                  const Icon = roleIcons[value];
                  const lines = roleLines(value);
                  const chosen = field.value === value;
                  return (
                    <label
                      key={value}
                      className={cn(
                        "flex cursor-pointer gap-3 rounded-xl p-4 ring-1 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                        chosen ? "bg-card shadow-[var(--shadow-soft)] ring-foreground/40" : "ring-foreground/10 hover:ring-foreground/25",
                      )}
                    >
                      <input type="radio" name={field.name} value={value} checked={chosen} onChange={() => field.onChange(value)} onBlur={field.onBlur} className="sr-only" />
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", chosen ? "bg-foreground text-background" : "bg-muted text-foreground/70")}>
                        <Icon aria-hidden className="size-4" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0 text-sm">
                        <span className="block font-medium">{roleLabels[value]}</span>
                        <span className="mt-0.5 block text-muted-foreground">{lines.can}</span>
                        <span className="block text-muted-foreground">{lines.cannot}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {fieldState.error ? <FormError message={fieldState.error.message ?? "Choose a role"} /> : null}
            </fieldset>
          )}
        />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MailCheck aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
          They will get an email from Studio Anju with a sign in link.
        </p>
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Sending" : "Send Invite"}
          </Button>
          {sent ? (
            <p role="status" className={cn("inline-flex items-center gap-1.5 text-sm font-medium", sent.emailed ? "text-[var(--success)]" : "text-clay")}>
              {sent.emailed ? <CircleCheck aria-hidden className="size-4" strokeWidth={1.8} /> : <Clock aria-hidden className="size-4" strokeWidth={1.8} />}
              {sent.emailed ? `Invite sent to ${sent.email}` : `Added, but the email to ${sent.email} could not be sent`}
            </p>
          ) : null}
        </div>
      </form>
    </FormProvider>
  );
}
