import { describe, expect, it } from "vitest";
import { articlesFor, helpArticles } from "@/content/help/registry";
import { popularTasks } from "@/content/help/tasks";
import { editDistance, findHelp, queryWords, stem, wordMatch } from "@/lib/help/find";
import { synonymGroups, synonymsOf } from "@/lib/help/synonyms";

const studio = { tasks: popularTasks, articles: helpArticles, role: "studio_admin" as const };
const titles = (q: string) => findHelp(q, studio).tasks.map((t) => t.title);
const guides = (q: string) => findHelp(q, studio).articles.map((a) => a.slug);

describe("help search matcher", () => {
  it("counts edits, with a swap as one", () => {
    expect(editDistance("proposal", "proposal")).toBe(0);
    expect(editDistance("propsal", "proposal")).toBe(1);
    expect(editDistance("porposal", "proposal")).toBe(1);
    expect(editDistance("invoyce", "invoice")).toBe(1);
    expect(editDistance("cat", "proposal", 2)).toBe(3);
  });

  it("makes words singular", () => {
    expect(stem("invoices")).toBe("invoice");
    expect(stem("deliveries")).toBe("delivery");
    expect(stem("access")).toBe("access");
    expect(stem("boxes")).toBe("box");
  });

  it("drops filler words but keeps a lone first letter", () => {
    expect(queryWords("How do I send a proposal?")).toEqual(["send", "proposal"]);
    expect(queryWords("a")).toEqual(["a"]);
    expect(queryWords("   ")).toEqual([]);
  });

  it("matches whole words, starts of words and small typos", () => {
    expect(wordMatch("render", "render", false)).toBe(1);
    expect(wordMatch("ren", "render", true)).toBeGreaterThan(0.8);
    expect(wordMatch("propsal", "proposal", false)).toBeGreaterThan(0);
    expect(wordMatch("cat", "car", false)).toBe(0);
    expect(wordMatch("propo", "proposal", true)).toBeGreaterThan(0);
    expect(wordMatch("prpo", "proposal", true)).toBeGreaterThan(0);
  });

  it("suggests from the first letter", () => {
    expect(titles("s")).toContain("Send a Proposal");
    expect(titles("send a prop")[0]).toBe("Send a Proposal");
    expect(titles("ma")).toContain("Make a Render");
  });

  it("forgives typos", () => {
    expect(titles("send a propsal")[0]).toBe("Send a Proposal");
    expect(titles("rendr")).toContain("Make a Render");
    expect(titles("ordr from suplier")).toContain("Order From a Supplier");
    expect(guides("invoyce")).toContain("invoices-and-bills");
    expect(guides("catalouge")).toContain("catalogue");
  });

  it("knows other words for the same thing", () => {
    expect(titles("quote")).toContain("Send a Proposal");
    expect(titles("bill the client")).toContain("Raise an Invoice");
    expect(titles("add items to a room")).toContain("Add Products to a Room");
    expect(titles("picture")).toContain("Make a Render");
    expect(guides("quote")).toContain("proposals");
    expect(synonymsOf("quote")).toContain("proposal");
    expect(synonymsOf("invoice")).toContain("bill");
    expect(synonymsOf("product")).toContain("item");
    expect(synonymsOf("render")).toContain("picture");
  });

  it("keeps synonym words lower case, single and in one group each", () => {
    const seen = new Set<string>();
    for (const group of synonymGroups)
      for (const w of group) {
        expect(w).toMatch(/^[a-z0-9]+$/);
        expect(seen.has(w), w).toBe(false);
        seen.add(w);
      }
  });

  it("finds lessons for the studio and none for clients", () => {
    expect(findHelp("add a lead", studio).lessons.map((s) => s.id)).toContain("leads.new");
    const client = findHelp("presentation", { tasks: [], articles: articlesFor("client"), role: null });
    expect(client.lessons).toEqual([]);
    expect(client.tasks).toEqual([]);
    for (const a of client.articles) expect(a.audience).not.toBe("studio");
  });

  it("returns nothing for an empty box or nonsense", () => {
    expect(findHelp("", studio)).toEqual({ tasks: [], articles: [], lessons: [] });
    const r = findHelp("zzzzqqqq", studio);
    expect(r.tasks.length + r.articles.length + r.lessons.length).toBe(0);
  });

  it("keeps each group short", () => {
    const r = findHelp("a", studio);
    expect(r.tasks.length).toBeLessThanOrEqual(4);
    expect(r.articles.length).toBeLessThanOrEqual(5);
    expect(r.lessons.length).toBeLessThanOrEqual(3);
  });
});
