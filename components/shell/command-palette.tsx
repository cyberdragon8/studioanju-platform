"use client";

import {
  ArrowRight,
  AtSign,
  Bell,
  BookOpen,
  Camera,
  CircleCheck,
  CornerDownLeft,
  FileText,
  FolderKanban,
  GraduationCap,
  History,
  Inbox,
  Mail,
  MessageSquareText,
  Monitor,
  Moon,
  PenLine,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sofa,
  Sun,
  Truck,
  UserPlus,
  UserRound,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { paletteConversation, paletteProjectName, paletteRecent, paletteSearch, type PaletteRecent, type PaletteResults } from "@/app/(app)/palette-actions";
import { exampleQuestions, looksLikeQuestion, pageKind } from "@/lib/ask/question";
import type { AskUIMessage } from "@/lib/ask/types";
import type { LearnRole } from "@/content/learn/types";
import { lessonMatches } from "@/lib/learn/search";
import { cn } from "@/lib/utils";
import { AskConversation, useAsk } from "./ask-panel";

// The assistant panel: one box to find anything and to ask anything. Opens with Cmd K or Ctrl K anywhere, with "/"
// when not typing in a field, from the Search box in the side menu and from the Ask button at the top of the page.
// As the person types, matching records, pages and actions show under the box. Enter opens the highlighted one.
// The last row always asks the assistant, and is highlighted when the text reads like a question. The conversation
// then carries on in the same panel. Closing the panel starts afresh next time; recent chats can be reopened.

export const OPEN_PALETTE_EVENT = "studioanju:open-palette";
export const openPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));

const subscribeNothing = () => () => {};
const isApple = () => /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);

/** The keyboard shortcut, in the reader's own terms. Plain text in a soft key shape, not a code font. */
export function ShortcutHint({ className }: { className?: string }) {
  const apple = useSyncExternalStore(subscribeNothing, isApple, () => false);
  return (
    <kbd aria-hidden className={cn("inline-flex h-6 items-center rounded-md border border-current/20 px-1.5 font-sans text-[11px] font-medium leading-none tracking-wide opacity-70", className)}>
      {apple ? "⌘ K" : "Ctrl K"}
    </kbd>
  );
}

type Entry = {
  id: string;
  group: string;
  label: string;
  detail?: string | null;
  icon?: LucideIcon;
  image?: string | null;
  meta?: string | null;
  href?: string;
  run?: () => void;
  // A question for the assistant.
  ask?: string;
  // A saved conversation to reopen.
  reopen?: string;
};

export type PalettePage = { href: string; label: string };

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
const matches = (label: string, q: string) => {
  const text = label.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
};

function greeting(name: string) {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return name ? `${part}, ${name}` : part;
}

const ASK_ID = "ask-assistant";

