"use client";

import { Forward, Reply, ReplyAll, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { addNote, assignThread, draftWithAi, followUp, markThreadRead, runSuggestedAction, setThreadProject, setThreadStatus, snoozeThread } from "@/app/(app)/inbox/email/actions";
import { FormError, genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ComposeInitial, ComposeKit } from "@/lib/mail/compose-types";
import { followUpChoices } from "@/lib/mail/labels";
import { noteSchema } from "@/lib/validation/mail";
import { Composer } from "./composer";

const selectClass = "h-10 max-w-full min-w-0 truncate rounded-md border border-input bg-card px-3.5 text-sm pointer-coarse:h-11";

/** Marks the conversation as read once it is open. */
export function ReadMarker({ threadId }: { threadId: string }) {
  const router = useRouter();
  useEffect(() => {
    void markThreadRead(threadId).then(() => router.refresh());
    // Once per conversation opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);
  return null;
}

type Drafts = { reply: ComposeInitial; replyAll: ComposeInitial; forward: ComposeInitial };

/**
 * The actions for an open conversation: Reply, Reply All and Forward open the compose form underneath; Assign,
 * Change Project, Mark Closed, Follow Up and Snooze take effect straight away.
 */
export function ThreadToolbar({
  threadId,
  kit,
  drafts,
  status,
  assignedTo,
  projectId,
  team,
  canReply,
}: {
  threadId: string;
  kit: ComposeKit;
  drafts: Drafts;
  status: "needs_reply" | "waiting" | "closed";
  assignedTo: string | null;
  projectId: string | null;
  team: { id: string; name: string }[];
  canReply: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<keyof Drafts | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { assign: useId(), project: useId(), follow: useId(), snooze: useId() };

  const run = async (work: () => Promise<{ ok: boolean; formError?: string } | null>, done: string) => {
    setBusy(true);
    const result = await work().catch(() => null);
    setBusy(false);
    if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
    toast.success(done);
    router.refresh();
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {canReply ? (
          <>
            <Button type="button" variant={open === "reply" ? "default" : "outline"} onClick={() => setOpen(open === "reply" ? null : "reply")}>
              <Reply aria-hidden />
              Reply
            </Button>
            <Button type="button" variant={open === "replyAll" ? "default" : "outline"} onClick={() => setOpen(open === "replyAll" ? null : "replyAll")}>
              <ReplyAll aria-hidden />
              Reply All
            </Button>
          </>
        ) : null}
        <Button type="button" variant={open === "forward" ? "default" : "outline"} onClick={() => setOpen(open === "forward" ? null : "forward")}>
          <Forward aria-hidden />
          Forward
        </Button>
        {canReply ? (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => draftWithAi(threadId), "Draft ready to check below")}>
            <Sparkles aria-hidden />
            Draft a Reply for Me
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor={ids.assign} className="sr-only">
          Assign To
        </label>
        <select id={ids.assign} className={selectClass} value={assignedTo ?? ""} disabled={busy} onChange={(e) => void run(() => assignThread(threadId, e.target.value || null), e.target.value ? "Assigned" : "Unassigned")}>
          <option value="">Assign To</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <label htmlFor={ids.project} className="sr-only">
          Change Project
        </label>
        <select id={ids.project} className={selectClass} value={projectId ?? ""} disabled={busy} onChange={(e) => void run(() => setThreadProject(threadId, e.target.value || null), "Project changed")}>
          <option value="">No Project</option>
          {kit.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code ? `${p.name} (${p.code})` : p.name}
            </option>
          ))}
        </select>
        <label htmlFor={ids.follow} className="sr-only">
          Follow Up
        </label>
        <select id={ids.follow} className={selectClass} value="" disabled={busy} onChange={(e) => void run(() => followUp(threadId, Number(e.target.value)), "Follow up set")}>
          <option value="">Follow Up In</option>
          {followUpChoices.map((d) => (
            <option key={d} value={d}>
              {d === 1 ? "1 Day" : `${d} Days`}
            </option>
          ))}
        </select>
        <label htmlFor={ids.snooze} className="sr-only">
          Snooze
        </label>
        <select id={ids.snooze} className={selectClass} value="" disabled={busy} onChange={(e) => void run(() => snoozeThread(threadId, Number(e.target.value)), "Snoozed")}>
          <option value="">Snooze For</option>
          {followUpChoices.map((d) => (
            <option key={d} value={d}>
              {d === 1 ? "1 Day" : `${d} Days`}
            </option>
          ))}
        </select>
        {status === "closed" ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => setThreadStatus(threadId, "needs_reply"), "Reopened")}>
            Reopen
          </Button>
        ) : (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => setThreadStatus(threadId, "closed"), "Marked closed")}>
            Mark Closed
          </Button>
        )}
      </div>

      {open ? <Composer key={open} kit={kit} initial={drafts[open]} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/** An AI draft or a saved draft, shown as the compose form so it can be checked, changed and approved. */
export function DraftEditor({ kit, initial, label }: { kit: ComposeKit; initial: ComposeInitial; label: ReactNode }) {
  const [open, setOpen] = useState(Boolean(initial.aiDrafted));
  return (
    <section aria-label={initial.aiDrafted ? "Drafted reply awaiting approval" : "Draft"} className="grid gap-3 rounded-2xl bg-plum/[0.06] p-4 ring-1 ring-plum/25 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">{label}</div>
        <button type="button" className="text-sm underline underline-offset-4 pointer-coarse:min-h-11" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Open Draft"}
        </button>
      </div>
      {open ? <Composer kit={kit} initial={initial} compact /> : <p className="line-clamp-2 text-sm text-muted-foreground">{initial.body}</p>}
    </section>
  );
}

export function NoteForm({ threadId }: { threadId: string }) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      aria-label="Internal note"
      noValidate
      className="grid gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        // The same check the server makes, shown under the note before anything is sent.
        const checked = noteSchema.safeParse({ text });
        if (!checked.success) {
          setError(checked.error.issues[0]?.message ?? "Write the note");
          document.getElementById(id)?.focus();
          return;
        }
        setError(null);
        setBusy(true);
        const result = await addNote(threadId, { text }).catch(() => null);
        setBusy(false);
        if (!result?.ok) return setError(result?.formError ?? genericFailure);
        setText("");
        toast.success("Note added");
        router.refresh();
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        Internal Note
      </label>
      <Textarea
        id={id}
        rows={2}
        value={text}
        maxLength={5000}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (error) setError(null);
        }}
        placeholder="Only the studio team sees this. It is never sent."
        className="bg-card"
      />
      <span id={`${id}-error`}>
        <FormError message={error} />
      </span>
      <div>
        <Button type="submit" variant="outline" disabled={busy || !text.trim()}>
          {busy ? "Adding" : "Add Note"}
        </Button>
      </div>
    </form>
  );
}

