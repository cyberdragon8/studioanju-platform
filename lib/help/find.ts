import { shortTitleOf, type HelpArticle } from "@/content/help/registry";
import type { HelpTask } from "@/content/help/tasks";
import { allSteps, getModule } from "@/content/learn/modules";
import type { LearnRole, LessonStep } from "@/content/learn/types";
import { synonymsOf } from "./synonyms";

// The Help Centre search box: tasks, guides and Learn lessons for what is typed so far, from the first letter.
// It forgives small typos ("propsal"), knows other words for the same thing ("quote" finds proposals, see
// synonyms.ts) and treats the last word as still being typed ("send a prop"). Pure, for the box and the tests.

const filler = new Set(["a", "an", "the", "i", "do", "does", "how", "to", "my", "me", "for", "of", "in", "on", "can", "where", "what", "is", "are", "and", "or", "with", "you", "your", "we", "want", "need", "get"]);

/** Singular: "deliveries" is "delivery", "invoices" is "invoice". Give it a lower case word. */
export function stem(word: string) {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

const split = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

/** The words of a piece of text, singular, without repeats. */
export const wordsOf = (text: string) => [...new Set(split(text).map(stem))];

/** The words that matter in what was typed. A lone filler word ("a") is kept, as it may be the start of one. */
export function queryWords(query: string) {
  const all = split(query);
  const key = all.filter((w) => !filler.has(w));
  if (key.length) return key;
  return all.length ? [all[all.length - 1]] : [];
}

/** Edit distance with two swapped letters counted as one edit. Gives up, returning max + 1, once it passes max. */
export function editDistance(a: string, b: string, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) rows.push([i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, rows[i - 2][j - 2] + 1);
      rows[i][j] = d;
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
  }
  return rows[a.length][b.length];
}

/** How many typos a typed word may have: none for short words, one from four letters, two from eight. */
const typoBudget = (word: string) => (word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0);

/**
 * How well one typed word matches one word of the text, from 0 to 1. The last word typed may be unfinished, so
 * it also matches the start of a word, typos and all.
 */
export function wordMatch(typed: string, word: string, last: boolean) {
  if (typed === word) return 1;
  if (word.startsWith(typed) && (last || typed.length >= 3)) return typed.length === 1 ? 0.7 : 0.9;
  const budget = typoBudget(typed);
  if (!budget) return 0;
  const whole = editDistance(typed, word, budget);
  if (whole <= budget) return whole === 1 ? 0.75 : 0.6;
  if (last && word.length > typed.length && editDistance(typed, word.slice(0, typed.length), 1) <= 1) return 0.6;
  return 0;
}

/** The best match for a typed word among some words. Its other words (synonyms) count a little less. */
function bestIn(typed: string, alts: string[], words: string[], last: boolean) {
  let best = 0;
  for (const w of words) {
    best = Math.max(best, wordMatch(typed, w, last));
    if (alts.includes(w)) best = Math.max(best, 0.85);
    if (best === 1) break;
  }
  return best;
}

/** Text to search, split by how much a match counts: the name most, then keywords, then the description. */
export type Searchable = { name: string[]; extra: string[]; body: string[] };

export const searchable = (name: string, extra: string, body: string): Searchable => ({ name: wordsOf(name), extra: wordsOf(extra), body: wordsOf(body) });

/**
 * A score for how well the typed words match, or 0 when any word is missing. A match in the name counts three
 * times one in the description, and a name that starts with what was typed scores extra.
 */
export function scoreFor(typed: string[], doc: Searchable, nameText?: string, query?: string) {
  if (!typed.length) return 0;
  let total = 0;
  for (const [i, raw] of typed.entries()) {
    const last = i === typed.length - 1;
    // The last word may be unfinished, so it is tried as typed as well as singular ("renders" and "render").
    const forms = last && stem(raw) !== raw ? [raw, stem(raw)] : [stem(raw)];
    const alts = synonymsOf(stem(raw));
    const s = Math.max(...forms.map((word) => Math.max(bestIn(word, alts, doc.name, last) * 3, bestIn(word, alts, doc.extra, last) * 1.6, bestIn(word, alts, doc.body, last))));
    if (s === 0) return 0;
    total += s;
  }
  if (nameText && query && nameText.toLowerCase().startsWith(query.trim().toLowerCase())) total += 2;
  return total / typed.length;
}

export type HelpResults = { tasks: HelpTask[]; articles: HelpArticle[]; lessons: LessonStep[] };

type Data = { tasks: HelpTask[]; articles: HelpArticle[]; role: LearnRole | null; lessons?: LessonStep[] };

/** The lessons someone may find: for their role, from lessons that have pictures. Clients find none. */
export function lessonsFor(role: LearnRole | null) {
  if (!role) return [];
  return allSteps.filter((s) => s.roles.includes(role) && !getModule(s.module)?.pendingCapture);
}

function rank<T>(items: T[], typed: string[], query: string, doc: (item: T) => { s: Searchable; name: string }, limit: number) {
  return items
    .map((item, index) => {
      const d = doc(item);
      return { item, index, score: scoreFor(typed, d.s, d.name, query) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.item);
}

/** Suggestions for what has been typed so far, in three groups: Do It (tasks), Guides and Lessons. */
export function findHelp(query: string, data: Data, limits = { tasks: 4, articles: 5, lessons: 3 }): HelpResults {
  const typed = queryWords(query);
  if (!typed.length) return { tasks: [], articles: [], lessons: [] };
  const tasks = rank(data.tasks, typed, query, (t) => ({ s: searchable(t.title, t.keywords.join(" "), t.line), name: t.title }), limits.tasks);
  const articles = rank(
    data.articles,
    typed,
    query,
    (a) => ({ s: searchable(`${a.title} ${a.shortTitle ?? ""}`, a.keywords.join(" "), `${a.summary} ${a.category}`), name: shortTitleOf(a) }),
    limits.articles,
  );
  const lessons = rank(
    data.lessons ?? lessonsFor(data.role),
    typed,
    query,
    (s) => ({ s: searchable(s.title, getModule(s.module)?.title ?? "", `${s.caption} ${s.line ?? ""}`), name: s.title }),
    limits.lessons,
  );
  return { tasks, articles, lessons };
}
