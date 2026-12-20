// Words people use for the same thing. A search for any word in a group also finds the others, so "quote" finds
// proposals and "bill" finds invoices. Lower case, one word each, singular. Spelling pairs (colour, color) live
// here too, so either spelling works.

export const synonymGroups: string[][] = [
  ["proposal", "quote", "quotation", "agreement", "contract", "fee", "estimate"],
  ["invoice", "bill", "billing", "charge"],
  ["payment", "pay", "paid", "deposit"],
  ["product", "item", "piece", "furniture", "furnishing"],
  ["render", "picture", "image", "visual", "visualisation", "visualization", "photo"],
  ["order", "purchase", "po", "buy"],
  ["supplier", "vendor", "brand", "trade"],
  ["client", "customer", "homeowner"],
  ["delivery", "shipping", "arrival", "arriving", "freight"],
  ["invite", "access", "portal"],
  ["selection", "schedule", "spec", "specification"],
  ["inspiration", "idea", "moodboard", "pinterest"],
  ["scheme", "concept", "look"],
  ["team", "staff", "designer", "colleague"],
  ["sign", "signature", "esign", "signed"],
  ["lead", "enquiry", "inquiry", "prospect"],
  ["catalogue", "catalog", "library"],
  ["colour", "color"],
  ["profit", "margin", "markup"],
  ["presentation", "present", "slideshow", "deck"],
  ["plan", "floorplan", "layout", "drawing"],
  ["login", "signin", "password", "code"],
];

const byWord = new Map<string, string[]>();
for (const group of synonymGroups) for (const word of group) byWord.set(word, group.filter((w) => w !== word));

/** The other words for a word, or an empty list. Give it a word already in singular, lower case. */
export function synonymsOf(word: string): string[] {
  return byWord.get(word) ?? [];
}
