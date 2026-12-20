// pnpm help:times: writes content/help/reading-times.json, the minutes to read each help article, shown on the
// topic pages. tests/help-topics.test.ts fails when an article changes and this has not been run.
import { readFileSync, writeFileSync } from "node:fs";
import { helpArticles } from "../content/help/registry";
import { readingMinutes } from "../lib/help/reading-time";

const times = Object.fromEntries(helpArticles.map((a) => [a.slug, readingMinutes(readFileSync(`content/help/${a.slug}.mdx`, "utf8"))]));
writeFileSync("content/help/reading-times.json", `${JSON.stringify(times, null, 2)}\n`);
console.log(`Wrote reading times for ${helpArticles.length} help articles.`);
