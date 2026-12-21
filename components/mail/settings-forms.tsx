"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type FieldValues, type UseFormSetError } from "react-hook-form";
import { Building2, Check, Globe, Hash, Inbox, Mail, Send, UserRound } from "lucide-react";
import { ChoiceTiles, SaveBar, SettingSwitch } from "@/components/settings/kit";
import { exampleCode, fromNameFor, inboxLine, replyMode, sampleSubject, type ReplyMode } from "@/lib/mail/setup";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { codeAllProjects, deleteTemplate, resetTemplate, savePreferences, saveSignature, saveStudioMail, saveTemplate, sendTestEmail } from "@/app/(app)/settings/email/actions";
import { applyServerErrors, EmailField, FormError, genericFailure, PhoneField, rowsGrid, SelectField, SwitchField, TextAreaField, TextField } from "@/components/form/field";
import { FormActions, FormPage } from "@/components/form/form-page";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { Pill } from "@/components/ui/panel";
import { mergeFields } from "@/lib/mail/merge";
import { categoryLabels, type TemplateCategory } from "@/lib/mail/templates";
import { signatureSchema, studioMailSchema, templateSchema, type SignatureFormInput, type StudioMailInput, type TemplateInput } from "@/lib/validation/mail";
import { formatAuPhone } from "@/lib/validation/common";

type Result = { ok: true } | { ok: false; fieldErrors?: Record<string, string[] | undefined>; formError?: string } | null;

/** Turns a server action's answer into field errors, a form error, or success. */
function useSave<T extends FieldValues>(setError: UseFormSetError<T>, onOk: () => void) {
  const [formError, setFormError] = useState<string | null>(null);
  const handle = (result: Result) => {
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if (result.fieldErrors) applyServerErrors<T>((name, error) => setError(name, error), result.fieldErrors);
      else setFormError(result.formError ?? genericFailure);
      return;
    }
    setFormError(null);
    onOk();
  };
  return { formError, handle };
}

export type MailPreview = {
  studioName: string;
  userName: string;
  /** The platform's own sending address, used until the studio sends from its own domain. */
  platformAddress: string;
  /** Whether the shared reply address is turned on for this platform. */
  sharedReplies: boolean;
  /** The signature as text, as it is added under the sample email. */
  signature: string;
  /** The studio's footer lines, as they close every email to a client, supplier or trade. */
  footer: string[];
};

/** The parts of the studio's email form: one for each setup step, and the drafting settings. */
export type StudioMailPart = "code" | "from" | "replies" | "drafting";

/**
 * The studio's email settings. Setup is three steps, each shown on its own beside a live preview of a project
 * email in the inbox: the code letters, who emails come from, and where replies arrive. Drafting holds the AI draft
 * switch and the studio's voice. Every part is the same form, so each one saves every setting exactly as before.
 * Anything passed as extra sits under the form, beside the same preview.
 */
