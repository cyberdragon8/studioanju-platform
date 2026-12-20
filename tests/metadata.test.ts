import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { helpTitle, nameForTitle, NO_INDEX, privateLinkPage, projectTitles, publicPage, SHARE_DEFAULTS, SHARE_IMAGE, SITE_DESCRIPTION, SITE_TITLE, siteUrl } from "@/lib/metadata";

// Pages that may ship without a title of their own. Keep this short, and say why beside each entry.
const UNTITLED_ALLOWED: string[] = [];

// The only pages outside the signed-in area that a search engine or a link preview may describe by name.
const PUBLIC_PAGES = ["app/(auth)/sign-in/page.tsx", "app/privacy/page.tsx", "app/terms/page.tsx"];

function pagesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    // A slot such as @menurow draws part of another page, which carries the title.
    if (entry.isDirectory()) return entry.name.startsWith("@") ? [] : pagesUnder(path);
    return entry.name === "page.tsx" ? [path] : [];
  });
}

const pages = pagesUnder("app").sort();
const source = (path: string) => readFileSync(path, "utf8");

// The statement that sets a page's metadata: a `metadata` object, or a `generateMetadata` function.
const staticExport = (text: string) => text.match(/^export const metadata\b[^=]*=\s*([\s\S]*?);\n/m)?.[1] ?? null;
const hasGenerated = (text: string) => /^export (?:async )?function generateMetadata\b|^export const generateMetadata\b/m.test(text);
// A static export counts as titled when it names a title or is built by one of the helpers, which always set one.
const staticTitled = (statement: string) => /\btitle:/.test(statement) || /^(?:publicPage|privateLinkPage)\(/.test(statement);

// Every piece of title text written in a file's metadata, wherever it comes from.
function writtenTitles(text: string): string[] {
  const found: string[] = [];
  const statement = staticExport(text);
  if (statement) {
    for (const m of statement.matchAll(/\btitle: "([^"]+)"/g)) found.push(m[1]);
    for (const m of statement.matchAll(/privateLinkPage\("([^"]+)"/g)) found.push(m[1]);
  }
  const generated = text.match(/^export (?:async )?function generateMetadata[\s\S]*?^}/m)?.[0] ?? "";
  // Fallback titles inside generateMetadata: the last text argument of recordTitle, and plain title strings.
  for (const m of generated.matchAll(/\btitle: (?:[^"\n]*\? )?"([^"]+)"/g)) found.push(m[1]);
  for (const m of generated.matchAll(/: "([A-Z][^"]*)" ?\};?/g)) found.push(m[1]);
  for (const m of generated.matchAll(/, "([A-Z][^"]*)"(?:, \w+)?\);/g)) found.push(m[1]);
  return [...new Set(found)];
}

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);
const isTitleCase = (title: string) => title.split(/\s+/).every((word, i) => (i > 0 && SMALL_WORDS.has(word)) || /^[A-Z0-9&]/.test(word));

describe("every page has a title", () => {
  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThan(100);
  });

  it("sets a title on every page.tsx, by a metadata export or generateMetadata", () => {
    const untitled = pages.filter((path) => {
      const text = source(path);
      const statement = staticExport(text);
      return !hasGenerated(text) && !(statement && staticTitled(statement));
    });
    expect(untitled.filter((path) => !UNTITLED_ALLOWED.includes(path))).toEqual([]);
  });

  it("keeps the allow list to pages that exist and still need it", () => {
    for (const path of UNTITLED_ALLOWED) {
      expect(pages, path).toContain(path);
      expect(hasGenerated(source(path)) || Boolean(staticExport(source(path))), `${path} now has a title, so take it off the list`).toBe(false);
    }
  });

  it("writes titles in Title Case, with no dashes, emoji or mention of AI", () => {
    const all = pages.flatMap((path) => writtenTitles(source(path)).map((title) => ({ path, title })));
    expect(all.length).toBeGreaterThan(100);
    for (const { path, title } of all) {
      expect(isTitleCase(title), `${path}: "${title}" is not in Title Case`).toBe(true);
      expect(/[–—]|\p{Extended_Pictographic}/u.test(title), `${path}: "${title}"`).toBe(false);
      expect(/\bAI\b|artificial intelligence/i.test(title), `${path}: "${title}" mentions AI`).toBe(false);
      expect(title.includes("Studio Anju"), `${path}: the studio's name is added by the title template`).toBe(false);
    }
  });

  it("recognises Title Case", () => {
    expect(isTitleCase("Price and Stock Alerts")).toBe(true);
    expect(isTitleCase("GST and BAS Summary as a PDF")).toBe(true);
    expect(isTitleCase("P&L by Project")).toBe(true);
    expect(isTitleCase("3D View")).toBe(true);
    expect(isTitleCase("Price and stock alerts")).toBe(false);
    expect(isTitleCase("and Then")).toBe(false);
  });
});

describe("private pages stay private", () => {
  it("keeps everything behind sign in out of search engines, from one place", () => {
    expect(source("app/(app)/layout.tsx")).toMatch(/export const metadata: Metadata = \{ robots: NO_INDEX \};/);
    // No page behind sign in may switch indexing back on or write its own share tags.
    for (const path of pages.filter((p) => p.startsWith("app/(app)/"))) {
      const text = source(path);
      expect(/\brobots:|\bopenGraph:|\btwitter:|publicPage\(/.test(text), path).toBe(false);
    }
  });

  it("gives every page outside the signed-in area a deliberate choice", () => {
    for (const path of pages.filter((p) => !p.startsWith("app/(app)/"))) {
      const statement = staticExport(source(path)) ?? "";
      if (PUBLIC_PAGES.includes(path)) expect(statement.startsWith("publicPage("), path).toBe(true);
      else expect(statement.startsWith("privateLinkPage(") || statement.includes("robots: NO_INDEX"), path).toBe(true);
    }
  });

  it("never builds a title or share tag from the record on a page opened from a private link", () => {
    for (const path of ["app/sign/[token]/page.tsx", "app/present/[token]/page.tsx", "app/present/view/[presentationId]/page.tsx", "app/present/live/[sessionId]/page.tsx", "app/present/live/page.tsx"]) {
      const text = source(path);
      expect(hasGenerated(text), path).toBe(false);
      expect(staticExport(text)?.startsWith("privateLinkPage("), path).toBe(true);
    }
  });

  it("gives a private link page a plain title, no indexing and only the platform's share tags", () => {
    const page = privateLinkPage("A Document to Sign");
    expect(page.title).toBe("A Document to Sign");
    expect(page.robots).toEqual({ index: false, follow: false });
    expect(page.referrer).toBe("no-referrer");
    expect(page.openGraph).toEqual(SHARE_DEFAULTS.openGraph);
    expect(page.twitter).toEqual(SHARE_DEFAULTS.twitter);
  });

  it("indexes only the privacy policy and the terms", () => {
    expect(publicPage({ title: "Privacy Policy", description: "How.", path: "/privacy" }).robots).toEqual({ index: true, follow: true });
    expect(publicPage({ title: "Sign In", description: "Sign in.", path: "/sign-in", index: false }).robots).toEqual(NO_INDEX);
    expect(source("app/(auth)/sign-in/page.tsx")).toMatch(/index: false/);
    expect(source("app/privacy/page.tsx")).not.toMatch(/index: false/);
    expect(source("app/terms/page.tsx")).not.toMatch(/index: false/);
  });
});

describe("site address", () => {
  it("is the app's own address in production, whatever Vercel calls the deployment", () => {
    expect(siteUrl({ NODE_ENV: "production" })).toBe("https://app.studioanju.com.au");
    expect(siteUrl({ NODE_ENV: "production", VERCEL_ENV: "production", VERCEL_URL: "something-else.example.test", VERCEL_PROJECT_PRODUCTION_URL: "something-else.example.test" })).toBe("https://app.studioanju.com.au");
    expect(siteUrl({ NODE_ENV: "production", NEXT_PUBLIC_ROOT_DOMAIN: "example.test" })).toBe("https://app.example.test");
  });

  it("is the preview's address on a preview and the local address in development", () => {
    expect(siteUrl({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "preview.example.test" })).toBe("https://preview.example.test");
    expect(siteUrl({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "preview.example.test", VERCEL_BRANCH_URL: "branch.example.test" })).toBe("https://branch.example.test");
    expect(siteUrl({ NODE_ENV: "development" })).toBe("http://localhost:3000");
  });

  it("never names the old hosting address in anything that writes metadata", () => {
    for (const path of ["lib/metadata/index.ts", "lib/metadata/records.ts", "app/layout.tsx", "app/manifest.ts", "app/robots.ts", "app/sitemap.ts"]) expect(source(path), path).not.toMatch(/vercel\.app/);
  });
});

describe("titles from records", () => {
  it("tidies a typed name and falls back when there is none", () => {
    expect(nameForTitle("  Sample   House\n", "Project")).toBe("Sample House");
    expect(nameForTitle("", "Project")).toBe("Project");
    expect(nameForTitle(null, "Client")).toBe("Client");
    expect(nameForTitle("x".repeat(200), "Project").length).toBe(70);
    expect(nameForTitle("100%s Wool", "Product")).not.toContain("%s");
  });

  it("puts the project's name before each project page's title", () => {
    expect(projectTitles("Sample House")).toEqual({ title: { default: "Sample House", template: "Sample House: %s | Studio Anju" } });
  });

  it("leaves AI out of a help article's tab title", () => {
    expect(helpTitle("Project Mail, Templates and AI Drafts")).toBe("Project Mail, Templates and Drafts");
    expect(helpTitle("Getting Started")).toBe("Getting Started");
    expect(helpTitle("")).toBe("Help Centre");
  });
});

describe("share tags, robots, sitemap and the home screen", () => {
  it("describes the platform without dashes, emoji or any mention of AI", () => {
    const texts = [SITE_TITLE, SITE_DESCRIPTION, SHARE_IMAGE.alt, manifest().description ?? "", source("app/(auth)/sign-in/page.tsx").match(/description: "([^"]+)"/)?.[1] ?? "", source("app/privacy/page.tsx").match(/description: "([^"]+)"/)?.[1] ?? "", source("app/terms/page.tsx").match(/description: "([^"]+)"/)?.[1] ?? ""];
    for (const text of texts) {
      expect(text.length).toBeGreaterThan(10);
      expect(/[–—]|\p{Extended_Pictographic}/u.test(text), text).toBe(false);
      expect(/\bAI\b|artificial intelligence/i.test(text), text).toBe(false);
    }
    expect(SITE_TITLE).toBe("Studio Anju: The Interior Design Studio Platform");
  });

  it("uses Australian English and a large picture for shared links", () => {
    expect(SHARE_DEFAULTS.openGraph).toMatchObject({ siteName: "Studio Anju", locale: "en_AU", type: "website" });
    expect(SHARE_DEFAULTS.twitter.card).toBe("summary_large_image");
    expect(SHARE_IMAGE.alt.length).toBeGreaterThan(20);
  });

  it("has a share picture of the size it says", () => {
    const png = readFileSync(join("public", SHARE_IMAGE.url));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(SHARE_IMAGE.width);
    expect(png.readUInt32BE(20)).toBe(SHARE_IMAGE.height);
    expect([SHARE_IMAGE.width, SHARE_IMAGE.height]).toEqual([1200, 630]);
  });

  it("opens search engines to the public pages and nothing else", () => {
    const { rules, sitemap: map } = robots();
    expect(rules).toEqual({ userAgent: "*", allow: ["/privacy$", "/terms$", "/sign-in$", "/brand/"], disallow: "/" });
    expect(map).toBe(`${siteUrl()}/sitemap.xml`);
    expect(sitemap().map((entry) => new URL(entry.url).pathname)).toEqual(["/privacy", "/terms"]);
  });

  it("installs to a home screen and opens on the dashboard", () => {
    const m = manifest();
    expect(m).toMatchObject({ name: "Studio Anju", short_name: "Studio Anju", start_url: "/dashboard", display: "standalone", scope: "/" });
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/);
    const sizes = (m.icons ?? []).map((icon) => icon.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    for (const icon of m.icons ?? []) expect(() => readFileSync(join("public", icon.src)), icon.src).not.toThrow();
  });
});
