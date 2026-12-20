"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, CalendarClock, Eye, FileSignature, KeyRound, MessageSquare, Presentation, Receipt, Send, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { previewPortalInvite, sendPortalInviteTest, welcomeToProject } from "@/app/(app)/projects/[projectId]/portal/actions";
import { inviteClient } from "@/app/(app)/projects/presentation-actions";
import { applyServerErrors, EmailField, FormError, genericFailure, PhoneField, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import type { InvitePreview } from "@/lib/portal/invite-preview";
import type { ClientLoginView } from "@/lib/portal/logins";
import { inviteSchema, type InviteInput } from "@/lib/validation/presentations";
import { cn } from "@/lib/utils";
import { ClientLoginRow } from "./client-logins";
import { smallButton } from "./detail-card";

// A project's Portal page below its header: on the left, who can sign in and the form to give someone access; on
// the right, the invite email exactly as they will get it, updating as their name is typed, and what they will see.

const seen = [
  { icon: CalendarClock, text: "Where the project is up to" },
  { icon: Presentation, text: "Presentations to review and approve" },
  { icon: FileSignature, text: "Proposals and documents to sign" },
  { icon: Receipt, text: "Invoices to pay, by card if you allow it" },
  { icon: MessageSquare, text: "Messages with the studio" },
];

export function PortalWorkspace({
  projectId,
  people,
  defaults,
  canAdmin,
  initialPreview,
  hasClient,
}: {
  projectId: string;
  people: ClientLoginView[];
  defaults: InviteInput;
  canAdmin: boolean;
  initialPreview: InvitePreview;
  hasClient: boolean;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState(initialPreview);
  const [testing, setTesting] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const form = useForm<InviteInput>({ resolver: zodResolver(inviteSchema), mode: "onTouched", defaultValues: defaults });
  const name = useWatch({ control: form.control, name: "name" }) ?? "";
  const email = useWatch({ control: form.control, name: "email" }) ?? "";

  // Rebuilds the email a moment after typing stops, from the same builder that sends it.
  const builtFor = useRef(defaults.name);
  useEffect(() => {
    if (name === builtFor.current) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await previewPortalInvite(projectId, name).catch(() => null);
      if (stale || !result?.ok) return;
      builtFor.current = name;
      setPreview(result.preview);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [projectId, name]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await inviteClient(projectId, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<InviteInput>(form.setError, result.fieldErrors) : setFormError(String(result.formError));
    const emailed = await welcomeToProject(projectId, values.email).catch(() => ({ ok: false as const }));
    toast.success(emailed.ok ? `Invite sent. ${values.name} has been emailed how to sign in.` : "Access given, but the email could not be sent. Use Resend Invite.");
    form.reset({ name: "", email: "", phone: "" });
    router.refresh();
  });

  const sendTest = async () => {
    setTesting(true);
    const result = await sendPortalInviteTest(projectId, name).catch(() => null);
    setTesting(false);
    if (result?.ok) toast.success(`Test sent to ${result.to}`);
    else toast.error(result && "formError" in result ? result.formError : genericFailure);
  };

  const giveAgain = (person: ClientLoginView) => {
    form.reset({ name: person.name, email: person.email, phone: person.phone ?? "" });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const showPreview = () => {
    previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    previewRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="rise grid items-start gap-5 lg:grid-cols-2">
      <Panel title="Who Can Sign In" description={hasClient ? undefined : "This project has no client yet. You can still invite someone, or add the client under Details."} flush>
        <div data-guide="portal.access">
          {people.length ? (
            <ul aria-label="People with portal access" className="divide-y divide-border/70">
              {people.map((p) => (
                <ClientLoginRow key={p.userId} person={p} mode="project" projectId={projectId} canAdmin={canAdmin} onGiveAgain={giveAgain} />
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 px-5 py-5 text-sm text-muted-foreground sm:px-6">
              <Users aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
              Nobody can sign in yet. Give the client access below.
            </p>
          )}
        </div>
        <div className="border-t border-border/70 bg-background/40 px-5 py-5 sm:px-6" data-guide="portal.invite">
          <FormProvider {...form}>
            <form ref={formRef} onSubmit={submit} noValidate aria-label="Give someone access" className="grid gap-3">
              <p className="font-medium">Give Someone Access</p>
              <div className="grid gap-x-4 sm:grid-cols-2">
                <TextField<InviteInput> name="name" label="Name" maxLength={120} autoComplete="off" />
                <EmailField<InviteInput> name="email" label="Email Address" tip="presentation.invite" />
                <PhoneField<InviteInput> name="phone" label="Mobile" hint="Optional, for text messages" tip="presentation.sms" kind="mobile" />
              </div>
              <FormError message={formError} />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  <Send aria-hidden className="size-4" strokeWidth={1.8} />
                  {form.formState.isSubmitting ? "Sending" : "Send Invite"}
                </Button>
                <button type="button" className={smallButton("h-9 gap-1.5 pointer-coarse:h-11")} onClick={showPreview}>
                  <Eye aria-hidden className="size-4" strokeWidth={1.8} />
                  Preview Email
                </button>
              </div>
            </form>
          </FormProvider>
        </div>
      </Panel>

      <div className="grid gap-5">
        <Panel
          title="The Email They Get"
          description="Exactly what is sent. It changes as you type their name."
          data-guide="portal.email"
          action={
            <button type="button" className={smallButton("gap-1.5")} disabled={testing} onClick={sendTest}>
              <Send aria-hidden className="size-3.5" strokeWidth={1.8} />
              {testing ? "Sending" : "Send Me a Test"}
            </button>
          }
        >
          <div ref={previewRef} tabIndex={-1} className="scroll-mt-24 outline-none">
            <EmailWindow preview={preview} to={email.trim() || null} name={name.trim() || null} />
          </div>
        </Panel>

        <Panel title="What the Client Sees">
          <ul className="grid gap-2.5 text-[15px]">
            {seen.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-2.5">
                <Icon aria-hidden className="size-4 shrink-0 text-brand" strokeWidth={1.7} />
                {text}
              </li>
            ))}
            <li className="flex items-center gap-2.5 text-muted-foreground">
              <Ban aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
              Never trade costs, supplier details or margin
            </li>
            <li className="flex items-center gap-2.5 text-muted-foreground">
              <KeyRound aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
              They sign in with an email code or a passkey, no password
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

/** The email as a mail app shows it: who it is from, who it is to, the subject, then the message itself. */
function EmailWindow({ preview, to, name }: { preview: InvitePreview; to: string | null; name: string | null }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(640);
  const recipient = to ? (name ? `${name} <${to}>` : to) : name ? name : "The person you invite";
  return (
    <div className="overflow-hidden rounded-xl ring-1 ring-foreground/10">
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-b border-border/70 bg-muted/40 px-4 py-3 text-[13px]">
        <dt className="text-muted-foreground">From</dt>
        <dd className="truncate" title={preview.from}>
          {preview.from}
        </dd>
        <dt className="text-muted-foreground">To</dt>
        <dd className={cn("truncate", !to && "text-muted-foreground")}>{recipient}</dd>
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="font-medium">{preview.subject}</dd>
      </dl>
      <iframe
        ref={frame}
        title="Preview of the portal invite email"
        srcDoc={preview.html}
        // Same origin only so the frame can be measured. Without allow-scripts nothing in it can run.
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        className="block w-full border-0 bg-white"
        style={{ height }}
        onLoad={() => {
          const doc = frame.current?.contentDocument;
          if (doc) setHeight(Math.min(Math.max(doc.documentElement.scrollHeight, 320), 1600));
        }}
      />
    </div>
  );
}
