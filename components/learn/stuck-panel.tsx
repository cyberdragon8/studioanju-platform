"use client";

import { ArrowRight, BookOpen, GraduationCap, LifeBuoy, PlayCircle, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getArticle, routeHelp } from "@/content/help/registry";
import { allSteps, getModule } from "@/content/learn/modules";
import type { LearnRole } from "@/content/learn/types";
import { matchRoute, stepsForRoute } from "@/lib/learn/routes";
import { cn } from "@/lib/utils";
import { OPEN_STUCK_EVENT, startTour } from "./events";

// Typing in a field the person can see. A field left focused on a page that has been moved away from does not count.
const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) && (typeof el.checkVisibility !== "function" || el.checkVisibility());
const lessonRoutes = [...new Set(allSteps.map((s) => s.route))];
const helpRoutes = Object.keys(routeHelp);

/**
 * When Stuck: the help panel for the page you are on. Show Me How runs the spotlight tour here, then come the
 * lessons for this page, its help article and Contact Support. Opens from Help for This Page or the ? key.
 */
export function StuckPanel({ role }: { role: LearnRole }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [articleSlug, setArticleSlug] = useState<string | null>(null);
  const titleId = useId();

  const route = matchRoute(pathname, lessonRoutes);
  const steps = route ? stepsForRoute(route, role).filter((s) => !getModule(s.module)?.pendingCapture) : [];
  const helpRoute = matchRoute(pathname, helpRoutes);
  const article = getArticle(articleSlug ?? (helpRoute ? routeHelp[helpRoute] : "getting-started")) ?? getArticle("getting-started");

  const show = useCallback((slug: string | null) => {
    setArticleSlug(slug);
    setOpen(true);
  }, []);

  useEffect(() => {
    const onOpen = (e: Event) => {
      e.preventDefault();
      show(((e as CustomEvent).detail?.article as string | null) ?? null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (document.querySelector("dialog[open]") || document.querySelector("[data-learn-tour]")) return;
      e.preventDefault();
      show(null);
    };
    window.addEventListener(OPEN_STUCK_EVENT, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_STUCK_EVENT, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, [show]);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // Moving to another page closes the panel.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the panel belongs to the page it opened on
  useEffect(() => setOpen(false), [pathname]);

  const close = () => setOpen(false);
  const row = "group flex min-h-12 items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted";

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className={cn(
        "m-0 ml-auto h-dvh max-h-dvh w-full max-w-md bg-card p-0 text-card-foreground shadow-2xl ring-1 ring-foreground/10 backdrop:bg-foreground/30 open:flex open:flex-col",
        "motion-safe:open:animate-in motion-safe:open:slide-in-from-right-8 motion-safe:open:fade-in-0 motion-safe:open:duration-300",
      )}
    >
      {open ? (
        <>
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 pb-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
            <div>
              <p className="eyebrow">When Stuck</p>
              <h2 id={titleId} className="mt-2 text-base">
                Help for This Page
              </h2>
            </div>
            <button type="button" onClick={close} className="-mr-2 inline-flex size-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11">
              <X aria-hidden className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
            {steps.length ? (
              <button
                type="button"
                onClick={() => {
                  close();
                  startTour(steps.map((s) => s.id));
                }}
                className="flex w-full items-center gap-4 rounded-xl bg-primary px-5 py-4 text-left text-primary-foreground shadow-[var(--shadow-soft)] transition-transform motion-safe:hover:-translate-y-px"
              >
                <PlayCircle aria-hidden className="size-8 shrink-0" strokeWidth={1.4} />
                <span>
                  <span className="block text-base font-medium">Show Me How</span>
                  <span className="block text-sm opacity-80">A quick tour of this page, {steps.length === 1 ? "one step" : `${steps.length} steps`}</span>
                </span>
              </button>
            ) : (
              <p className="px-3 text-sm text-muted-foreground">There is no guided tour for this page yet. The help article below explains it.</p>
            )}

            {steps.length ? (
              <section aria-label="Lessons for this page" className="mt-7">
                <h3 className="px-3 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Lessons for This Page</h3>
                <ul className="mt-2 grid gap-0.5">
                  {steps.map((s) => (
                    <li key={s.id}>
                      <Link href={`/learn/${s.module}/${s.slug}`} onClick={close} className={row}>
                        <GraduationCap aria-hidden className="size-5 shrink-0 text-clay" strokeWidth={1.6} />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{s.title}</span>
                          <span className="block text-sm text-muted-foreground">{s.caption}</span>
                        </span>
                        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-label="More help" className="mt-7">
              <h3 className="px-3 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">More Help</h3>
              <ul className="mt-2 grid gap-0.5">
                {article ? (
                  <li>
                    <Link href={`/help/${article.slug}`} onClick={close} className={row}>
                      <BookOpen aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">Read the Help Article</span>
                        <span className="block text-sm text-muted-foreground">{article.title}</span>
                      </span>
                    </Link>
                  </li>
                ) : null}
                <li>
                  <Link href="/learn" onClick={close} className={row}>
                    <GraduationCap aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">Open Learn</span>
                      <span className="block text-sm text-muted-foreground">Short picture lessons for the whole studio</span>
                    </span>
                  </Link>
                </li>
                <li>
                  <Link href="/help/support" onClick={close} className={row}>
                    <LifeBuoy aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">Contact Support</span>
                      <span className="block text-sm text-muted-foreground">Ask the Studio Anju team</span>
                    </span>
                  </Link>
                </li>
              </ul>
            </section>
          </div>
          <p className="border-t border-border px-6 py-3 text-xs text-muted-foreground">Press ? on any page to open this panel.</p>
        </>
      ) : null}
    </dialog>
  );
}
