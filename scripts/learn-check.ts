// pnpm learn:check: fails when Learn has fallen behind the app. See lib/learn/check.ts for the rules.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { howTos } from "../content/help/howto";
import { helpArticles } from "../content/help/registry";
import { exemptRoutes } from "../content/learn/coverage";
import { modules } from "../content/learn/modules";
import { pictures } from "../content/learn/pictures";
import { runLearnCheck } from "../lib/learn/check";

function files(dir: string, out: { path: string; text: string }[] = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(tsx?|mdx)$/.test(name)) out.push({ path: full, text: readFileSync(full, "utf8") });
  }
  return out;
}

// Signed in pages: every page.tsx under app/(app), with route groups left out. A slot folder such as @menurow is part
// of another page, not a page of its own, so it is skipped.
function signedInRoutes(dir: string, route = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name.startsWith("@")) continue;
    if (statSync(full).isDirectory()) out.push(...signedInRoutes(full, name.startsWith("(") ? route : `${route}/${name}`));
    else if (name === "page.tsx") out.push(route || "/");
  }
  return out;
}

// The lesson registry also defines the nav and project tab keys some anchors are built from.
const sources = [...files("app"), ...files("components"), { path: "lib/projects/navigation.ts", text: readFileSync("lib/projects/navigation.ts", "utf8") }];
const { errors, notes } = runLearnCheck({ modules, sources, routes: signedInRoutes("app/(app)"), exempt: exemptRoutes, helpSlugs: helpArticles.map((a) => a.slug), howTos, pictures });

for (const n of notes) console.log(`note  ${n}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  console.error(`\nlearn:check failed with ${errors.length} problem${errors.length === 1 ? "" : "s"}.`);
  process.exit(1);
}
const steps = modules.reduce((n, m) => n + m.steps.length, 0);
console.log(`learn:check passed: ${modules.length} modules, ${steps} steps, ${howTos.length} help how-tos, ${pictures.length} help pictures.`);
