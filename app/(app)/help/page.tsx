import type { Metadata } from "next";
import { HelpHome } from "@/components/help-centre/help-home";
import { articlesFor, shortTitleOf } from "@/content/help/registry";
import { topicName, topicsFor } from "@/content/help/topics";
import { popularTasks, suggestedTasks } from "@/content/help/tasks";
import { captured } from "@/content/learn/manifest";
import { requireContext } from "@/lib/auth/session";
import { taskShowMeHref } from "@/lib/help/show-me";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

const clientSuggestions = ["client-home", "viewing-a-presentation", "signatures", "card-payments"];

export const metadata: Metadata = { title: "Help Centre" };

export default async function HelpPage() {
  const ctx = await requireContext();
  const studio = ctx.role !== "client";
  // Clients see only their own guides: no studio tasks, no Show Me tours and no lessons.
  const tasks = studio ? popularTasks.filter((t) => ctx.role === "studio_admin" || !t.adminOnly).map((t) => ({ ...t, showMeHref: taskShowMeHref(t), shot: captured(t.cover ?? t.picture) ?? null })) : [];
  const articles = articlesFor(ctx.role);
  const topics = topicsFor(articles).map(({ topic, guides }) => ({
    slug: topic.slug,
    name: topicName(topic, !studio),
    icon: topic.icon,
    count: guides.length,
    top: guides.slice(0, 3).map((g) => ({ slug: g.slug, title: shortTitleOf(g) })),
  }));
  // Under the search box: four common jobs for the studio, typed into the box when chosen. Clients get their own
  // four most useful guides instead, opened straight away. Four keeps the row on one line.
  const suggestions = studio
    ? suggestedTasks.filter((title) => tasks.some((t) => t.title === title)).map((label) => ({ label }))
    : clientSuggestions.flatMap((slug) => {
        const a = articles.find((x) => x.slug === slug);
        return a ? [{ label: shortTitleOf(a), href: `/help/${a.slug}` }] : [];
      });
  return <HelpHome tasks={tasks} suggestions={suggestions} topics={topics} articles={articles} role={ctx.role === "client" ? null : ctx.role} />;
}