export function CommandPalette({ pages = [], firstName = "", finance = false, learnRole = null }: { pages?: PalettePage[]; firstName?: string; finance?: boolean; learnRole?: LearnRole | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ q: string; data: PaletteResults } | null>(null);
  const [recent, setRecent] = useState<PaletteRecent | null>(null);
  // Null means the natural choice: the ask row for a question, otherwise the first row.
  const [active, setActive] = useState<number | null>(null);
  const [projectName, setProjectName] = useState<{ id: string; name: string | null } | null>(null);
  const ids = { list: useId(), label: useId() };
  const chat = useAsk();
  const { reset: resetChat, ask, reopen } = chat;
  const talking = chat.messages.length > 0;

  const focusInput = () => requestAnimationFrame(() => input.current?.focus());

  const show = useCallback(() => {
    setQ("");
    setResults(null);
    setActive(null);
    setOpen(true);
    // Open straight away as well: the dialog's close event can arrive after a quick reopen and must not win.
    const el = dialog.current;
    if (el && !el.open) {
      el.showModal();
      input.current?.focus();
    }
  }, []);

  // Closing the panel ends the conversation. It is saved, so it can be reopened from Recent Chats.
  const close = useCallback(() => {
    setOpen(false);
    resetChat();
  }, [resetChat]);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (open) requestAnimationFrame(() => input.current?.focus());
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) close();
        else show();
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target) && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, show);
    };
  }, [show, close]);

  // Recent projects and chats for the empty panel, fetched each time it opens.
  useEffect(() => {
    if (!open) return;
    let live = true;
    paletteRecent()
      .then((r) => live && setRecent(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open]);

  // Searches a moment after typing stops. Answers to older searches are dropped.
  useEffect(() => {
    if (!open || talking) return;
    const term = q.trim();
    if (term.length < 2) return;
    const id = ++request.current;
    const timer = setTimeout(() => {
      paletteSearch(term)
        .then((data) => {
          if (id === request.current) setResults({ q: term, data });
        })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [q, open, talking]);

  const projectId = pathname.match(/^\/projects\/([0-9a-f-]{36})/)?.[1] ?? null;

  // On a project page, the example questions name the project.
  useEffect(() => {
    if (!open || !projectId || projectName?.id === projectId) return;
    let live = true;
    paletteProjectName(projectId)
      .then((name) => live && setProjectName({ id: projectId, name }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, projectId, projectName?.id]);

  const kind = pageKind(pathname);
  const knownName = projectName?.id === projectId ? projectName?.name : null;
  const examples = useMemo(() => exampleQuestions(kind === "project" ? (knownName ? { kind: "project", projectName: knownName } : { kind: "other" }) : { kind }, { finance }), [kind, knownName, finance]);

  const send = useCallback(
    (question: string) => {
      if (ask(question)) setQ("");
      setActive(null);
      focusInput();
    },
    [ask],
  );

  const term = q.trim();
  const data = term.length >= 2 && results ? results.data : null;
  const searching = term.length >= 2 && results?.q !== term;
  const question = looksLikeQuestion(term);

  const entries = useMemo(() => {
    const list: Entry[] = [];
    if (talking) return list;
    if (!term) {
      for (const e of examples) list.push({ id: `example-${e}`, group: "Try Asking", label: e, icon: MessageSquareText, ask: e });
      for (const c of recent?.conversations ?? []) list.push({ id: `chat-${c.id}`, group: "Recent Chats", label: c.title, icon: History, reopen: c.id });
      for (const p of recent?.projects ?? []) list.push({ id: `recent-${p.id}`, group: "Recent Projects", label: p.name, detail: p.detail, icon: FolderKanban, href: `/projects/${p.id}` });
      return list;
    }

    for (const p of pages.filter((p) => matches(p.label, term)).slice(0, 4)) list.push({ id: `page-${p.href}`, group: "Pages", label: p.label, icon: ArrowRight, href: p.href });
    const actions: Entry[] = [
      { id: "new-project", group: "Actions", label: "New Project", icon: Plus, href: "/projects/new" },
      projectId
        ? { id: "new-render", group: "Actions", label: "New Render", detail: "For this project", icon: Camera, href: `/projects/${projectId}/renders` }
        : { id: "new-render", group: "Actions", label: "New Render", detail: "Choose a project first", icon: Camera, href: "/projects" },
      { id: "inbox", group: "Actions", label: "Open Inbox", detail: "Needs You", icon: Inbox, href: "/inbox" },
      { id: "inbox-email", group: "Actions", label: "Open Email", detail: "In the Inbox", icon: AtSign, href: "/inbox/email" },
      { id: "new-email", group: "Actions", label: "New Email", icon: PenLine, href: "/inbox/email?compose=new" },
      { id: "inbox-activity", group: "Actions", label: "Open Inbox Activity", icon: Inbox, href: "/inbox/activity" },
      { id: "settings", group: "Actions", label: "Open Settings", detail: "Team, templates, branding, proposals, email, accounting and the assistant", icon: Settings, href: "/settings" },
      { id: "my-security", group: "Actions", label: "My Security", detail: "Passkeys and devices", icon: ShieldCheck, href: "/settings/security" },
      { id: "notifications", group: "Actions", label: "My Notifications", icon: Bell, href: "/settings/notifications" },
      ...(theme !== "light" ? [{ id: "theme-light", group: "Actions", label: "Switch to Light Theme", icon: Sun, run: () => setTheme("light") }] : []),
      ...(theme !== "dark" ? [{ id: "theme-dark", group: "Actions", label: "Switch to Dark Theme", icon: Moon, run: () => setTheme("dark") }] : []),
      ...(theme !== "system" ? [{ id: "theme-system", group: "Actions", label: "Use the Device Theme", icon: Monitor, run: () => setTheme("system") }] : []),
    ];
    list.push(...actions.filter((a) => matches(`${a.label} ${a.detail ?? ""}`, term)));
    // Lessons answer "How do I..." straight away, before the search results arrive.
    for (const s of lessonMatches(term, learnRole)) list.push({ id: `lesson-${s.id}`, group: "Lessons", label: s.title, detail: s.caption, icon: GraduationCap, href: `/learn/${s.module}/${s.slug}` });

    if (data) {
      for (const r of data.rooms.slice(0, 3)) list.push({ id: `schemes-${r.id}`, group: "Actions", label: `Propose Schemes for ${r.name}`, detail: r.projectName, icon: Wand2, href: `/projects/${r.projectId}/rooms/${r.id}/schemes` });
      for (const p of data.projects.slice(0, 3)) list.push({ id: `selections-${p.id}`, group: "Actions", label: `Open Selections for ${p.name}`, icon: Sofa, href: `/projects/${p.id}/schedule` });
      if (!projectId) for (const p of data.projects.slice(0, 2)) list.push({ id: `render-${p.id}`, group: "Actions", label: `New Render for ${p.name}`, icon: Camera, href: `/projects/${p.id}/renders` });

      for (const p of data.projects) list.push({ id: `project-${p.id}`, group: "Projects", label: p.name, detail: p.detail, icon: FolderKanban, href: `/projects/${p.id}` });
      for (const c of data.clients) list.push({ id: `client-${c.id}`, group: "Clients", label: c.name, icon: UserRound, href: `/clients/${c.id}` });
      for (const l of data.leads) list.push({ id: `lead-${l.id}`, group: "Leads", label: l.name, detail: l.detail, icon: UserPlus, href: `/leads/${l.id}` });
      for (const r of data.rooms) list.push({ id: `room-${r.id}`, group: "Rooms", label: r.name, detail: r.projectName, icon: Sofa, href: `/projects/${r.projectId}/schedule` });
      for (const t of data.tasks) list.push({ id: `task-${t.id}`, group: "Tasks", label: t.title, detail: t.done ? `${t.projectName}, done` : t.projectName, icon: CircleCheck, href: `/projects/${t.projectId}/tasks/${t.id}` });
      for (const m of data.emails) list.push({ id: `email-${m.id}`, group: "Emails", label: m.subject, detail: m.projectName, icon: Mail, href: m.projectId ? `/projects/${m.projectId}/mail?thread=${m.id}` : `/inbox/email?view=all&thread=${m.id}` });
      for (const d of data.documents) list.push({ id: `document-${d.id}`, group: "Documents", label: d.name, detail: d.projectName, icon: FileText, href: `/projects/${d.projectId}/documents/${d.id}` });
      for (const p of data.products) list.push({ id: `product-${p.id}`, group: "Products", label: p.name, detail: p.detail, image: p.image, meta: p.price, href: `/catalogue/${p.id}` });
      for (const s of data.suppliers) list.push({ id: `supplier-${s.id}`, group: "Suppliers", label: s.name, icon: Truck, href: `/suppliers/${s.id}` });
      for (const h of data.help) list.push({ id: `help-${h.slug}`, group: "Help", label: h.title, detail: h.summary, icon: BookOpen, href: `/help/${h.slug}` });
    }
    // Always last: ask the assistant.
    list.push({ id: ASK_ID, group: "Assistant", label: `Ask the Assistant: ${term}`, icon: MessageSquareText, ask: term });
    return list;
  }, [data, examples, pages, projectId, recent, setTheme, talking, term, theme, learnRole]);

  const fallback = question && entries.length ? entries.length - 1 : 0;
  const current = Math.min(active ?? fallback, Math.max(0, entries.length - 1));
  const optionId = (i: number) => `${ids.list}-${i}`;

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    if (entry.ask) return send(entry.ask);
    if (entry.reopen) {
      const id = entry.reopen;
      void paletteConversation(id).then((saved) => {
        if (saved) reopen(saved.id, saved.messages as AskUIMessage[]);
        focusInput();
      });
      return;
    }
    close();
    if (entry.run) entry.run();
    else if (entry.href) router.push(entry.href);
  };

  // Keep the highlighted option in view while moving with the arrow keys.
  const listId = ids.list;
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, open, listId]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (talking) {
      if (e.key === "Enter") {
        e.preventDefault();
        if (term) send(term);
      }
      return;
    }
    const n = entries.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(n ? (current + 1) % n : 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(n ? (current - 1 + n) % n : 0);
    } else if (e.key === "Home" && !term) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && !term) {
      e.preventDefault();
      setActive(Math.max(0, n - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(entries[current]);
    }
  };

  const groups = [...new Set(entries.map((e) => e.group))];

  return (
    <dialog
      ref={dialog}
      aria-label="Assistant"
      onClose={() => {
        if (!dialog.current?.open) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className={cn(
        "m-0 mx-auto mt-[max(1rem,7vh)] w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-xl bg-card p-0 text-foreground shadow-2xl ring-1 ring-border backdrop:bg-foreground/35 backdrop:backdrop-blur-[2px] open:flex open:flex-col",
        // On a phone the panel fills the screen.
        "max-sm:mt-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:rounded-none",
        talking ? "h-[min(48rem,86dvh)] max-h-[86dvh]" : "h-auto max-h-[min(44rem,86dvh)]",
      )}
    >
      {open ? (
        <>
          <div className="flex items-center gap-3 border-b border-border pl-5 pr-2.5 max-sm:pt-[env(safe-area-inset-top)]">
            {talking ? <MessageSquareText aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.7} /> : <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
            <label id={ids.label} className="sr-only">
              {talking ? "Ask a follow up question" : "Search or ask a question"}
            </label>
            <input
              ref={input}
              {...(talking
                ? { "aria-labelledby": ids.label }
                : {
                    role: "combobox",
                    "aria-expanded": true,
                    "aria-controls": ids.list,
                    "aria-labelledby": ids.label,
                    "aria-autocomplete": "list" as const,
                    "aria-activedescendant": entries.length ? optionId(current) : undefined,
                  })}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={talking || question}
              maxLength={1000}
              enterKeyHint={talking || question ? "send" : "go"}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(null);
              }}
              onKeyDown={onKeyDown}
              placeholder={talking ? "Ask a follow up question" : "Search, or ask anything about your studio"}
              className="h-14 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted-foreground"
            />
            {talking ? (
              chat.busy ? (
                <button type="button" onClick={() => void chat.stop()} className="inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-11">
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    resetChat();
                    setQ("");
                    setActive(null);
                    focusInput();
                  }}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted pointer-coarse:h-11"
                >
                  <Plus aria-hidden className="size-4" />
                  New Chat
                </button>
              )
            ) : null}
            <button type="button" onClick={close} className="inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-11">
              Close
            </button>
          </div>

          {talking ? (
            <AskConversation chat={chat} onNavigate={close} />
          ) : (
            <>
              <p role="status" aria-live="polite" className="sr-only">
                {searching ? "Searching" : data ? `${entries.length - 1} ${entries.length - 1 === 1 ? "result" : "results"}` : ""}
              </p>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-2.5">
                {!term ? (
                  <div className="px-3 pb-1 pt-5">
                    <h2 className="font-heading text-2xl leading-tight">{greeting(firstName)}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Find any project, client, email or product, or ask a question about your studio.</p>
                  </div>
                ) : null}
                <div id={ids.list} role="listbox" aria-labelledby={ids.label} className="grid gap-1">
                  {groups.map((group, g) => (
                    <div key={group} role="presentation">
                      <div id={`${ids.list}-g${g}`} aria-hidden className="px-3 pb-1 pt-4 text-xs font-medium text-muted-foreground">
                        {group}
                      </div>
                      <div role="group" aria-labelledby={`${ids.list}-g${g}`} className="grid gap-px">
                        {entries.map((entry, i) =>
                          entry.group !== group ? null : (
                            <div
                              key={entry.id}
                              id={optionId(i)}
                              role="option"
                              aria-selected={i === current}
                              aria-label={entry.id === ASK_ID ? entry.label : undefined}
                              onMouseMove={() => i !== current && setActive(i)}
                              onClick={() => choose(entry)}
                              className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-1.5 transition-colors", i === current ? "bg-muted" : "hover:bg-muted/60")}
                            >
                              {entry.group === "Products" ? (
                                entry.image ? (
                                  // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                                  <img src={entry.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-10 shrink-0 rounded-sm bg-white object-contain p-1 ring-1 ring-border" />
                                ) : (
                                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-muted">
                                    <Sofa className="size-4 text-muted-foreground" />
                                  </span>
                                )
                              ) : entry.icon ? (
                                <entry.icon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.7} />
                              ) : null}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">
                                  {entry.id === ASK_ID ? (
                                    <>
                                      <span className="font-medium">Ask the Assistant</span>
                                      <span className="ml-2 text-muted-foreground">{term}</span>
                                    </>
                                  ) : (
                                    <span className="font-medium">{entry.label}</span>
                                  )}
                                </span>
                                {entry.detail ? <span className="block truncate text-sm text-muted-foreground">{entry.detail}</span> : null}
                              </span>
                              {entry.meta ? <span className="shrink-0 text-sm text-muted-foreground">{entry.meta}</span> : null}
                              {i === current ? <CornerDownLeft aria-hidden className="size-4 shrink-0 text-muted-foreground max-sm:hidden" /> : null}
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {searching && !data ? <p className="px-3 pt-3 text-sm text-muted-foreground">Searching</p> : null}
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-t border-border px-5 py-2.5 text-xs text-muted-foreground max-sm:pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            <span className="flex gap-4 max-sm:hidden">
              {talking ? (
                <span>Enter to ask</span>
              ) : (
                <>
                  <span>Arrows to move</span>
                  <span>Enter to open or ask</span>
                </>
              )}
              <span>Esc to close</span>
            </span>
            <span>AI can make mistakes. Check important details.</span>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

/** The Search box at the top of the side menu. Folds to an icon with the menu. */
export function SidebarSearchButton({ collapsed }: { collapsed: boolean }) {
  return (
    <button
      type="button"
      onClick={openPalette}
      data-guide="nav.search"
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      aria-label={collapsed ? "Search" : undefined}
      title={collapsed ? "Search" : undefined}
      className={cn(
        "flex items-center rounded-md text-[14px] text-sidebar-foreground/70 ring-1 ring-white/[0.08] transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
        collapsed ? "mx-auto size-11 justify-center" : "h-10 w-full gap-3 px-2.5 pointer-coarse:h-11",
      )}
    >
      <Search aria-hidden className="size-[18px] shrink-0 text-sidebar-foreground/50" strokeWidth={1.6} />
      {collapsed ? null : (
        <>
          <span className="flex-1 text-left">Search or Ask</span>
          <ShortcutHint />
        </>
      )}
    </button>
  );
}

/** The search icon in the phone and tablet top bar. */
export function TopBarSearchButton() {
  return (
    <button type="button" onClick={openPalette} aria-haspopup="dialog" aria-label="Search" className="inline-flex size-11 items-center justify-center rounded-md">
      <Search aria-hidden className="size-5" />
    </button>
  );
}
