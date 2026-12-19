"use client";

import { upload } from "@vercel/blob/client";
import { CalendarClock, FileText, Link2, Paperclip, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { applyTemplate, composeExtras, composeMail, discardMessage, fillMergeFields } from "@/app/(app)/inbox/email/actions";
import { FormError, genericFailure } from "@/components/form/field";
import { Autocomplete, type Suggestion } from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import { formatMailbox, parseMailbox, splitAddresses } from "@/lib/mail/address";
import type { ComposeInitial, ComposeKit, DirectoryEntry } from "@/lib/mail/compose-types";
import { unfilledFields } from "@/lib/mail/merge";
import { composeSchema } from "@/lib/validation/mail";
import { categoryLabels, type TemplateCategory } from "@/lib/mail/templates";
import { rankSuggestions } from "@/lib/search/suggest";
import { cn } from "@/lib/utils";

const fieldLabel = "text-sm font-medium";
const quiet = "inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline pointer-coarse:min-h-11";
const selectClass = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";
const allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp", "image/heic", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "text/csv", "text/plain"];
const MAX_UPLOAD = 10 * 1024 * 1024;

// The fields checked in the browser as they are left and again on Send, with the same rules the server uses.
const checkedFields = ["to", "cc", "bcc", "subject", "body"] as const;
type Checked = (typeof checkedFields)[number];
const fieldProblem = (name: Checked, value: string) => {
  const result = composeSchema.shape[name].safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? "Check this field");
};
const fieldMessage = "text-[13px] font-medium text-destructive";

type Uploaded = { pathname: string; filename: string; contentType: string; sizeBytes: number };
type Extras = { documents: { id: string; filename: string; sizeBytes: number | null }[]; presentation: { title: string; link: string } | null; invoice: { number: string; amount: string; link: string } | null; code: string | null };

/** One of To, Cc and Bcc: a list of addresses with suggestions from the studio's contacts for the one being typed. */
function RecipientField({ id, label, value, onChange, onBlur, error, directory, projectId, autoFocus }: { id: string; label: string; value: string; onChange: (v: string) => void; onBlur: () => void; error: string | null; directory: DirectoryEntry[]; projectId: string | null; autoFocus?: boolean }) {
  const parts = splitAddresses(value);
  const typed = /[,;]\s*$/.test(value) ? "" : (parts.at(-1) ?? "");
  const chosen = new Set(parts.map((p) => parseMailbox(p)?.email).filter(Boolean));
  const suggestions = (): Suggestion[] => {
    if (typed.trim().length < 1 || typed.includes("<")) return [];
    const pool = directory.filter((d) => !chosen.has(d.email));
    // People on this project come first.
    const ordered = projectId ? [...pool.filter((d) => d.projectIds.includes(projectId)), ...pool.filter((d) => !d.projectIds.includes(projectId))] : pool;
    return rankSuggestions(ordered, typed.trim(), (d) => [d.name, d.email, d.detail], 8).map((d) => ({ id: `${d.group}|${d.email}`, label: `${d.name} <${d.email}>`, group: d.group, detail: d.flagged ? `${d.detail}. ${d.flagged} before, check the address` : d.detail }));
  };
  const flagged = parts.map((p) => parseMailbox(p)?.email).flatMap((email) => directory.filter((d) => d.email === email && d.flagged).map((d) => `${d.email} ${d.flagged?.toLowerCase()} before.`));
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <Autocomplete
        id={id}
        value={value}
        onValueChange={onChange}
        suggestions={suggestions}
        minLength={1}
        listLabel={`${label} suggestions`}
        autoFocus={autoFocus}
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={4000}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onBlur={onBlur}
        placeholder={label === "To" ? "Name or email address" : undefined}
        onPick={(s) => {
          const before = parts.slice(0, typed ? -1 : undefined);
          const email = s.id.slice(s.id.indexOf("|") + 1);
          const entry = directory.find((d) => d.email === email);
          onChange(`${[...before, formatMailbox({ name: entry?.name.split(",")[0].trim() ?? null, email })].join(", ")}, `);
        }}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className={fieldMessage}>
          {error}
        </p>
      ) : null}
      {flagged.length ? <p className="text-[13px] font-medium text-destructive">{flagged.join(" ")} Check the address before sending.</p> : null}
    </div>
  );
}