export function StudioMailForm({ initial, nextNumber, part, preview, extra }: { initial: StudioMailInput; nextNumber: number; part: StudioMailPart; preview: MailPreview; extra?: ReactNode }) {
  const router = useRouter();
  const form = useForm<StudioMailInput>({ resolver: zodResolver(studioMailSchema), mode: "onTouched", defaultValues: initial });
  const [prefix, style, fromAddress, replyDomain] = useWatch({ control: form.control, name: ["codePrefix", "fromNameStyle", "fromAddress", "replyDomain"] });
  const [mode, setMode] = useState<ReplyMode>(replyMode(initial));
  const { formError, handle } = useSave<StudioMailInput>(form.setError, () => {
    form.reset(form.getValues());
    toast.success("Email settings saved");
    router.refresh();
  });
  const submit = form.handleSubmit(async (values) => handle(await saveStudioMail(values).catch(() => null)));
  const code = exampleCode(prefix ?? "", nextNumber);
  const fromName = fromNameFor(style, preview.studioName, preview.userName);
  const address = replyMode({ fromAddress, replyDomain }) === "own" && fromAddress?.trim() ? fromAddress.trim() : preview.platformAddress;

  if (part === "drafting") {
    return (
      <FormPage form={form} onSubmit={submit} label="AI drafting settings" embedded bodyClassName="grid gap-4">
        <Controller
          control={form.control}
          name="aiDrafts"
          render={({ field }) => (
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">Draft Replies With AI</p>
                <p className="text-sm text-muted-foreground">A draft waits for you on each new client or supplier email. Nothing is sent until you approve it.</p>
              </div>
              <SettingSwitch on={field.value} onChange={(next) => field.onChange(next)} label="Draft Replies With AI" />
            </div>
          )}
        />
        <TextAreaField<StudioMailInput> name="voice" label="How the Studio Writes" placeholder="Warm, relaxed and brief. First names. No exclamation marks." rows={2} maxLength={500} />
        <SaveBar label="Save Drafting" error={formError} />
      </FormPage>
    );
  }

  const labels: Record<Exclude<StudioMailPart, "drafting">, string> = { code: "Save Project Code", from: "Save From Name", replies: "Save Replies" };

  return (
    <StepWithPreview preview={<InboxPreview subject={sampleSubject(code)} from={inboxLine(fromName, address)} signature={preview.signature} footer={preview.footer} />}>
      <FormPage form={form} onSubmit={submit} label="Studio email settings" embedded bodyClassName="grid gap-5">
        {part === "code" ? (
          <div className="grid items-start gap-x-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <TextField<StudioMailInput> name="codePrefix" label="Code Letters" size="xs" maxLength={5} autoComplete="off" spellCheck={false} />
            <p className="pt-1 text-sm text-muted-foreground sm:pt-8">
              {code ? (
                <>
                  The next project gets <span className="font-medium text-foreground">{code}</span>, added to every email subject.
                </>
              ) : (
                "Use one to five letters."
              )}
            </p>
          </div>
        ) : null}
        {part === "from" ? (
          <ChoiceTiles<StudioMailInput, "designer" | "studio">
            name="fromNameStyle"
            legend="From Name"
            options={[
              { value: "designer", label: "The Designer", line: fromNameFor("designer", preview.studioName, preview.userName), icon: UserRound },
              { value: "studio", label: "The Studio", line: preview.studioName, icon: Building2 },
            ]}
          />
        ) : null}
        {part === "replies" ? (
          <>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Where Replies Arrive</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    { value: "shared", label: "Use the Shared Reply Address", line: "Recommended. Nothing to set up.", icon: Inbox, note: preview.sharedReplies ? undefined : "Not turned on yet. Ask Studio Anju support." },
                    { value: "own", label: "Use My Own Domain", line: "Addresses on your studio's domain.", icon: Globe },
                  ] as const
                ).map((o) => {
                  const active = mode === o.value;
                  return (
                    <label key={o.value} className={cn("relative flex cursor-pointer items-start gap-3 rounded-xl bg-card px-4 py-3 text-sm ring-1 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring", active ? "ring-2 ring-foreground/70" : "ring-foreground/12 hover:ring-foreground/30")}>
                      <input
                        type="radio"
                        name="replyMode"
                        value={o.value}
                        checked={active}
                        className="sr-only"
                        onChange={() => {
                          setMode(o.value);
                          // The shared address needs neither of the studio's own addresses, so choosing it clears them.
                          if (o.value === "shared") {
                            form.setValue("fromAddress", "", { shouldDirty: true, shouldValidate: true });
                            form.setValue("replyDomain", "", { shouldDirty: true, shouldValidate: true });
                          }
                        }}
                      />
                      <o.icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", active ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.6} />
                      <span className="min-w-0 pr-5">
                        <span className="block font-medium">{o.label}</span>
                        <span className="block text-muted-foreground">{o.line}</span>
                        {"note" in o && o.note ? <span className="mt-1 block text-xs text-clay">{o.note}</span> : null}
                      </span>
                      {active ? <Check aria-hidden className="absolute top-3 right-3 size-4 text-foreground" strokeWidth={2} /> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {mode === "own" ? (
              <div className="grid gap-x-4 sm:grid-cols-2">
                <EmailField<StudioMailInput> name="fromAddress" label="Send From" size="md" placeholder="projects@yourstudio.com.au" />
                <TextField<StudioMailInput> name="replyDomain" label="Reply Domain" size="md" placeholder="reply.yourstudio.com.au" autoComplete="off" maxLength={200} spellCheck={false} />
                <p className="text-sm text-muted-foreground sm:col-span-2">Save, then add the records shown below where your domain is managed.{replyDomain ? "" : " A subdomain for replies keeps your normal email untouched."}</p>
              </div>
            ) : null}
          </>
        ) : null}
        <FormActions align="start" submitLabel={labels[part]} error={formError} requireChanges />
      </FormPage>
      {extra}
    </StepWithPreview>
  );
}

/**
 * One setup step: its content on the left and, from 1024px up, the In the Inbox preview on the right, which stays
 * in view while the step scrolls. On a phone the preview comes after the content.
 */
export function StepWithPreview({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
      <div className="grid min-w-0 gap-6">{children}</div>
      <aside aria-label="In the Inbox" className="min-w-0 lg:sticky lg:top-24">
        {preview}
      </aside>
    </div>
  );
}

/** How a project email appears to a client: the from line, the subject with its project code, and the footer. */
export function InboxPreview({ subject, from, signature, footer }: { subject: string; from: string; signature: string; footer: string[] }) {
  const [first, ...rest] = footer;
  return (
    <div data-guide="email.preview" className="overflow-hidden rounded-xl bg-background/70 text-sm ring-1 ring-foreground/[0.08]">
      <p className="flex items-center gap-2 border-b border-border/70 px-4 py-2.5 text-xs font-medium text-muted-foreground">
        <Mail aria-hidden className="size-3.5" strokeWidth={1.8} />
        In the Inbox
      </p>
      <dl className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-2 gap-y-1.5 border-b border-border/70 px-4 py-3">
        <dt className="text-muted-foreground">From</dt>
        <dd className="break-words">{from}</dd>
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="font-medium">{subject}</dd>
      </dl>
      <div className="grid gap-2 px-4 py-3 leading-relaxed">
        <p>Hi Robin,</p>
        <p>Could you send a quote for the dining chairs on the attached schedule? We would love delivery in March.</p>
        <p>Kind regards,</p>
        <p className="whitespace-pre-line text-muted-foreground">{signature}</p>
      </div>
      {first ? (
        <div className="border-t border-border/70 bg-muted/40 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          <p>
            Sent by <span className="font-medium text-foreground/80">{first}</span>
          </p>
          {rest.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className="mt-1.5">You are receiving this because the studio is writing to you about a project you are part of.</p>
          <p className="mt-1.5 underline-offset-2">
            <span className="underline">Privacy Policy</span>
            <span aria-hidden> | </span>
            <span className="underline">Terms of Use</span>
            {rest.some((line) => line.includes("@")) ? (
              <>
                <span aria-hidden> | </span>
                <span className="underline">Contact Us</span>
              </>
            ) : null}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function CodeAllButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={smallAction}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await codeAllProjects().catch(() => null);
        setBusy(false);
        if (!result?.ok) return void toast.error(genericFailure);
        toast.success(result.count ? `${result.count} ${result.count === 1 ? "project has" : "projects have"} a code now` : "Every project already has a code");
      }}
    >
      <Hash aria-hidden />
      {busy ? "Giving Projects Codes" : "Give Every Project a Code Now"}
    </button>
  );
}

export function SignatureForm({ scope, initial }: { scope: "mine" | "studio"; initial: SignatureFormInput }) {
  const router = useRouter();
  const form = useForm<SignatureFormInput>({ resolver: zodResolver(signatureSchema), mode: "onTouched", defaultValues: { ...initial, phone: formatAuPhone(initial.phone) } });
  const { formError, handle } = useSave<SignatureFormInput>(form.setError, () => {
    form.reset(form.getValues());
    toast.success("Signature saved");
    router.refresh();
  });
  const submit = form.handleSubmit(async (values) => handle(await saveSignature(scope, values).catch(() => null)));
  return (
    <FormPage form={form} onSubmit={submit} label={scope === "mine" ? "Your signature" : "Studio signature"} embedded layout="rows" bodyClassName={rowsGrid}>
        <TextField<SignatureFormInput> name="name" label={scope === "mine" ? "Your Name" : "Name"} hint={scope === "studio" ? "Replaced with each person's own name when used" : undefined} maxLength={120} autoComplete="off" />
        <TextField<SignatureFormInput> name="title" label="Title" size="md" maxLength={120} autoComplete="off" />
        <PhoneField<SignatureFormInput> name="phone" label="Phone" size="sm" autoComplete="tel" />
        <TextAreaField<SignatureFormInput> name="extra" label="Anything Else" size="lg" placeholder="Studio hours, an address or a short note" rows={2} maxLength={600} />
        <SwitchField<SignatureFormInput> name="showLogo" label="Show the Studio Logo" description="Under the signature in every email" />
        <div>
          <SaveBar label={scope === "mine" ? "Save Your Signature" : "Save Studio Signature"} error={formError} />
        </div>
    </FormPage>
  );
}

export function DigestToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">Send Me a Daily Digest</p>
        <p className="text-sm text-muted-foreground">Each morning, how many new emails each project has. Never what they say.</p>
      </div>
      <SettingSwitch
        on={on}
        disabled={busy}
        label="Send Me a Daily Digest"
        onChange={async (next) => {
          setOn(next);
          setBusy(true);
          const result = await savePreferences({ dailyDigest: next }).catch(() => null);
          setBusy(false);
          if (!result?.ok) {
            setOn(!next);
            return void toast.error(genericFailure);
          }
          toast.success(next ? "Daily digest on" : "Daily digest off");
        }}
      />
    </div>
  );
}

export function TestEmailButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={smallPrimary}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await sendTestEmail().catch(() => null);
        setBusy(false);
        if (!result) return void toast.error(genericFailure);
        if (!result.ok) return void toast.error(result.formError);
        toast.success(`Test email sent to ${result.to}`);
      }}
    >
      <Send aria-hidden />
      {busy ? "Sending" : "Send a Test Email"}
    </button>
  );
}

