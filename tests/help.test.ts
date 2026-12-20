import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getArticle, helpArticles, routeHelp } from "@/content/help/registry";
import { tips } from "@/lib/help/tips";

// Finds every page route under app/, ignoring route groups and dynamic segments.
function pageRoutes(dir: string, route = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // A slot such as @menurow is part of another page, not a page of its own.
      if (name === "api" || name.startsWith("@")) continue;
      out.push(...pageRoutes(full, name.startsWith("(") ? route : `${route}/${name}`));
    } else if (name === "page.tsx") out.push(route || "/");
  }
  return out;
}

describe("help coverage", () => {
  it("has a content file for every registered article", () => {
    for (const a of helpArticles) expect(existsSync(join("content/help", `${a.slug}.mdx`)), a.slug).toBe(true);
  });

  it("links every tooltip to a real article", () => {
    for (const [key, tip] of Object.entries(tips)) expect(getArticle(tip.article), key).toBeDefined();
  });

  it("maps every signed in screen to a help article", () => {
    const routes = pageRoutes("app").filter((r) => r !== "/");
    for (const route of routes) {
      expect(routeHelp[route], `no help article mapped for ${route}`).toBeDefined();
      expect(getArticle(routeHelp[route]), route).toBeDefined();
    }
  });
});
