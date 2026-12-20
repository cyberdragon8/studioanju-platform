"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { markMessagesRead, sendMessage } from "@/app/(app)/messages/actions";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import type { ThreadMessage } from "@/lib/messages/server";
import type { MessageSide } from "@/lib/messages/unread";
import { cn } from "@/lib/utils";
import { MESSAGE_MAX, messageSchema } from "@/lib/validation/messages";

const when = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });

/**
 * A project's conversation between the client and the studio, oldest at the top, with a box to write a new
 * message under it. Whatever the other side wrote is marked as read once it has been shown here.
 */
export function MessageThread({ projectId, side, messages, emptyText, className, compact, preview }: { projectId: string; side: MessageSide; messages: ThreadMessage[]; emptyText: string; className?: string; /** The tighter look used inside a project. */ compact?: boolean; /** Shown to the studio as the client would see it, so nothing is marked as read. */ preview?: boolean }) {
  const router = useRouter();
  const id = useId();
  const list = useRef<HTMLOListElement>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasUnread = messages.some((m) => m.unread);
  const newest = messages.at(-1)?.id;

  // The newest message is at the bottom, so start there.
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [newest]);

  useEffect(() => {
    if (hasUnread && !preview) void markMessagesRead(projectId).catch(() => undefined);
  }, [hasUnread, projectId, newest, preview]);

  const mine = (m: ThreadMessage) => (side === "studio") === m.fromStudio;

  return (
    <div className={cn("grid", compact ? "gap-3" : "gap-5", className)}>
      {messages.length ? (
        <ol ref={list} aria-label="Messages" className="grid max-h-[34rem] gap-3 overflow-y-auto overscroll-contain pr-1">
          {messages.map((m) => (
            <li key={m.id} className={cn("flex", mine(m) ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[min(36rem,88%)] rounded-2xl", compact ? "px-3.5 py-2.5 text-sm" : "px-4 py-3", mine(m) ? "rounded-br-md bg-foreground text-background" : "rounded-bl-md bg-background ring-1 ring-foreground/10")}>
                <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", compact ? "text-[13px]" : "text-sm", mine(m) ? "text-background/75" : "text-muted-foreground")}>
                  <span className={cn("font-semibold", mine(m) ? "text-background" : "text-foreground")}>{mine(m) ? "You" : m.authorName}</span>
                  <span>{when.format(new Date(m.at))}</span>
                  {m.unread ? <Pill tone="brand">New</Pill> : null}
                </p>
                <p className="mt-1 whitespace-pre-line break-words leading-relaxed">{m.body}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className={compact ? "text-sm text-muted-foreground" : "rounded-2xl border border-dashed border-foreground/15 bg-background/60 px-5 py-6 text-[15px] leading-relaxed text-muted-foreground"}>{emptyText}</p>
      )}

      <form
        noValidate
        aria-label="Write a message"
        className="grid gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          // The same check the server makes, shown under the message before anything is sent.
          const checked = messageSchema.safeParse({ body });
          if (!checked.success) {
            setError(checked.error.issues[0]?.message ?? "Write a message first");
            document.getElementById(id)?.focus();
            return;
          }
          setError(null);
          setBusy(true);
          const result = await sendMessage(projectId, { body }).catch(() => null);
          setBusy(false);
          if (!result?.ok) return setError(result?.formError ?? "That did not send. Check your connection and try again.");
          setBody("");
          toast.success("Message sent");
          router.refresh();
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          {side === "client" ? "Your Message" : "Reply to the Client"}
        </label>
        <Textarea
          id={id}
          rows={3}
          maxLength={MESSAGE_MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-msg`}
          className={cn("bg-background", compact ? "min-h-20 text-sm" : "min-h-24 text-base")}
          placeholder={side === "client" ? "Ask a question or share a thought with your designer" : "Write your reply"}
        />
        <div id={`${id}-msg`} className="min-h-5 text-sm">
          {error ? (
            <p role="alert" className="font-medium text-destructive">
              {error}
            </p>
          ) : body.length > MESSAGE_MAX - 400 ? (
            <p className="text-muted-foreground">{(MESSAGE_MAX - body.length).toLocaleString("en-AU")} characters left</p>
          ) : null}
        </div>
        <div>
          <Button type="submit" disabled={busy} className="pointer-coarse:h-11">
            {busy ? "Sending" : "Send Message"}
          </Button>
        </div>
      </form>
    </div>
  );
}
