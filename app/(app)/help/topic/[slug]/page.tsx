import { ArrowRight, Clock, PlayCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getHowTo } from "@/content/help/howto";
import times from "@/content/help/reading-times.json";
import { articlesFor, shortTitleOf } from "@/content/help/registry";
import { getTopic, topicName, topicsFor } from "@/content/help/topics";
import { Shot } from "@/components/learn/shot";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { requireContext } from "@/lib/auth/session";
import { articlePicture, showMeHref } from "@/lib/help/show-me";
import { helpTitle } from "@/lib/metadata";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const topic = getTopic((await params).slug);
  return { title: topic ? helpTitle(topic.name) : "Help Centre" };
}

const minutes = times as Record<string, number>;

/** One topic of the Help Centre: its guides as picture rows, each with what it is for and how long it takes. */
export default async function HelpTopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const ctx = await requireContext();
  const client = ctx.role === "client";
  const slug = (await params).slug;
  const found = topicsFor(articlesFor(ctx.role)).find((t) => t.topic.slug === slug);
  if (!found) notFound();
  const { topic, guides } = found;
  const name = topicName(topic, client);

  return (
    <article className="rise">
      <Breadcrumbs items={[{ label: "Help Centre", href: "/help" }, { label: name }]} />
      <header className="mb-8 mt-8 max-w-3xl">
        <h1 className="text-[2.5rem] leading-tight sm:text-5xl">{name}</h1>
        <p className="mt-3 text-lg text-muted-foreground">{topic.intro}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {guides.length} {guides.length === 1 ? "Guide" : "Guides"}
        </p>
      </header>

      <ul data-guide="help.topic" className="grid max-w-4xl gap-3">
        {guides.map((a, i) => {
          const showMe = client ? null : showMeHref(a.slug);
          return (
            <li key={a.slug} className="card-link group relative flex items-center gap-4 rounded-2xl bg-card p-3 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:gap-5">
              <div className="w-28 shrink-0 sm:w-44">
                <Shot shot={articlePicture(a.slug)} alt="" icon={topic.icon} markers={false} zoom priority={i < 4} className="rounded-lg shadow-none" />
              </div>
              <div className="min-w-0 flex-1 py-1">
                <h2 className="font-heading text-lg leading-snug sm:text-xl">
                  <Link href={`/help/${a.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
                    {shortTitleOf(a)}
                  </Link>
                </h2>
                <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground sm:text-[15px]">{getHowTo(a.slug)?.purpose ?? a.summary}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock aria-hidden className="size-3.5" strokeWidth={1.7} />
                    {minutes[a.slug] ?? 1} Min Read
                  </span>
                  {showMe ? (
                    <a href={showMe} className="relative z-10 inline-flex items-center gap-1.5 rounded-md font-medium text-foreground underline decoration-clay underline-offset-4 pointer-coarse:py-2">
                      <PlayCircle aria-hidden className="size-4" strokeWidth={1.7} />
                      Show Me
                    </a>
                  ) : null}
                </div>
              </div>
              <ArrowRight aria-hidden className="hidden size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground sm:block" />
            </li>
          );
        })}
      </ul>

      <p className="mt-8 max-w-4xl px-1 text-sm text-muted-foreground">
        Cannot find it?{" "}
        <Link href="/help" className="text-foreground underline decoration-brand underline-offset-4">
          Search the Help Centre
        </Link>{" "}
        or{" "}
        <Link href="/help/support" className="text-foreground underline decoration-brand underline-offset-4">
          contact support
        </Link>
        .
      </p>
    </article>
  );
}