/** Unfiled mail: the project AI suggests, or any other, confirmed by a person. */
export function SortingCard({ threadId, suggestion, projects }: { threadId: string; suggestion: { id: string; name: string; code: string | null; reason: string | null } | null; projects: ComposeKit["projects"] }) {
  const router = useRouter();
  const id = useId();
  const [choice, setChoice] = useState(suggestion?.id ?? "");
  const [busy, setBusy] = useState(false);
  const file = async (projectId: string) => {
    if (!projectId) return;
    setBusy(true);
    const result = await setThreadProject(threadId, projectId).catch(() => null);
    setBusy(false);
    if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
    toast.success("Filed to the project");
    router.refresh();
  };
  return (
    <section aria-label="Needs sorting" className="grid gap-3 rounded-2xl bg-ochre/[0.08] p-4 ring-1 ring-ochre/30 sm:p-5">
      <div>
        <p className="font-heading text-[1.3rem] leading-tight">Which Project Is This For?</p>
        <p className="mt-1 text-sm text-muted-foreground">This email could not be matched to a project on its own. Choose one to file it, and future replies will follow.</p>
      </div>
      {suggestion ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/[0.06]">
          <Sparkles aria-hidden className="size-4 text-ochre" strokeWidth={1.7} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">
              Suggested: {suggestion.name}
              {suggestion.code ? ` (${suggestion.code})` : ""}
            </p>
            {suggestion.reason ? <p className="text-muted-foreground">{suggestion.reason}</p> : null}
          </div>
          <Button type="button" disabled={busy} onClick={() => void file(suggestion.id)}>
            File to {suggestion.name}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-56 flex-1 gap-1">
          <label htmlFor={id} className="text-sm font-medium">
            File to Project
          </label>
          <select id={id} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose a Project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.name} (${p.code})` : p.name}
              </option>
            ))}
          </select>
        </div>
        <Button type="button" variant="outline" disabled={busy || !choice} onClick={() => void file(choice)}>
          File Email
        </Button>
      </div>
    </section>
  );
}

/** Next steps AI suggested for a received email. Safe ones run in one click; the rest are links. */
export function SuggestedActions({ messageId, actions }: { messageId: string; actions: { kind: string; label: string; href?: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  if (!actions.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Suggested</span>
      {actions.map((a, i) =>
        a.href ? (
          <a key={`${a.kind}-${i}`} href={a.href} rel="noreferrer noopener" className="inline-flex h-9 items-center rounded-md bg-card px-4 text-sm font-medium ring-1 ring-foreground/12 transition-colors hover:ring-foreground/30 pointer-coarse:h-11">
            {a.label}
          </a>
        ) : (
          <button
            key={`${a.kind}-${i}`}
            type="button"
            disabled={busy !== null}
            className="inline-flex h-9 items-center rounded-md bg-card px-4 text-sm font-medium ring-1 ring-foreground/12 transition-colors hover:ring-foreground/30 disabled:opacity-60 pointer-coarse:h-11"
            onClick={async () => {
              setBusy(i);
              const result = await runSuggestedAction(messageId, i).catch(() => null);
              setBusy(null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              toast.success(result.message);
              router.refresh();
            }}
          >
            {busy === i ? "Working" : a.label}
          </button>
        ),
      )}
    </div>
  );
}
