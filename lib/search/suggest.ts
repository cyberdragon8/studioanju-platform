// Ranking and highlighting for search suggestions. Pure functions, so they run in the browser or on the
// server and are unit tested.

import type { ComponentType } from "react";

/** One suggestion under a search box. */
export type Suggestion = {
  id: string;
  label: string;
  /** A small heading the suggestion is listed under, such as Suppliers. */
  group?: string;
  /** A second line, such as a supplier and price. */
  detail?: string;
  /** Text on the right, such as a count. */
  meta?: string;
  /** A small picture. Null shows an empty frame, undefined shows none. */
  image?: string | null;
  icon?: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
  /** A catalogue product's fuller row: price, cost, facts, availability, fit and the same product at another supplier. */
  product?: ProductSuggestionDetail;
  /** A row at the foot of the list, such as See All 214 Results. */
  footer?: boolean;
};

export type ProductSuggestionDetail = {
  /** What the client pays, such as "$491". */
  price: string | null;
  /** For people who see costs: "cost $393 · 20% margin". */
  cost: string | null;
  supplierName: string;
  /** The supplier's small logo tile. Null before logos are set up, and then no tile shows. */
  supplierLogo: { src: string | null; background: string | null } | null;
  /** Type, size and main colour or material, in that order. */
  facts: string[];
  /** "In stock", "8 weeks" or "Discontinued", when known. */
  availability: { text: string; good: boolean } | null;
  /** When searching for a room: "Fits the room", "Over budget by $200". */
  fit: { text: string; good: boolean }[];
  /** The same product from a second supplier. */
  alsoAt: { id: string; supplierName: string; price: string | null } | null;
  /** The product's type key, for naming a new item when it is quick added. */
  productType: string | null;
};

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * How well a piece of text matches what was typed, from 0 (no match) to 4.
 * Every typed word must appear. A whole match beats a start, a start beats the start of a later word,
 * and that beats a match inside a word.
 */
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase().trim();
  const q = query.toLowerCase().replace(/\s+/g, " ").trim();
  if (!q || !t) return 0;
  const terms = words(q);
  if (!terms.every((term) => t.includes(term))) return 0;
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  const starts = terms.filter((term) => new RegExp(String.raw`(^|[^\p{L}\p{N}])${escape(term)}`, "u").test(t)).length;
  if (starts === terms.length) return 2;
  return 1 + starts / (terms.length * 2);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The items that match, best first, then shorter text first, then alphabetically.
 * With keepOrder, equal matches keep the order given, such as most products first.
 */
export function rankSuggestions<T>(items: T[], query: string, text: (item: T) => string | string[], limit = 8, opts: { keepOrder?: boolean } = {}): T[] {
  const scored: { item: T; score: number; label: string; index: number }[] = [];
  for (const [index, item] of items.entries()) {
    const texts = [text(item)].flat().filter(Boolean);
    const score = Math.max(0, ...texts.map((t) => matchScore(t, query)));
    if (score > 0) scored.push({ item, score, label: texts[0] ?? "", index });
  }
  return scored
    .sort((a, b) => b.score - a.score || (opts.keepOrder ? a.index - b.index : a.label.length - b.label.length || a.label.localeCompare(b.label)))
    .slice(0, limit)
    .map((s) => s.item);
}

/** Splits text into the parts that match the typed words and the parts that do not, for showing in bold. */
export function highlightParts(text: string, query: string): { text: string; match: boolean }[] {
  const terms = words(query).filter((t) => t.length > 0);
  if (!terms.length || !text) return [{ text, match: false }];
  const re = new RegExp(`(${terms.sort((a, b) => b.length - a.length).map(escape).join("|")})`, "gi");
  return text
    .split(re)
    .filter((part) => part !== "")
    .map((part) => ({ text: part, match: terms.some((t) => t === part.toLowerCase()) }));
}

/** Splits a list like "Oak, steel / brass" into its parts, tidied, without repeats. */
export function splitList(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Map<string, string>();
  for (const part of value.split(/[,/;&|]|\band\b/i)) {
    const tidy = part.replace(/\s+/g, " ").trim();
    if (tidy.length < 2 || tidy.length > 40) continue;
    const key = tidy.toLowerCase();
    if (!seen.has(key)) seen.set(key, tidy[0].toUpperCase() + tidy.slice(1));
  }
  return [...seen.values()];
}
