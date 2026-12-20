"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Clock, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { sendPortalInvite, sendPortalWelcomeFor } from "@/app/(app)/clients/actions";
import { inviteClient, removeClient } from "@/app/(app)/projects/presentation-actions";
import { applyServerErrors, EmailField, FormError, genericFailure, PhoneField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Pill, quietButton } from "@/components/ui/panel";
import { inviteSchema, type InviteInput } from "@/lib/validation/presentations";
import { cn } from "@/lib/utils";
import { smallButton } from "./detail-card";

// Client access to the portal. Each project's Portal page is the one place to give, resend and remove access; the
// client page lists who can see what, read only, with a link to each project's Portal.

export type PortalPerson = { userId: string; name: string; email: string; projects: { id: string; name: string }[]; status: string; signedIn: boolean };

/** One person on a project's Portal page: who they are, whether they have signed in, and resend or remove for this project. */
export type ProjectPortalPerson = { memberId: string; userId: string; name: string; email: string; status: string; signedIn: boolean };

function Person({ projectId, clientId, person }: { projectId: string; clientId: string | null; person: ProjectPortalPerson }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"resend" | "remove" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (what: "resend" | "remove") => {
    if (what === "resend" && !clientId) return;
    setBusy(what);
    setError(null);
    const result = await (what === "resend" ? sendPortalInvite(clientId!, person.userId) : removeClient(projectId, person.memberId)).catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError("formError" in result ? String(result.formError) : genericFailure);
    toast.success(what === "resend" ? `Invite sent to ${person.email}` : "Access removed");
    setConfirming(false);
    router.refresh();
  };
  return (
    <li className="grid gap-2 px-6 py-4 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{person.name}</span>
            <Pill tone={person.signedIn ? "good" : "neutral"}>{person.signedIn ? "Signed In" : "Invited"}</Pill>
          </p>
          <p className="break-all text-sm text-muted-foreground">{person.email}</p>
          <p className="text-xs text-muted-foreground">{person.status}</p>
        </div>
        {confirming ? null : (
          <div className="flex flex-wrap gap-2">
            {clientId ? (
              <button type="button" className={quietButton} disabled={busy !== null} onClick={() => run("resend")} aria-label={`Resend invite to ${person.name}`}>
                {busy === "resend" ? "Sending" : "Resend Invite"}
              </button>
            ) : null}
            <button type="button" className={quietButton} disabled={busy !== null} onClick={() => setConfirming(true)} aria-label={`Remove access for ${person.name}`}>
              Remove Access
            </button>
          </div>
        )}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-destructive/[0.04] p-3 ring-1 ring-destructive/20">
          <p className="text-sm">{person.name} will no longer be able to sign in to see this project. Their comments and signatures are kept.</p>
          <Button type="button" variant="destructive" disabled={busy !== null} onClick={() => run("remove")}>
            {busy === "remove" ? "Removing" : "Confirm Remove Access"}
          </Button>
          <button type="button" className="min-h-11 px-2 text-sm underline underline-offset-4" onClick={() => setConfirming(false)}>
            Keep Access
          </button>
        </div>
      ) : null}
      <FormError message={error} />
    </li>
  );
}

