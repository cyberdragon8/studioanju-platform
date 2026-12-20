"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, generateId } from "ai";
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleCheck,
  Copy,
  FileText,
  FolderKanban,
  GraduationCap,
  Layers,
  Mail,
  MapPin,
  MessagesSquare,
  Package,
  Receipt,
  Sofa,
  Truck,
  UserPlus,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sourceCards, typeOfLabel, type SourceCard } from "@/lib/ask/cards";
import { parseMarkdown, type Inline } from "@/lib/ask/markdown";
import type { AskUIMessage } from "@/lib/ask/types";
import type { AssistantSource, SourceType } from "@/lib/knowledge/types";
import { sourceTypeLabels } from "@/lib/knowledge/types";

// The conversation side of the assistant panel: the answer as it streams in, product cards, source cards for the
// records the answer links to, suggested buttons, follow up questions and copy. The panel owns the text box.

const working: Record<string, string> = {
  "tool-searchRecords": "Searching your studio's records",
  "tool-searchProducts": "Searching the catalogue",
  "tool-listProjects": "Reading your projects",
  "tool-getProject": "Reading the project",
  "tool-getRoom": "Reading the room",
  "tool-listSuppliers": "Reading your suppliers",
  "tool-searchHelp": "Reading the help articles",
  "tool-listTasks": "Reading tasks",
  "tool-listLeads": "Reading leads and enquiries",
  "tool-listDeliveries": "Reading orders and deliveries",
  "tool-emailsNeedingReply": "Reading project email",
  "tool-financeSummary": "Reading invoices and bills",
};

export const typeIcons: Record<SourceType | "page", LucideIcon> = {
  project: FolderKanban,
  client: UserRound,
  lead: UserPlus,
  room: Sofa,
  room_costs: Sofa,
  scheme: Layers,
  document: FileText,
  meeting: MessagesSquare,
  site_visit: MapPin,
  mail: Mail,
  task: CircleCheck,
  order: Package,
  invoice: Receipt,
  bill: Receipt,
  supplier: Truck,
  supplier_terms: Truck,
  help: BookOpen,
  lesson: GraduationCap,
  page: ArrowRight,
};

/** The conversation and its controls. Each conversation has its own id, so it can be saved and reopened. */
export function useAsk() {
  const [session, setSession] = useState<{ id: string; messages: AskUIMessage[] }>(() => ({ id: generateId(), messages: [] }));
  const transport = useMemo(() => new DefaultChatTransport<AskUIMessage>({ api: "/api/ask" }), []);
  const chat = useChat<AskUIMessage>({ id: session.id, messages: session.messages, transport });
  const { sendMessage, stop, clearError, status } = chat;
  const busy = status === "submitted" || status === "streaming";

  const ask = useCallback(
    (question: string) => {
      const text = question.replace(/\s+/g, " ").trim().slice(0, 1000);
      if (!text || busy) return false;
      void sendMessage({ text }, { body: { pathname: window.location.pathname } });
      return true;
    },
    [busy, sendMessage],
  );

  /** A new, empty conversation. */
  const reset = useCallback(() => {
    if (busy) void stop();
    clearError();
    setSession({ id: generateId(), messages: [] });
  }, [busy, clearError, stop]);

  /** Opens a saved conversation. */
  const reopen = useCallback(
    (id: string, messages: AskUIMessage[]) => {
      if (busy) void stop();
      clearError();
      setSession({ id, messages });
    },
    [busy, clearError, stop],
  );

  return { ...chat, busy, ask, reset, reopen };
}

export type AskChat = ReturnType<typeof useAsk>;

// The route answers refusals as JSON with an error the person can read. Anything else gets a plain message.
function errorText(error: Error | undefined) {
  if (!error) return null;
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {}
  return "The assistant could not answer just now. Try again in a moment.";
}

