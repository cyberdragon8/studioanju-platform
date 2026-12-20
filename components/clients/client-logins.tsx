"use client";

import { Check, ChevronDown, Clock, KeyRound, LogOut, Mail, MoreHorizontal, Send, Smartphone, UserMinus, UserX, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { resendProjectInvite } from "@/app/(app)/projects/[projectId]/portal/actions";
import { removeClient } from "@/app/(app)/projects/presentation-actions";
import { removeAllClientAccess, removeClientPasskeys, signOutClientEverywhere } from "@/app/(app)/settings/team/client-actions";
import { FormError, genericFailure } from "@/components/form/field";
import { DeviceIcon } from "@/components/team/device-icon";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ClientLoginView } from "@/lib/portal/logins";
import type { PortalStatusKind } from "@/lib/portal/status";
import { smallButton } from "./detail-card";
import { cn } from "@/lib/utils";

// One client who can sign in to the portal, as a row that opens in place: who they are, whether they have signed
// in, how they sign in, and what can be done about it. Used on a project's Portal page and on Settings, Team,
// Clients. Signing out, removing passkeys and removing all access are shown to studio admins only, and the server
// checks again.

const statusLook: Record<PortalStatusKind, { icon: LucideIcon; className: string }> = {
  active: { icon: Check, className: "text-[var(--success)]" },
  invited: { icon: Clock, className: "text-clay" },
  removed: { icon: UserX, className: "text-muted-foreground" },
};

/** The status as coloured words with an icon, never a coloured dot. */
export function StatusText({ status, className }: { status: ClientLoginView["status"]; className?: string }) {
  const look = statusLook[status.kind];
  const Icon = look.icon;
  return (
    <span className={cn("inline-flex min-w-0 items-start gap-1.5 text-[13px] leading-5", className)}>
      <Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", look.className)} strokeWidth={2} />
      <span className="min-w-0">
        <span className={cn("font-medium", look.className)}>{status.label}</span>
        {status.detail ? <span className="text-muted-foreground">, {status.detail}</span> : null}
      </span>
    </span>
  );
}

export function MethodText({ method }: { method: ClientLoginView["method"] }) {
  const Icon = method.kind === "passkey" ? KeyRound : Mail;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
      {method.label}
    </span>
  );
}

type Asking = "passkeys" | "access" | null;
type Result = { ok: true } | { ok: false; formError?: unknown } | null;

/**
 * One person's row. mode "project" works on one project's access; mode "studio" on everything the client can see.
 * canAdmin shows Sign Out Everywhere, Remove Passkeys and, in studio mode, Remove All Access.
 */
