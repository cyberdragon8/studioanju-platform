import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getHowTo } from "@/content/help/howto";
import { getArticle } from "@/content/help/registry";
import { topicName, topicOf } from "@/content/help/topics";
import { HowToArticle } from "@/components/help-centre/how-to";
import { Panel } from "@/components/ui/panel";
import { requireContext } from "@/lib/auth/session";
import { helpTitle } from "@/lib/metadata";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const article = getArticle((await params).slug);
  return { title: article ? helpTitle(article.title) : "Help Centre" };
}

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const ctx = await requireContext();
  const article = getArticle((await params).slug);
  if (!article || (article.audience === "studio" && ctx.role === "client")) notFound();

  const { default: Content } = await import(`@/content/help/${article.slug}.mdx`);
  const howTo = getHowTo(article.slug);
  const topic = topicOf(article.slug);
  const section = topic ? topicName(topic, ctx.role === "client") : article.category;
  const crumbs = [{ label: "Help Centre", href: "/help" }, ...(topic ? [{ label: section, href: `/help/topic/${topic.slug}` }] : []), { label: article.title }];
  const body = (
    // Diagrams use the full width. Running text keeps a comfortable line length.
    <div className="prose-help !max-w-none [&>h2]:max-w-[68ch] [&>ol]:max-w-[68ch] [&>p]:max-w-[68ch] [&>ul]:max-w-[68ch]">
      <Content />
    </div>
  );

  if (howTo) {
    return (
      <article className="rise">
        <Breadcrumbs items={crumbs} />
        <HowToArticle howTo={howTo} title={article.title} category={section} canShowMe={ctx.role !== "client"}>
          {body}
        </HowToArticle>
        <p className="mt-8 max-w-4xl px-1 text-sm text-muted-foreground">
          Still stuck?{" "}
          <Link href="/help/support" className="text-foreground underline decoration-brand underline-offset-4">
            Contact support
          </Link>
          .
        </p>
      </article>
    );
  }

  return (
    <article className="rise">
      <Breadcrumbs items={crumbs} />
      <header className="mb-10 mt-8">
        <p className="eyebrow">{section}</p>
        <h1 className="mt-4 max-w-3xl text-[2.75rem] sm:text-6xl">{article.title}</h1>
        <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-muted-foreground">{article.summary}</p>
      </header>
      <Panel className="max-w-4xl" bodyClassName="sm:px-10 sm:pb-10 sm:pt-9">
        {body}
      </Panel>
      <p className="mt-8 max-w-4xl px-1 text-sm text-muted-foreground">
        Still stuck?{" "}
        <Link href="/help/support" className="text-foreground underline decoration-brand underline-offset-4">
          Contact support
        </Link>
        .
      </p>
    </article>
  );
}