/** Who can sign in to see one project, with the form to give someone access. Lives on the project's Portal page. */
export function ProjectPortalAccess({ projectId, clientId, people, defaults }: { projectId: string; clientId: string | null; people: ProjectPortalPerson[]; defaults: InviteInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(people.length === 0);
  const form = useForm<InviteInput>({ resolver: zodResolver(inviteSchema), mode: "onTouched", defaultValues: defaults });

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await inviteClient(projectId, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<InviteInput>(form.setError, result.fieldErrors) : setFormError(String(result.formError));
    const emailed = clientId ? await sendPortalWelcomeFor(clientId, values.email).catch(() => ({ ok: false })) : { ok: result.notified };
    toast.success(emailed.ok ? `Access given. ${values.name} has been emailed how to sign in.` : clientId ? "Access given, but the email could not be sent. Use Resend Invite." : "Access given. They will be emailed when you publish a presentation.");
    form.reset({ name: "", email: "", phone: "" });
    setShowForm(false);
    router.refresh();
  });

  return (
    <div data-guide="portal.access">
      {people.length ? (
        <ul aria-label="People with portal access" className="divide-y divide-border/70">
          {people.map((p) => (
            <Person key={p.memberId} projectId={projectId} clientId={clientId} person={p} />
          ))}
        </ul>
      ) : null}
      <div className={cn("px-6 py-5 sm:px-8", people.length && "border-t border-border/70 bg-background/40")} data-guide="portal.invite">
        {showForm ? (
          <FormProvider {...form}>
            <form onSubmit={submit} noValidate aria-label="Give portal access" className="grid gap-3">
              <p className="font-medium">Give Someone Access</p>
              <div className="grid gap-x-4 sm:grid-cols-2">
                <TextField<InviteInput> name="name" label="Client Name" maxLength={120} autoComplete="off" />
                <EmailField<InviteInput> name="email" label="Email Address" tip="presentation.invite" />
                <PhoneField<InviteInput> name="phone" label="Mobile for Texts" hint="Optional" tip="presentation.sms" kind="mobile" />
              </div>
              <FormError message={formError} />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? "Inviting" : "Give Portal Access"}
                </Button>
                {people.length ? (
                  <button type="button" className="min-h-11 px-2 text-sm underline underline-offset-4" onClick={() => setShowForm(false)}>
                    Not Now
                  </button>
                ) : null}
              </div>
            </form>
          </FormProvider>
        ) : (
          <button type="button" className={quietButton} onClick={() => setShowForm(true)}>
            Invite Someone Else
          </button>
        )}
      </div>
    </div>
  );
}

/** The client page's read only list: who can sign in, whether they have, which projects each can see, and a button
 * to manage access on each project's Portal page. */
export function PortalAccessList({ people, projects }: { people: PortalPerson[]; projects: { id: string; name: string }[] }) {
  if (!projects.length) return <p className="text-muted-foreground">Start a project first to give portal access.</p>;
  return (
    <div className="flex flex-1 flex-col gap-3">
      {people.length ? (
        <ul aria-label="People with portal access" className="grid grid-cols-1 divide-y divide-border/60">
          {people.map((person) => (
            <li key={person.userId} className="grid min-w-0 gap-0.5 py-2 first:pt-0">
              <span className="flex min-w-0 items-center justify-between gap-3">
                <span className="min-w-0 truncate font-medium" title={person.email}>
                  {person.name}
                </span>
                {person.signedIn ? (
                  <span className="flex shrink-0 items-center gap-1 text-[13px] text-[var(--success)]">
                    <Check aria-hidden className="size-3.5" strokeWidth={2} />
                    Signed In
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1 text-[13px] text-clay">
                    <Clock aria-hidden className="size-3.5" strokeWidth={1.8} />
                    Invited
                  </span>
                )}
              </span>
              <span className="truncate text-[13px] text-muted-foreground" title={`${person.status}. Can see ${person.projects.map((p) => p.name).join(", ")}`}>
                {person.status}
                {projects.length > 1 ? `. Can see ${person.projects.map((p) => p.name).join(", ")}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <KeyRound aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
          No portal access yet
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {projects.length === 1 ? (
          <Link href={`/projects/${projects[0].id}/portal`} className={smallButton()}>
            Manage on the Portal
          </Link>
        ) : (
          <>
            <span className="text-[13px] text-muted-foreground">Manage on the Portal</span>
            {projects.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}/portal`} aria-label={`Manage on the Portal for ${p.name}`} className={smallButton("max-w-full")}>
                <span className="truncate">{p.name}</span>
              </Link>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