export function ClientLoginRow({
  person,
  mode,
  projectId,
  canAdmin,
  onGiveAgain,
}: {
  person: ClientLoginView;
  mode: "project" | "studio";
  projectId?: string;
  canAdmin: boolean;
  onGiveAgain?: (person: ClientLoginView) => void;
}) {
  const router = useRouter();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const removed = person.status.kind === "removed";

  const run = async (key: string, action: () => Promise<Result>, done: string) => {
    setBusy(key);
    setError(null);
    const result = await action().catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(typeof result.formError === "string" ? result.formError : genericFailure);
    toast.success(done);
    setAsking(null);
    router.refresh();
  };

  const resend = () => projectId && run("resend", () => resendProjectInvite(projectId, person.userId), `Invite sent to ${person.email}`);
  const signOut = () => run("signout", () => signOutClientEverywhere(person.userId), `${person.name} is signed out everywhere`);
  const dropKeys = () => run("passkeys", () => removeClientPasskeys(person.userId), `Passkeys removed for ${person.name}`);
  const dropAccess = () =>
    mode === "project" && projectId && person.memberId
      ? run("access", () => removeClient(projectId, person.memberId!), `${person.name} can no longer see this project`)
      : run("access", () => removeAllClientAccess(person.userId), `${person.name} can no longer sign in to the portal`);

  const hasMenu = canAdmin || (mode === "project" && !removed);

  return (
    <li className={cn("grid gap-2 px-5 py-4 sm:px-6", removed && "bg-muted/25")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId} className="group grid min-w-0 flex-1 basis-64 gap-1 text-left">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn("truncate font-medium", removed && "text-muted-foreground")}>{person.name}</span>
            <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform group-hover:text-foreground", open && "rotate-180")} strokeWidth={1.8} />
            <span className="sr-only">{open ? "Hide sign ins and passkeys" : "Show sign ins and passkeys"}</span>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
            <span className="break-all">{person.email}</span>
            {person.phone ? (
              <span className="inline-flex items-center gap-1">
                <Smartphone aria-hidden className="size-3.5" strokeWidth={1.8} />
                {person.phone}
              </span>
            ) : null}
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusText status={person.status} />
            {removed ? null : <MethodText method={person.method} />}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {removed ? (
            onGiveAgain ? (
              <button type="button" className={smallButton()} onClick={() => onGiveAgain(person)}>
                Give Access Again
              </button>
            ) : null
          ) : mode === "project" ? (
            <button type="button" className={smallButton("gap-1.5")} disabled={busy !== null} onClick={resend} aria-label={`Resend invite to ${person.name}`}>
              <Send aria-hidden className="size-3.5" strokeWidth={1.8} />
              {busy === "resend" ? "Sending" : "Resend Invite"}
            </button>
          ) : null}
          {hasMenu ? (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`More actions for ${person.name}`} className={smallButton("px-2")} disabled={busy !== null}>
                <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.8} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-56">
                {canAdmin ? (
                  <>
                    <DropdownMenuItem onClick={signOut}>
                      <LogOut aria-hidden strokeWidth={1.8} />
                      Sign Out Everywhere
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!person.passkeys.length} onClick={() => setAsking("passkeys")}>
                      <KeyRound aria-hidden strokeWidth={1.8} />
                      Remove Passkeys
                    </DropdownMenuItem>
                  </>
                ) : null}
                {!removed && (mode === "project" || canAdmin) ? (
                  <>
                    {canAdmin ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuItem variant="destructive" onClick={() => setAsking("access")}>
                      <UserMinus aria-hidden strokeWidth={1.8} />
                      {mode === "project" ? "Remove Access" : "Remove All Access"}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>

      {asking ? (
        <Confirm
          message={
            asking === "passkeys"
              ? `${person.name} will sign in with an email code until they add a passkey again. Every passkey on their account is removed.`
              : mode === "project"
                ? `${person.name} will no longer be able to sign in to see this project. Their comments and signatures are kept.`
                : `${person.name} loses access to every project and is signed out everywhere. Their comments and signatures are kept.`
          }
          confirm={asking === "passkeys" ? "Confirm Remove Passkeys" : mode === "project" ? "Confirm Remove Access" : "Confirm Remove All Access"}
          keep={asking === "passkeys" ? "Keep Passkeys" : "Keep Access"}
          busy={busy !== null}
          onConfirm={asking === "passkeys" ? dropKeys : dropAccess}
          onKeep={() => setAsking(null)}
        />
      ) : null}
      <FormError message={error} />

      {open ? (
        <div id={panelId} className="mt-1 grid gap-4 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.06] md:grid-cols-2">
          <Detail title="Recent Sign Ins">
            {person.signIns.length ? (
              <ul className="grid gap-2">
                {person.signIns.map((s) => (
                  <li key={s.id} className="flex items-start gap-2 text-[13px]">
                    <DeviceIcon type={s.deviceType} />
                    <span className="min-w-0">
                      <span className="block">
                        {s.when}
                        {s.success ? null : <span className="text-clay">, wrong code</span>}
                      </span>
                      <span className="block text-muted-foreground">
                        {s.device}, {s.location}. {s.method}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted-foreground">{removed ? "No sign ins recorded." : "Not signed in yet."}</p>
            )}
          </Detail>
          <Detail title="Passkeys">
            {person.passkeys.length ? (
              <>
                <ul className="grid gap-2">
                  {person.passkeys.map((k) => (
                    <li key={k.id} className="flex items-start gap-2 text-[13px]">
                      <KeyRound aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                      <span className="min-w-0">
                        <span className="block">{k.name}</span>
                        <span className="block text-muted-foreground">{k.added ? `Added ${k.added}` : "Added date not recorded"}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[13px] text-muted-foreground">{person.passkeyLastUsed ? `Last used to sign in ${person.passkeyLastUsed}.` : "Not used to sign in yet."}</p>
              </>
            ) : (
              <p className="text-[13px] text-muted-foreground">None. They sign in with a code sent to their email.</p>
            )}
          </Detail>
          {mode === "studio" ? (
            <div className="md:col-span-2">
              <Detail title="Portal Access">
                {person.projects.length ? (
                  <span className="flex flex-wrap gap-2">
                    {person.projects.map((p) => (
                      <Link key={p.id} href={`/projects/${p.id}/portal`} className={smallButton("max-w-full")} aria-label={`Open the Portal page for ${p.name}`}>
                        <span className="truncate">{p.name}</span>
                      </Link>
                    ))}
                  </span>
                ) : (
                  <p className="text-[13px] text-muted-foreground">No projects. Give access again on a project&apos;s Portal page.</p>
                )}
              </Detail>
            </div>
          ) : person.invited ? (
            <p className="text-[13px] text-muted-foreground md:col-span-2">Given access {person.invited}.</p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function Confirm({ message, confirm, keep, busy, onConfirm, onKeep }: { message: string; confirm: string; keep: string; busy: boolean; onConfirm: () => void; onKeep: () => void }) {
  return (
    <div role="group" aria-label={confirm} className="flex flex-wrap items-center gap-3 rounded-xl bg-destructive/[0.04] p-3 ring-1 ring-destructive/20">
      <p className="w-full text-sm">{message}</p>
      <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
        {busy ? "Working" : confirm}
      </Button>
      <button type="button" autoFocus className="min-h-11 px-2 text-sm underline underline-offset-4" onClick={onKeep}>
        {keep}
      </button>
    </div>
  );
}
