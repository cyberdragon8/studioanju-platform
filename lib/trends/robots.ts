// A small robots.txt reader for the trend feed collector (lib/trends/collect.ts). Pure, so it is unit tested.
// It follows the usual rules: the group for our own name if there is one, otherwise the group for every robot
// (User-agent: *); the longest matching rule wins, and Allow wins a tie. * and $ work as wildcards.

import { BOT_NAME, BOT_USER_AGENT, EARLIER_BOT_NAMES } from "@/lib/net/user-agent";

/**
 * The name the collector gives itself in its User-Agent, and looks for in robots.txt: the platform's one plainly
 * named reader (lib/net/user-agent.ts). Rules written for its earlier names still apply.
 */
export const FEED_AGENT = BOT_NAME;
export const FEED_USER_AGENT = BOT_USER_AGENT;

type Rule = { allow: boolean; path: string };
type Group = { agents: string[]; rules: Rule[] };

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const at = line.indexOf(":");
    if (at < 0) continue;
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === "user-agent") {
      // Agent lines in a row share one group.
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === "allow" || field === "disallow") {
      // An empty Disallow allows everything, so it adds no rule.
      if (value) current.rules.push({ allow: field === "allow", path: value });
    }
  }
  return groups;
}

/** Whether a robots.txt path pattern matches a path, with * for any run of characters and $ for the end. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(`^${body.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path);
}

/**
 * Whether robots.txt lets our collector read a path (with its query, such as /feed/?x=1). No robots.txt, or an
 * empty one, allows everything.
 */
export function robotsAllows(robotsTxt: string | null | undefined, path: string, agent = FEED_AGENT): boolean {
  if (!robotsTxt) return true;
  const groups = parseGroups(robotsTxt);
  const names = [agent, ...(agent === FEED_AGENT ? EARLIER_BOT_NAMES : [])].map((n) => n.toLowerCase());
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && names.some((n) => n.includes(a))));
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    const longer = !best || rule.path.length > best.path.length;
    const tieAllow = best && rule.path.length === best.path.length && rule.allow && !best.allow;
    if (longer || tieAllow) best = rule;
  }
  return best ? best.allow : true;
}
