import type { Metadata } from "next";
import { HelpHome } from "@/components/help-centre/help-home";
import { articlesFor, shortTitleOf } from "@/content/help/registry";
import { topicName, topicsFor } from "@/content/help/topics";
import { popularTasks, projectFlow } from "@/content/help/tasks";
import { captured } from "@/content/learn/manifest";
import { requireContext } from "@/lib/auth/session";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Help Centre" };

export default async function HelpPage() {
  const ctx = await requireContext();
  const studio = ctx.role !== "client";
  const tasks = studio ? popularTasks.filter((t) => ctx.role === "studio_admin" || !t.adminOnly).map((t) => ({ ...t, shot: captured(t.picture) ?? null })) : [];
  const flow = studio ? projectFlow.map((f) => ({ label: f.label, article: f.article, shot: captured(f.picture) ?? null })) : [];
  const articles = articlesFor(ctx.role);
  const topics = topicsFor(articles).map(({ topic, guides }) => ({
    slug: topic.slug,
    name: topicName(topic, !studio),
    icon: topic.icon,
    shot: captured(topic.picture) ?? null,
    count: guides.length,
    top: guides.slice(0, 3).map((g) => ({ slug: g.slug, title: shortTitleOf(g) })),
  }));
  return <HelpHome tasks={tasks} flow={flow} topics={topics} articles={articles} role={ctx.role === "client" ? null : ctx.role} />;
}
