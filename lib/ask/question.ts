// Ask AI in the command palette: telling a question from a search, and the example questions for each page and role.
// Pure, so it can be tested and used in the browser.

const QUESTION_WORDS = ["how", "what", "which", "where", "when", "why", "who", "can", "could", "should", "is", "are", "does", "do", "did", "has", "have", "show", "find", "list", "compare", "summarise", "summarize", "tell", "explain"];

/** True when the typed text reads like a question for the assistant rather than a name to search for. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 4) return false;
  if (t.endsWith("?")) return true;
  const words = t.toLowerCase().split(" ");
  // "what's" and "how's" count as their first word.
  const first = words[0].replace(/'s$/, "").replace(/[^a-z]/g, "");
  return words.length >= 2 && QUESTION_WORDS.includes(first);
}

export type AskPage = { kind: "project"; projectName: string } | { kind: "catalogue" } | { kind: "suppliers" } | { kind: "other" };

/** Which kind of page the palette was opened on, from its path. A project page needs its name, looked up separately. */
export function pageKind(pathname: string): "project" | "catalogue" | "suppliers" | "other" {
  if (/^\/projects\/[0-9a-f-]{36}(\/|$)/.test(pathname)) return "project";
  if (pathname === "/catalogue" || pathname.startsWith("/catalogue/")) return "catalogue";
  if (pathname === "/suppliers" || pathname.startsWith("/suppliers/")) return "suppliers";
  return "other";
}

/** A few questions to start from, suited to the page the palette was opened on. */
export function starterQuestions(page: AskPage): string[] {
  if (page.kind === "project") {
    const name = page.projectName.trim() || "this project";
    return [
      `What is still waiting on the client for ${name}?`,
      `How is ${name} tracking against its budget?`,
      `Which items for ${name} will arrive late?`,
      `What should I do next on ${name}?`,
    ];
  }
  if (page.kind === "catalogue") {
    return ["Find oak dining chairs under $600", "Show boucle armchairs under $2,000", "Which suppliers have the shortest lead times?", "How do I import a price list?"];
  }
  if (page.kind === "suppliers") {
    return ["Which suppliers have the shortest lead times?", "Which supplier has the most products?", "How do trade discounts work?", "Find oak dining chairs under $600"];
  }
  return ["Which projects are in the Design stage?", "Which projects are due to finish first?", "Find oak dining chairs under $600", "How do I propose schemes for a room?"];
}

/**
 * Four questions for the panel's empty state, chosen for the page and the person's role. People who manage
 * accounting get a money question. Everyone else gets questions about their work.
 */
export function exampleQuestions(page: AskPage, role: { finance: boolean }): string[] {
  if (page.kind !== "other") return starterQuestions(page);
  if (role.finance) return ["Which client invoices are overdue?", "Which emails need a reply?", "What is due across the studio this week?", "Which deliveries are running late?"];
  return ["What tasks are due this week?", "Which emails need a reply?", "Which deliveries are running late?", "What did clients ask for in recent meetings?"];
}