function InlineText({ nodes, onNavigate }: { nodes: Inline[]; onNavigate: () => void }) {
  return (
    <>
      {nodes.map((node, i) =>
        node.type === "text" ? (
          <Fragment key={i}>{node.text}</Fragment>
        ) : node.type === "bold" ? (
          <strong key={i} className="font-semibold">
            <InlineText nodes={node.children} onNavigate={onNavigate} />
          </strong>
        ) : (
          <Link key={i} href={node.href} onClick={onNavigate} className="font-medium underline decoration-brand/70 underline-offset-[3px] hover:decoration-2">
            <InlineText nodes={node.children} onNavigate={onNavigate} />
          </Link>
        ),
      )}
    </>
  );
}

/** An answer's words, with paragraphs, lists, bold and links. Built from React elements, never from HTML. */
export function AnswerText({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="grid gap-3 text-[15px] leading-relaxed">
      {blocks.map((block, i) =>
        block.type === "list" ? (
          block.ordered ? (
            <ol key={i} className="grid list-decimal gap-1.5 pl-5 marker:text-muted-foreground">
              {block.items.map((item, j) => (
                <li key={j}>
                  <InlineText nodes={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ol>
          ) : (
            <ul key={i} className="grid list-disc gap-1.5 pl-5 marker:text-muted-foreground">
              {block.items.map((item, j) => (
                <li key={j}>
                  <InlineText nodes={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          )
        ) : block.type === "heading" ? (
          <p key={i} className="font-semibold">
            <InlineText nodes={block.children} onNavigate={onNavigate} />
          </p>
        ) : (
          <p key={i}>
            <InlineText nodes={block.children} onNavigate={onNavigate} />
          </p>
        ),
      )}
    </div>
  );
}

type ProductOut = { id: string; name: string; supplier: string; price: string | null; image: string | null; href: string };

function ProductCards({ products, onNavigate }: { products: ProductOut[]; onNavigate: () => void }) {
  if (!products.length) return null;
  return (
    <ul aria-label="Products found" className="grid gap-2 sm:grid-cols-2">
      {products.slice(0, 6).map((p) => (
        <li key={p.id}>
          <Link href={p.href} onClick={onNavigate} className="flex min-h-16 items-center gap-3 rounded-md bg-background p-2 pr-3 ring-1 ring-border transition-colors hover:bg-muted/60">
            {p.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
              <img src={p.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-12 shrink-0 rounded-sm bg-white object-contain p-1 ring-1 ring-border" />
            ) : (
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-sm bg-muted">
                <Sofa className="size-4 text-muted-foreground" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{p.name}</span>
              <span className="block truncate text-[13px] text-muted-foreground">{p.supplier}</span>
            </span>
            {p.price ? <span className="shrink-0 text-sm">{p.price}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SourceCards({ cards, onNavigate }: { cards: SourceCard[]; onNavigate: () => void }) {
  if (!cards.length) return null;
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Sources</h4>
      <ul aria-label="Sources" className="flex flex-wrap gap-1.5">
        {cards.map((c) => {
          const Icon = typeIcons[c.type];
          return (
            <li key={c.href} className="min-w-0 max-w-full">
              <Link
                href={c.href}
                onClick={onNavigate}
                className="flex min-h-9 max-w-full items-center gap-2 rounded-[3px] border border-border bg-background px-2.5 py-1 text-[13px] transition-colors hover:bg-muted/60 pointer-coarse:min-h-11"
              >
                <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                <span className="sr-only">{c.type === "page" ? "Page" : sourceTypeLabels[c.type]}: </span>
                <span className="truncate font-medium">{c.title}</span>
                {c.project && !c.title.includes(c.project) ? <span className="truncate text-muted-foreground">{c.project}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Every record the assistant was given or found for this answer, for the source cards.
function knownSources(message: AskUIMessage): AssistantSource[] {
  const out: AssistantSource[] = [];
  for (const part of message.parts) {
    if (part.type === "data-sources") out.push(...part.data);
    else if (part.type === "tool-searchRecords" && part.state === "output-available" && "results" in part.output) {
      for (const r of part.output.results) {
        const type = typeOfLabel(r.kind);
        if (type) out.push({ id: r.href, type, title: r.title, url: r.href, project: r.project });
      }
    }
  }
  return out;
}

const textOfMessage = (m: AskUIMessage) =>
  m.parts
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join("\n\n")
    .trim();

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() => {
        // Links are kept as plain words when copied.
        void navigator.clipboard?.writeText(text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "")).then(
          () => setCopied(true),
          () => {},
        );
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-10"
    >
      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      {copied ? "Copied" : "Copy Answer"}
    </button>
  );
}

function AssistantMessage({ message, live, latest, onNavigate, onAsk }: { message: AskUIMessage; live: boolean; latest: boolean; onNavigate: () => void; onAsk: (q: string) => void }) {
  const pending = live ? message.parts.findLast((p) => p.type in working && "state" in p && (p.state === "input-streaming" || p.state === "input-available")) : undefined;
  const actions: { label: string; href: string }[] = [];
  const blocks: ReactNode[] = [];
  let followups: string[] = [];
  message.parts.forEach((part, i) => {
    if (part.type === "text") {
      if (part.text.trim()) blocks.push(<AnswerText key={i} text={part.text} onNavigate={onNavigate} />);
    } else if (part.type === "tool-searchProducts" && part.state === "output-available" && "products" in part.output) {
      blocks.push(<ProductCards key={i} products={part.output.products} onNavigate={onNavigate} />);
    } else if (part.type === "tool-suggestAction" && part.state === "output-available" && "label" in part.output) {
      const { label, href } = part.output;
      if (label && href && !actions.some((a) => a.href === href)) actions.push({ label, href });
    } else if (part.type === "data-followups") followups = part.data;
  });
  const text = textOfMessage(message);
  const cards = useMemo(() => (live ? [] : sourceCards(text, knownSources(message))), [live, text, message]);
  return (
    <div className="grid gap-4">
      {blocks}
      {pending ? <p className="text-sm text-muted-foreground">{working[pending.type]}</p> : null}
      {actions.length && !live ? (
        <div className="flex flex-wrap gap-2">
          {actions.slice(0, 3).map((a) => (
            <Link key={a.href} href={a.href} onClick={onNavigate} className="inline-flex h-9 items-center gap-2 rounded-md bg-foreground px-3.5 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
              {a.label}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          ))}
        </div>
      ) : null}
      <SourceCards cards={cards} onNavigate={onNavigate} />
      {!live && text ? (
        <div className="-mx-2 -mt-1 flex">
          <CopyButton text={text} />
        </div>
      ) : null}
      {latest && !live && followups.length ? (
        <div className="border-t border-border pt-3">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">Ask Next</h4>
          <ul aria-label="Follow up questions" className="grid">
            {followups.map((f) => (
              <li key={f}>
                <button type="button" onClick={() => onAsk(f)} className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted/60 pointer-coarse:min-h-11">
                  <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">{f}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** The conversation, newest at the bottom, following the answer as it streams in. */
export function AskConversation({ chat, onNavigate }: { chat: AskChat; onNavigate: () => void }) {
  const { messages, status, error, ask } = chat;
  const scroller = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  const thinking = status === "submitted" || (status === "streaming" && last?.role === "assistant" && !last.parts.some((p) => p.type === "text" && p.text.trim()) && !last.parts.some((p) => p.type in working));
  return (
    <div ref={scroller} role="log" aria-label="Assistant conversation" aria-busy={chat.busy} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
      <div className="grid gap-7">
        {messages.map((m) =>
          m.role === "user" ? (
            <p key={m.id} className="ml-auto max-w-[85%] rounded-md bg-muted px-3.5 py-2 text-[15px] font-medium">
              {m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")}
            </p>
          ) : (
            <AssistantMessage key={m.id} message={m} live={chat.busy && m.id === last?.id} latest={m.id === last?.id} onNavigate={onNavigate} onAsk={ask} />
          ),
        )}
        {thinking ? <p className="text-sm text-muted-foreground">Looking through your studio&apos;s records</p> : null}
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {errorText(error)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
