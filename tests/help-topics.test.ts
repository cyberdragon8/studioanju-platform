import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { articlesFor, helpArticles, shortTitleOf } from "@/content/help/registry";
import times from "@/content/help/reading-times.json";
import { getTopic, helpTopics, topicOf, topicsFor } from "@/content/help/topics";
import { readingMinutes } from "@/lib/help/reading-time";

describe("help topics", () => {
  it("puts every article in exactly one topic", () => {
    for (const a of helpArticles) expect(helpTopics.filter((t) => t.articles.includes(a.slug)).map((t) => t.slug), a.slug).toHaveLength(1);
  });

  it("names only real articles", () => {
    const slugs = new Set(helpArticles.map((a) => a.slug));
    for (const t of helpTopics) for (const s of t.articles) expect(slugs.has(s), `${t.slug}: ${s}`).toBe(true);
  });

  it("has between 8 and 10 topics with unique slugs", () => {
    expect(helpTopics.length).toBeGreaterThanOrEqual(8);
    expect(helpTopics.length).toBeLessThanOrEqual(10);
    expect(new Set(helpTopics.map((t) => t.slug)).size).toBe(helpTopics.length);
  });

  it("shows clients only their own guides", () => {
    const client = topicsFor(articlesFor("client"));
    const guides = client.flatMap((t) => t.guides);
    expect(guides.length).toBeGreaterThan(0);
    for (const g of guides) expect(g.audience, g.slug).not.toBe("studio");
    expect(topicsFor(articlesFor("studio_admin")).flatMap((t) => t.guides)).toHaveLength(helpArticles.length);
  });

  it("finds an article's topic", () => {
    expect(topicOf("finance")?.slug).toBe("money");
    expect(getTopic("money")?.name).toBe("Money");
  });

  it("keeps short titles short", () => {
    expect(shortTitleOf(helpArticles.find((a) => a.slug === "importing-products")!)).toBe("Import From a Website");
    for (const a of helpArticles) expect(shortTitleOf(a).split(" ").length, a.slug).toBeLessThanOrEqual(4);
  });

  it("has up to date reading times (run pnpm help:times)", () => {
    for (const a of helpArticles) expect((times as Record<string, number>)[a.slug], a.slug).toBe(readingMinutes(readFileSync(`content/help/${a.slug}.mdx`, "utf8")));
  });
});