/**
 * Writing an email: a new one, a reply, a forward, or an AI draft to check and approve. Recipients come from the
 * studio's contacts, templates fill their merge fields from the project, the signature is chosen automatically,
 * and files can be uploaded or taken from the project. Nothing is sent until Send, or Approve and Send.
 */
export function Composer({ kit, initial, onClose, compact }: { kit: ComposeKit; initial: ComposeInitial; onClose?: () => void; compact?: boolean }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState<string | null>(initial.projectId);
  const [to, setTo] = useState(initial.to);
  const [cc, setCc] = useState(initial.cc);
  const [bcc, setBcc] = useState(initial.bcc);
  const [showCopies, setShowCopies] = useState(Boolean(initial.cc || initial.bcc));
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [signature, setSignature] = useState(initial.signature ?? "");
  const [uploads, setUploads] = useState<Uploaded[]>([]);
  const [documentIds, setDocumentIds] = useState<string[]>([]);
  const [attachSchedule, setAttachSchedule] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState("");
  const [extras, setExtras] = useState<Extras | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<Checked, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<Checked, string>>>({});
  const ids = { to: useId(), cc: useId(), bcc: useId(), subject: useId(), body: useId(), template: useId(), signature: useId(), project: useId(), when: useId(), docs: useId(), upload: useId() };
  const values: Record<Checked, string> = { to, cc, bcc, subject, body };
  // A field shows its message once it has been left or Send has been pressed. A message from the server stays until the field changes.
  const problem = (name: Checked) => (touched[name] ? (serverErrors[name] ?? fieldProblem(name, values[name])) : null);
  const leave = (name: Checked) => () => setTouched((t) => (t[name] ? t : { ...t, [name]: true }));
  const edit = (name: Checked, set: (value: string) => void) => (value: string) => {
    set(value);
    setServerErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));
  };
  const focusFirst = (names: Checked[]) => {
    const first = checkedFields.find((name) => names.includes(name));
    if (!first) return;
    if (first === "cc" || first === "bcc") setShowCopies(true);
    requestAnimationFrame(() => document.getElementById(ids[first])?.focus());
  };
  const isNew = !initial.threadId;

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    composeExtras(projectId)
      .then((result) => live && result.ok && setExtras({ documents: result.documents, presentation: result.presentation, invoice: result.invoice, code: result.code }))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [projectId]);
  const current = projectId ? extras : null;

  const left = useMemo(() => unfilledFields(subject, body), [subject, body]);
  const signaturePreview = kit.signatures.find((s) => s.value === signature)?.preview ?? "";
  const grouped = useMemo(() => {
    const out = new Map<TemplateCategory, ComposeKit["templates"]>();
    for (const t of kit.templates) out.set(t.category, [...(out.get(t.category) ?? []), t]);
    return [...out.entries()];
  }, [kit.templates]);

  const insert = (text: string) => setBody((b) => `${b.replace(/\s*$/, "")}\n\n${text}\n`);

  const pickTemplate = async (templateId: string) => {
    if (!templateId) return;
    setBusy("template");
    const result = await applyTemplate(templateId, projectId, to).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setError(result?.formError ?? genericFailure);
    // A reply keeps its subject. A new email takes the template's.
    if (isNew || !subject.trim()) setSubject(result.subject);
    setBody(result.body);
    if (result.left.length) toast.message("Some fields still need filling", { description: result.left.map((f) => `{${f}}`).join(", ") });
  };

  const fillIn = async () => {
    setBusy("fill");
    const result = await fillMergeFields(projectId, to, subject, body).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setError(genericFailure);
    setSubject(result.subject);
    setBody(result.body);
    if (result.left.length) toast.message("These need filling by hand", { description: result.left.map((f) => `{${f}}`).join(", ") });
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    for (const file of Array.from(files)) {
      if (!allowedTypes.includes(file.type)) {
        setError(`${file.name} cannot be attached. Use a PDF, picture, Word or Excel file.`);
        continue;
      }
      if (file.size > MAX_UPLOAD) {
        setError(`${file.name} is larger than 10 MB.`);
        continue;
      }
      setBusy("upload");
      try {
        const safe = file.name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-").slice(-120) || "file";
        const blob = await upload(`${kit.uploadPrefix}${safe}`, file, { access: "private", handleUploadUrl: "/api/mail/upload", contentType: file.type });
        setUploads((u) => [...u, { pathname: blob.pathname, filename: file.name, contentType: file.type, sizeBytes: file.size }]);
      } catch {
        setError(`${file.name} could not be uploaded. Check your connection and try again.`);
      } finally {
        setBusy(null);
      }
    }
  };

  const submit = async (mode: "send" | "draft" | "schedule") => {
    setError(null);
    setTouched({ to: true, cc: true, bcc: true, subject: true, body: true });
    const wrong = checkedFields.filter((name) => fieldProblem(name, values[name]));
    if (wrong.length) return focusFirst(wrong);
    if (mode !== "draft" && left.length) return setError(`Fill in or remove ${left.map((f) => `{${f}}`).join(", ")} before sending.`);
    if (mode === "schedule" && !when) return setError("Choose when to send it.");
    setBusy(mode);
    const result = await composeMail({
      threadId: initial.threadId,
      draftId: initial.draftId,
      projectId,
      kind: initial.kind,
      to,
      cc,
      bcc,
      subject,
      body,
      signature: signature || null,
      uploads,
      documentIds,
      attachSchedule,
      mode,
      scheduledFor: mode === "schedule" && when ? new Date(when).toISOString() : null,
    }).catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) {
      const fields = "fieldErrors" in result ? (result.fieldErrors as Record<string, string[] | undefined>) : undefined;
      const named = checkedFields.filter((name) => fields?.[name]?.[0]);
      if (!named.length) return setError(result.formError);
      setServerErrors(Object.fromEntries(named.map((name) => [name, fields![name]![0]])));
      return focusFirst(named);
    }
    toast.success(mode === "send" ? (initial.aiDrafted ? "Approved and sent" : "Sent") : mode === "schedule" ? "Scheduled" : "Draft saved");
    onClose?.();
    if (isNew) {
      const url = new URL(window.location.href);
      url.searchParams.delete("compose");
      url.searchParams.delete("to");
      url.searchParams.set("thread", result.threadId);
      router.push(`${url.pathname}?${url.searchParams.toString()}`);
    }
    router.refresh();
  };

  return (
    <form
      aria-label={initial.aiDrafted ? "Check and approve the drafted reply" : isNew ? "New email" : "Reply"}
      noValidate
      // Enter in a field never sends. Only the Send button does.
      onSubmit={(e) => e.preventDefault()}
      className={cn("grid gap-4", !compact && "rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6")}
    >
      {initial.aiDrafted ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Sparkles aria-hidden className="size-4 text-plum" strokeWidth={1.7} />
          Written for you from the conversation and the project. Read it, change anything, then approve it. Nothing goes until you do.
        </p>
      ) : null}

      {isNew && kit.projects.length ? (
        <div className="grid gap-1">
          <label htmlFor={ids.project} className={fieldLabel}>
            Project
          </label>
          <select id={ids.project} className={selectClass} value={projectId ?? ""} onChange={(e) => setProjectId(e.target.value || null)}>
            <option value="">Not about a project</option>
            {kit.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.name} (${p.code})` : p.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <RecipientField id={ids.to} label="To" value={to} onChange={edit("to", setTo)} onBlur={leave("to")} error={problem("to")} directory={kit.directory} projectId={projectId} autoFocus={isNew && !to} />
      {showCopies ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <RecipientField id={ids.cc} label="Cc" value={cc} onChange={edit("cc", setCc)} onBlur={leave("cc")} error={problem("cc")} directory={kit.directory} projectId={projectId} />
          <RecipientField id={ids.bcc} label="Bcc" value={bcc} onChange={edit("bcc", setBcc)} onBlur={leave("bcc")} error={problem("bcc")} directory={kit.directory} projectId={projectId} />
        </div>
      ) : (
        <div>
          <button type="button" className={quiet} onClick={() => setShowCopies(true)}>
            Add Cc or Bcc
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid gap-1">
          <label htmlFor={ids.subject} className={fieldLabel}>
            Subject
          </label>
          <Input id={ids.subject} value={subject} maxLength={250} onChange={(e) => edit("subject", setSubject)(e.target.value)} onBlur={leave("subject")} aria-invalid={problem("subject") ? true : undefined} aria-describedby={problem("subject") ? `${ids.subject}-error` : undefined} autoComplete="off" />
          {problem("subject") ? (
            <p id={`${ids.subject}-error`} role="alert" className={fieldMessage}>
              {problem("subject")}
            </p>
          ) : null}
          {current?.code ? <p className="text-[13px] text-muted-foreground">Sent with [{current.code}] at the end, so replies find this project.</p> : null}
        </div>
        <div className="grid content-start gap-1">
          <label htmlFor={ids.template} className={fieldLabel}>
            Template
          </label>
          <select id={ids.template} className={selectClass} value="" disabled={busy === "template"} onChange={(e) => void pickTemplate(e.target.value)}>
            <option value="">{busy === "template" ? "Filling In" : "Choose a Template"}</option>
            {grouped.map(([category, list]) => (
              <optgroup key={category} label={categoryLabels[category]}>
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-1">
        <label htmlFor={ids.body} className={fieldLabel}>
          Message
        </label>
        <Textarea id={ids.body} value={body} rows={compact ? 8 : 12} maxLength={30000} onChange={(e) => edit("body", setBody)(e.target.value)} onBlur={leave("body")} aria-invalid={problem("body") ? true : undefined} aria-describedby={problem("body") ? `${ids.body}-error` : undefined} className="min-h-48 bg-card text-[15px] leading-relaxed" />
        {problem("body") ? (
          <p id={`${ids.body}-error`} role="alert" className={fieldMessage}>
            {problem("body")}
          </p>
        ) : null}
        {left.length ? (
          <div role="status" className="mt-1 flex flex-wrap items-center gap-2 rounded-xl bg-destructive/[0.06] px-3 py-2 text-sm">
            <span className="font-medium text-destructive">Still to fill in:</span>
            {left.map((f) => (
              <Pill key={f} tone="warn">{`{${f}}`}</Pill>
            ))}
            <button type="button" className="ml-auto font-medium underline underline-offset-4 pointer-coarse:min-h-11" disabled={busy === "fill"} onClick={() => void fillIn()}>
              {busy === "fill" ? "Filling In" : "Fill In From the Project"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:items-start">
        <div className="grid gap-1">
          <label htmlFor={ids.signature} className={fieldLabel}>
            Signature
          </label>
          <select id={ids.signature} className={selectClass} value={signature} onChange={(e) => setSignature(e.target.value)}>
            {kit.signatures.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        {signaturePreview ? (
          <p aria-label="Signature preview" className="whitespace-pre-line rounded-xl bg-muted/60 px-3.5 py-2.5 text-[13px] leading-relaxed text-muted-foreground sm:mt-6">
            {signaturePreview}
          </p>
        ) : null}
      </div>

      {/* Files and links. */}
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <label htmlFor={ids.upload} className={cn(quiet, "cursor-pointer")}>
            <Paperclip aria-hidden className="size-4" strokeWidth={1.7} />
            {busy === "upload" ? "Uploading" : "Attach Files"}
          </label>
          <input id={ids.upload} type="file" multiple className="sr-only" accept={allowedTypes.join(",")} onChange={(e) => void addFiles(e.target.files).then(() => (e.target.value = ""))} />
          {current?.presentation ? (
            <button type="button" className={quiet} onClick={() => insert(`${current.presentation!.title}:\n${current.presentation!.link}`)}>
              <Link2 aria-hidden className="size-4" strokeWidth={1.7} />
              Insert Presentation Link
            </button>
          ) : null}
          {current?.invoice ? (
            <button type="button" className={quiet} onClick={() => insert(`Invoice ${current.invoice!.number}${current.invoice!.amount ? ` for ${current.invoice!.amount}` : ""}:\n${current.invoice!.link}`)}>
              <Link2 aria-hidden className="size-4" strokeWidth={1.7} />
              Insert Invoice Link
            </button>
          ) : null}
          {projectId ? (
            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground pointer-coarse:min-h-11">
              <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={attachSchedule} onChange={(e) => setAttachSchedule(e.target.checked)} />
              Attach the Client Schedule PDF
            </label>
          ) : null}
        </div>
        {current?.documents.length ? (
          <div className="grid gap-1 sm:max-w-md">
            <label htmlFor={ids.docs} className={fieldLabel}>
              Attach From Project Documents
            </label>
            <select
              id={ids.docs}
              className={selectClass}
              value=""
              onChange={(e) => {
                const value = e.target.value;
                if (value) setDocumentIds((d) => (d.includes(value) ? d : [...d, value]));
              }}
            >
              <option value="">Choose a Document</option>
              {current.documents.map((d) => (
                <option key={d.id} value={d.id} disabled={documentIds.includes(d.id)}>
                  {d.filename}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {uploads.length || documentIds.length || attachSchedule ? (
          <ul aria-label="Attachments" className="flex flex-wrap gap-2">
            {uploads.map((u) => (
              <li key={u.pathname} className="inline-flex items-center gap-1.5 rounded-md bg-muted px-3 py-1 text-xs">
                <FileText aria-hidden className="size-3.5" strokeWidth={1.7} />
                {u.filename}
                <button type="button" aria-label={`Remove ${u.filename}`} className="-mr-1 rounded-sm p-1 hover:bg-foreground/10 pointer-coarse:p-2.5" onClick={() => setUploads((list) => list.filter((x) => x.pathname !== u.pathname))}>
                  <X aria-hidden className="size-3" />
                </button>
              </li>
            ))}
            {documentIds.map((id) => {
              const doc = current?.documents.find((d) => d.id === id);
              return (
                <li key={id} className="inline-flex items-center gap-1.5 rounded-md bg-muted px-3 py-1 text-xs">
                  <FileText aria-hidden className="size-3.5" strokeWidth={1.7} />
                  {doc?.filename ?? "Document"}
                  <button type="button" aria-label={`Remove ${doc?.filename ?? "document"}`} className="-mr-1 rounded-sm p-1 hover:bg-foreground/10 pointer-coarse:p-2.5" onClick={() => setDocumentIds((list) => list.filter((x) => x !== id))}>
                    <X aria-hidden className="size-3" />
                  </button>
                </li>
              );
            })}
            {attachSchedule ? (
              <li className="inline-flex items-center gap-1.5 rounded-md bg-muted px-3 py-1 text-xs">
                <FileText aria-hidden className="size-3.5" strokeWidth={1.7} />
                Client Schedule PDF
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {scheduling ? (
        <div className="grid gap-1 sm:max-w-xs">
          <label htmlFor={ids.when} className={fieldLabel}>
            Send At
          </label>
          <Input id={ids.when} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </div>
      ) : null}

      <FormError message={error} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" disabled={Boolean(busy)} onClick={() => void submit("send")}>
          {busy === "send" ? "Sending" : initial.aiDrafted ? "Approve and Send" : "Send"}
        </Button>
        {scheduling ? (
          <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => void submit("schedule")}>
            {busy === "schedule" ? "Scheduling" : "Schedule Send"}
          </Button>
        ) : (
          <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => setScheduling(true)}>
            <CalendarClock aria-hidden />
            Send Later
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => void submit("draft")}>
          {busy === "draft" ? "Saving" : "Save Draft"}
        </Button>
        {initial.draftId ? (
          <button
            type="button"
            className="text-sm text-destructive underline underline-offset-4 pointer-coarse:min-h-11"
            disabled={Boolean(busy)}
            onClick={async () => {
              const result = await discardMessage(initial.draftId!).catch(() => null);
              if (!result?.ok) return setError(result?.formError ?? genericFailure);
              toast.success("Draft discarded");
              onClose?.();
              router.refresh();
            }}
          >
            Discard Draft
          </button>
        ) : onClose ? (
          <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={onClose}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
