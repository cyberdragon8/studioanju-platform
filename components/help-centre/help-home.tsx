import { ArrowRight, BookOpen, Clock, GraduationCap, LifeBuoy, PlayCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { HelpIcon } from "@/components/help/help-icon";
import { LearnIcon } from "@/components/learn/icons";
import { Shot } from "@/components/learn/shot";
import { smallAction, smallPrimary } from "@/components/projects/workspace/ui";
import type { HelpArticle } from "@/content/help/registry";
import type { CapturedStep, LearnRole } from "@/content/learn/types";
import { cn } from "@/lib/utils";
import { HelpSearch, type SearchSuggestion, type TaskTile } from "./help-search";

/** A Popular Task with its card picture: a Learn capture of the real screen, or null before the first capture. */
export type HomeTask = TaskTile & { shot: CapturedStep | null };
export type TopicTile = { slug: string; name: string; icon: string; count: number; top: { slug: string; title: string }[] };

const tile = "rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";
const sectionHeading = "font-heading text-xl";

/**
 * A popular task: a close up of the real screen from Learn's captures, then its icon and name, one line, and a
 * footer with Show Me, Read Steps and about how long it takes. The line keeps a two line space so every card in a
 * row lines up without cutting words off.
 */
function TaskCard({ task }: { task: HomeTask }) {
  return (
    <div className={cn(tile, "flex h-full flex-col overflow-hidden")}>
      <Shot shot={task.shot ?? undefined} alt="" icon="compass" markers={false} zoom className="rounded-none shadow-none ring-0 border-b border-border/70" />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
            <HelpIcon name={task.icon} className="size-4 text-clay" />
          </span>
          <h3 className="min-w-0 font-heading text-lg leading-snug">{task.title}</h3>
        </div>
        <p className="mt-2 min-h-[2.5rem] text-sm leading-5 text-muted-foreground">{task.line}</p>
        <div className="mt-auto flex items-center gap-2 pt-4">
          {task.showMeHref ? (
            <a href={task.showMeHref} rel="noreferrer noopener" className={smallPrimary}>
              <PlayCircle aria-hidden strokeWidth={1.7} />
              Show Me
              <span className="sr-only">: {task.title}</span>
            </a>
          ) : null}
          <Link href={`/help/${task.article}`} className={smallAction}>
            Read Steps
            <span className="sr-only">: {task.title}</span>
          </Link>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap pl-1 text-xs text-muted-foreground">
            <Clock aria-hidden className="size-3.5" strokeWidth={1.7} />
            {task.minutes} min
          </span>
        </div>
      </div>
    </div>
  );
}

/** One topic: an icon, its name, how many guides it has and its three most useful guides. */
function TopicCard({ topic }: { topic: TopicTile }) {
  return (
    <div className={cn(tile, "card-link group relative flex h-full flex-col p-4")}>
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <LearnIcon name={topic.icon} aria-hidden className="size-[18px] text-clay" strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-medium leading-snug">
            <Link href={`/help/topic/${topic.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
              {topic.name}
            </Link>
          </h3>
          <p className="text-xs text-muted-foreground">
            {topic.count} {topic.count === 1 ? "Guide" : "Guides"}
          </p>
        </div>
        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
      </div>
      <ul className="relative z-10 mt-2.5 grid gap-0.5" aria-label={`Top guides in ${topic.name}`}>
        {topic.top.map((g) => (
          <li key={g.slug}>
            <Link href={`/help/${g.slug}`} className="block truncate rounded-md py-0.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline pointer-coarse:py-1.5">
              {g.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A small card at the foot of the page: Learn or Contact Support. */
function FootCard({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link href={href} className={cn(tile, "card-link group flex items-center gap-4 p-4")}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
      <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </Link>
  );
}

/** One row in the panel beside the search box on wide screens: Learn or Contact Support. */
function PanelLink({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-muted">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted group-hover:bg-card">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{text}</span>
      </span>
      <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </Link>
  );
}

/**
 * The Help Centre home: a header with the search box and, on wide screens, Learn and Contact Support beside it;
 * the most common jobs as picture cards; topics to browse; then Learn and Contact Support again on smaller screens.
 * Clients get the search, their topics and Contact Support, with no studio tasks.
 */
export function HelpHome({ tasks, suggestions, topics, articles, role }: { tasks: HomeTask[]; suggestions: SearchSuggestion[]; topics: TopicTile[]; articles: HelpArticle[]; role: LearnRole | null }) {
  // The search box runs in the browser: leave the pictures out of what it is sent.
  const searchTasks: TaskTile[] = tasks.map((t) => ({ ...t, shot: undefined }));
  const learn = role
    ? { href: "/learn", icon: <GraduationCap aria-hidden className="size-[18px] text-clay" strokeWidth={1.5} />, title: "Learn With a Practice Project", text: "Short picture lessons, then try it where nothing is real." }
    : { href: "/help/client-home", icon: <BookOpen aria-hidden className="size-[18px] text-clay" strokeWidth={1.5} />, title: "Your Home Page", text: "Where to find your designs, messages and payments." };
  const support = { href: "/help/support", icon: <LifeBuoy aria-hidden className="size-[18px] text-clay" strokeWidth={1.5} />, title: "Contact Support", text: "Still stuck? Send us a note and we will reply by email." };
  return (
    <div className="pb-6">
      <header className="rise grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-end">
        <div className="min-w-0 max-w-3xl xl:max-w-none">
          <h1 className="text-3xl leading-tight sm:text-4xl">Help</h1>
          <p className="mt-1.5 text-muted-foreground">Type what you want to do. Answers show as you type.</p>
          <div className="mt-5">
            <HelpSearch tasks={searchTasks} articles={articles} role={role} suggestions={suggestions} />
          </div>
        </div>
        <nav aria-label="More Help" className={cn(tile, "hidden p-2 xl:block")}>
          <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">More Help</p>
          <PanelLink {...learn} />
          <PanelLink {...support} />
        </nav>
      </header>

      {tasks.length ? (
        <section aria-labelledby="help-tasks" className="rise mt-10">
          <h2 id="help-tasks" className={sectionHeading}>
            Popular Tasks
          </h2>
          <ul data-guide="help.tasks" className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {tasks.map((t) => (
              <li key={t.title}>
                <TaskCard task={t} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {topics.length ? (
        <section aria-labelledby="help-topics" className="rise mt-10">
          <h2 id="help-topics" className={sectionHeading}>
            Browse by Topic
          </h2>
          <ul data-guide="help.topics" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {topics.map((t) => (
              <li key={t.slug}>
                <TopicCard topic={t} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="More Help" className="rise mt-10 grid gap-3 sm:grid-cols-2 xl:hidden">
        <FootCard href={learn.href} icon={learn.icon} title={learn.title} text={learn.text} />
        <FootCard href={support.href} icon={support.icon} title={support.title} text={support.text} />
      </section>
    </div>
  );
}