const categories = Object.entries(categoryLabels).map(([value, label]) => ({ value, label }));

export function TemplateForm({ templateId, initial, onDone }: { templateId: string | null; initial?: TemplateInput; onDone?: () => void }) {
  const router = useRouter();
  const form = useForm<TemplateInput>({ resolver: zodResolver(templateSchema), mode: "onTouched", defaultValues: initial ?? { name: "", category: "client", subject: "", body: "" } });
  const { formError, handle } = useSave<TemplateInput>(form.setError, () => {
    toast.success("Template saved");
    if (templateId) form.reset(form.getValues());
    else form.reset({ name: "", category: "client", subject: "", body: "" });
    onDone?.();
    router.refresh();
  });
  const submit = form.handleSubmit(async (values) => handle(await saveTemplate(templateId, values).catch(() => null)));
  return (
    <FormPage form={form} onSubmit={submit} label={templateId ? "Edit template" : "New template"} embedded bodyClassName="grid gap-x-6 gap-y-1 md:grid-cols-2">
        <TextField<TemplateInput> name="name" label="Template Name" size="md" maxLength={120} autoComplete="off" />
        <SelectField<TemplateInput> name="category" label="For" placeholder="Choose Who It Is For" options={categories} />
        <div className="md:col-span-2">
          <TextField<TemplateInput> name="subject" label="Subject" size="lg" maxLength={250} autoComplete="off" />
        </div>
        <div className="md:col-span-2">
          <TextAreaField<TemplateInput> name="body" label="Message" rows={9} hint="End with a sign off such as Kind regards. The signature is added when it is sent." />
        </div>
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <FormError message={formError} />
          <Button type="submit" variant="outline" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving" : templateId ? "Save Template" : "Add Template"}
          </Button>
          {onDone ? (
            <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={onDone}>
              Cancel
            </button>
          ) : null}
        </div>
    </FormPage>
  );
}

