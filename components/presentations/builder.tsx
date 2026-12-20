"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { addSection, createPresentation, createShareLink, deletePresentation, moveSection, removeSection, replyAsStudio, revokeShareLink, setPublished, updatePresentation } from "@/app/(app)/projects/presentation-actions";
import { applyServerErrors, FormError, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { startLiveSession } from "@/app/present/live/actions";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { formActions, iconAction, secondAction } from "@/components/projects/workspace/ui";
import { presentationSchema, sectionKinds, sectionSchema, walkthroughSectionKind, shareLinkSchema, type PresentationInput, type SectionInput, type ShareLinkInput } from "@/lib/validation/presentations";

const link = "text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground disabled:text-muted-foreground disabled:no-underline";
type Result = { ok: true } | { ok: false; fieldErrors: Record<string, string[] | undefined> } | { ok: false; formError: string } | null;

export function PresentationForm({ projectId, presentationId, initial }: { projectId: string; presentationId: string | null; initial: PresentationInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PresentationInput>({ resolver: zodResolver(presentationSchema), mode: "onTouched", defaultValues: initial });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await (presentationId ? updatePresentation(presentationId, values) : createPresentation(projectId, values)).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<PresentationInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    if ("id" in result) {
      router.push(`/projects/${projectId}/presentations/${result.id}`);
      router.refresh();
    } else {
      form.reset(values);
      toast.success("Saved");
      router.refresh();
    }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label={presentationId ? "Presentation details" : "New presentation"} className="grid max-w-2xl gap-1">
        <TextField<PresentationInput> name="title" label="Title" maxLength={120} placeholder="For example, Concept Presentation" autoComplete="off" />
        <TextAreaField<PresentationInput> name="intro" label="Opening Message" tip="presentation.intro" rows={3} hint="Shown on the first screen" />
        <FormError message={formError} />
        <div>
          <Button type="submit" disabled={form.formState.isSubmitting || (presentationId !== null && !form.formState.isDirty)}>
            {form.formState.isSubmitting ? "Saving" : presentationId ? "Save" : "Create Presentation"}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

export function AddSection({ presentationId, rooms, renders, photoTour = false, walkthrough = false }: { presentationId: string; rooms: { id: string; name: string }[]; renders: { id: string; label: string }[]; photoTour?: boolean; walkthrough?: boolean }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SectionInput>({ resolver: zodResolver(sectionSchema), mode: "onTouched", defaultValues: { kind: "moodboard", title: "", body: "", roomId: "", renderId: "" } });
  const kind = useWatch({ control: form.control, name: "kind" });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await addSection(presentationId, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<SectionInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("Section added");
    form.reset({ kind: values.kind, title: "", body: "", roomId: "", renderId: "" });
    router.refresh();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="Add a section" className="grid max-w-2xl gap-1">
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          <SelectField<SectionInput> name="kind" label="What to Add" tip="presentation.section" placeholder="Choose" options={[...sectionKinds.filter((k) => photoTour || k.value !== "tour"), ...(walkthrough ? [walkthroughSectionKind] : [])]} />
          {kind === "render" ? (
            <SelectField<SectionInput> name="renderId" label="Render" placeholder={renders.length ? "Choose a render" : "No finished renders yet"} options={renders.map((r) => ({ value: r.id, label: r.label }))} />
          ) : kind === "items" ? (
            <SelectField<SectionInput> name="roomId" label="Room" placeholder="Choose a room" options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
          ) : kind === "moodboard" ? (
            <SelectField<SectionInput> name="roomId" label="For" placeholder="Whole Project" allowEmpty options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
          ) : null}
        </div>
        <TextField<SectionInput> name="title" label="Heading" maxLength={120} hint={kind === "note" ? undefined : "Leave empty to use a standard heading"} autoComplete="off" />
        <TextAreaField<SectionInput> name="body" label={kind === "note" ? "Note" : "Words to Go With It"} rows={2} hint={kind === "note" ? undefined : "Optional"} />
        <FormError message={formError} />
        <div>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Adding" : "Add Section"}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

export type SectionRow = { id: string; title: string; kind: string; detail: string; comments: { id: string; author: string; fromStudio: boolean; body: string; when: string }[]; commentCount: number; decisionCount: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// What removing a section takes with it. Comments and decisions are deleted with the section.
export function lossText(comments: number, decisions: number) {
  if (!comments && !decisions) return "No comments or decisions will be lost.";
  const parts = [comments ? plural(comments, "comment", "comments") : null, decisions ? plural(decisions, "client decision", "client decisions") : null].filter(Boolean);
  return `This also deletes ${parts.join(" and ")} on this section. They cannot be brought back.`;
}

export function SectionsList({ presentationId, sections }: { presentationId: string; sections: SectionRow[] }) {
  const router = useRouter();
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const act = async (work: () => Promise<Result>, done?: string) => {
    const result = await work().catch(() => null);
    if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : genericFailure);
    if (done) toast.success(done);
    router.refresh();
  };
  return (
    <ol aria-label="Sections in order" className="divide-y divide-border/70">
      {sections.map((section, i) => (
        <li key={section.id} className="px-5 py-3 transition-colors hover:bg-muted/40">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <div className="min-w-0">
              <p className="text-[15px] font-medium leading-snug">
                {i + 1}. {section.title}
              </p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {section.kind}
                {section.detail ? `, ${section.detail}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
              <button type="button" title="Move Up" className={`${iconAction} disabled:pointer-events-none disabled:opacity-30`} disabled={i === 0} aria-label={`Move ${section.title} up`} onClick={() => act(() => moveSection(presentationId, section.id, "up"))}>
                <ArrowUp aria-hidden className="size-4" strokeWidth={1.7} />
              </button>
              <button type="button" title="Move Down" className={`${iconAction} mr-2 disabled:pointer-events-none disabled:opacity-30`} disabled={i === sections.length - 1} aria-label={`Move ${section.title} down`} onClick={() => act(() => moveSection(presentationId, section.id, "down"))}>
                <ArrowDown aria-hidden className="size-4" strokeWidth={1.7} />
              </button>
              <ConfirmInline label="Remove" ariaLabel={`Remove ${section.title}`} confirmLabel="Confirm Remove" message={lossText(section.commentCount, section.decisionCount)} onConfirm={() => act(() => removeSection(presentationId, section.id), "Section removed")} />
            </div>
          </div>
          {section.comments.length ? (
            <div className="mt-2.5 rounded-xl bg-background/70 p-3.5 ring-1 ring-foreground/[0.05]">
              <ul className="grid gap-2">
                {section.comments.map((c) => (
                  <li key={c.id} className="text-sm leading-relaxed">
                    <span className="font-semibold">{c.author}</span>
                    <span className="text-muted-foreground">{c.fromStudio ? " (studio)" : ""}, {c.when}: </span>
                    <span className="whitespace-pre-line">{c.body}</span>
                  </li>
                ))}
              </ul>
              {replyTo === section.id ? (
                <form
                  noValidate
                  aria-label={`Reply on ${section.title}`}
                  className="mt-3 grid max-w-xl gap-1.5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!reply.trim()) return setError("Write a reply first");
                    setError(null);
                    const result = await replyAsStudio(presentationId, section.id, { body: reply }).catch(() => null);
                    if (!result?.ok) return setError(result && "formError" in result ? result.formError : genericFailure);
                    setReply("");
                    setReplyTo(null);
                    toast.success("Reply added");
                    router.refresh();
                  }}
                >
                  <label className="text-[13px] font-medium" htmlFor={`reply-${section.id}`}>
                    Your Reply
                  </label>
                  <textarea id={`reply-${section.id}`} rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className="w-full rounded-md border border-input bg-card p-3 text-sm" />
                  <FormError message={error} />
                  <div className={formActions}>
                    <Button type="submit" variant="outline">
                      Send Reply
                    </Button>
                    <button type="button" className={secondAction} onClick={() => setReplyTo(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" className={`${link} mt-2`} onClick={() => { setReplyTo(section.id); setReply(""); setError(null); }}>
                  Reply
                </button>
              )}
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

// Starts a live session and opens the deck in presenter mode, full screen where the browser allows it.
// Full screen is asked for straight away, while the click still counts as the person's own action.
export function PresentLive({ presentationId }: { presentationId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const screen = document.documentElement.requestFullscreen?.().catch(() => undefined);
        const result = await startLiveSession(presentationId).catch(() => null);
        if (!result?.ok) {
          setBusy(false);
          await screen;
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
          return void toast.error(result && "formError" in result ? result.formError : genericFailure);
        }
        router.push(`/present/live/${result.sessionId}`);
      }}
    >
      {busy ? "Starting" : "Present Live"}
    </Button>
  );
}

export function PublishControls({ projectId, presentationId, published, hasSections }: { projectId: string; presentationId: string; published: boolean; hasSections: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useMarginGuard();
  return (
    <div className="grid gap-2">
      {guard.dialog}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          type="button"
          variant={published ? "outline" : "default"}
          disabled={busy}
          onClick={async () => {
            setError(null);
            if (!published && !hasSections) return setError("Add at least one section before publishing.");
            setBusy(true);
            const result = await guard.run((ack) => setPublished(presentationId, !published, ack)).catch(() => null);
            setBusy(false);
            if (!result?.ok) return setError(result && "formError" in result ? result.formError : genericFailure);
            toast.success(published ? "Withdrawn. Clients can no longer open it." : result.notified ? `Published. ${result.notified === 1 ? "1 client was" : `${result.notified} clients were`} told.` : "Published");
            router.refresh();
          }}
        >
          {busy ? "Working" : published ? "Withdraw From Clients" : "Publish to Clients"}
        </Button>
        {published ? <PresentLive presentationId={presentationId} /> : null}
        <a href={`/present/view/${presentationId}`} target="_blank" rel="noreferrer noopener" className={link}>
          Preview as the Client Sees It
        </a>
        {confirming ? (
          <>
            <button
              type="button"
              className={`${link} font-medium text-destructive`}
              onClick={async () => {
                const result = await deletePresentation(presentationId).catch(() => null);
                if (!result?.ok) return void toast.error(genericFailure);
                toast.success("Presentation deleted");
                router.push(`/projects/${projectId}/presentations`);
                router.refresh();
              }}
            >
              Confirm Delete
            </button>
            <button type="button" className={link} onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className={link} onClick={() => setConfirming(true)}>
            Delete Presentation
          </button>
        )}
      </div>
      <FormError message={error} />
    </div>
  );
}

export type LinkRow = { id: string; recipient: string; status: string; canCancel: boolean };

export function ShareLinks({ presentationId, links, published }: { presentationId: string; links: LinkRow[]; published: boolean }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [made, setMade] = useState<{ url: string; recipient: string } | null>(null);
  const form = useForm<ShareLinkInput>({ resolver: zodResolver(shareLinkSchema), mode: "onTouched", defaultValues: { recipient: "", days: "7" } });
  const guard = useMarginGuard();
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    setMade(null);
    const result = await guard.run((ack) => createShareLink(presentationId, values, ack)).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<ShareLinkInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    setMade(result);
    form.reset({ recipient: "", days: values.days });
    router.refresh();
  });
  return (
    <div className="grid gap-3">
      {guard.dialog}
      {made ? (
        <div role="status" className="rounded-xl bg-brand/[0.06] p-4 ring-1 ring-brand/20">
          <p className="font-semibold">Link for {made.recipient}. Copy it now. It will not be shown again.</p>
          <p className="mt-2 break-all rounded-lg bg-card px-3 py-2 text-sm ring-1 ring-foreground/[0.06]" data-testid="share-url">
            {made.url}
          </p>
          <button
            type="button"
            className={`${link} mt-3`}
            onClick={async () => {
              await navigator.clipboard?.writeText(made.url).catch(() => undefined);
              toast.success("Link copied");
            }}
          >
            Copy Link
          </button>
        </div>
      ) : null}
      {links.length ? (
        <ul aria-label="One time links" className="divide-y divide-border/70 border-y border-border/70">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{l.recipient}</span>
                <span className="text-[13px] text-muted-foreground">, {l.status}</span>
              </span>
              {l.canCancel ? (
                <ConfirmInline
                  label="Cancel Link"
                  ariaLabel={`Cancel link for ${l.recipient}`}
                  confirmLabel="Confirm Cancel Link"
                  keepLabel="Keep Link"
                  message={`Anyone viewing through this link loses access straight away. ${l.recipient}'s comments and decisions are kept.`}
                  onConfirm={async () => {
                    const result = await revokeShareLink(presentationId, l.id).catch(() => null);
                    if (!result?.ok) return void toast.error(genericFailure);
                    toast.success("Link cancelled");
                    router.refresh();
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <FormProvider {...form}>
        <form onSubmit={onSubmit} noValidate aria-label="Make a one time link" className="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-start">
          <TextField<ShareLinkInput> name="recipient" label="Who Is It For" tip="presentation.link" maxLength={80} autoComplete="off" />
          <SelectField<ShareLinkInput> name="days" label="Lasts For" placeholder="Choose" options={[{ value: "1", label: "1 Day" }, { value: "3", label: "3 Days" }, { value: "7", label: "7 Days" }, { value: "14", label: "14 Days" }, { value: "30", label: "30 Days" }]} />
          <Button type="submit" variant="outline" disabled={form.formState.isSubmitting || !published} className="sm:mt-6">
            {form.formState.isSubmitting ? "Making" : "Make Link"}
          </Button>
        </form>
      </FormProvider>
      {!published ? <p className="text-sm text-muted-foreground">Publish the presentation before making links.</p> : null}
      <FormError message={formError} />
    </div>
  );
}