export function TemplateRow({ template }: { template: { id: string; key: string | null; name: string; category: TemplateCategory; subject: string; body: string } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  return (
    <div className="grid w-full gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{template.name}</span>
            <Pill>{categoryLabels[template.category]}</Pill>
            {template.key ? <Pill tone="slate">Built In</Pill> : null}
          </p>
          <p className="truncate text-sm text-muted-foreground">{template.subject}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" aria-expanded={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? "Close" : "Edit"}
          </button>
          {template.key ? (
            <button
              type="button"
              className="text-sm underline underline-offset-4 pointer-coarse:min-h-11"
              onClick={async () => {
                const result = await resetTemplate(template.id).catch(() => null);
                if (!result?.ok) return void toast.error(genericFailure);
                toast.success("Template reset to the original wording");
                router.refresh();
              }}
            >
              Reset
            </button>
          ) : null}
          <ConfirmInline
            label="Delete"
            ariaLabel={`Delete ${template.name}`}
            confirmLabel="Confirm Delete"
            onConfirm={async () => {
              const result = await deleteTemplate(template.id).catch(() => null);
              if (!result?.ok) return void toast.error(genericFailure);
              toast.success("Template deleted");
              router.refresh();
            }}
          />
        </div>
      </div>
      {editing ? <TemplateForm key={template.body} templateId={template.id} initial={{ name: template.name, category: template.category, subject: template.subject, body: template.body }} onDone={() => setEditing(false)} /> : null}
    </div>
  );
}

/** The merge fields a template can use, with what each one fills in. */
export function MergeFieldList() {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {Object.entries(mergeFields).map(([name, detail]) => (
        <div key={name} className="flex flex-wrap items-baseline gap-x-2">
          <dt className="font-medium">{`{${name}}`}</dt>
          <dd className="text-muted-foreground">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
