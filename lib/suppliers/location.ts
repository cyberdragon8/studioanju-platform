// Where a supplier is, in a few words, from the one line address the studio saved for it. Pure, so it can be tested.

const STATES: Record<string, string> = {
  nsw: "NSW",
  "new south wales": "NSW",
  vic: "VIC",
  victoria: "VIC",
  qld: "QLD",
  queensland: "QLD",
  wa: "WA",
  "western australia": "WA",
  sa: "SA",
  "south australia": "SA",
  tas: "TAS",
  tasmania: "TAS",
  act: "ACT",
  "australian capital territory": "ACT",
  nt: "NT",
  "northern territory": "NT",
};

// Longest names first, so "South Australia" is not read as "SA" inside "Western Australia" and similar.
const STATE_PATTERN = new RegExp(
  `\\b(${Object.keys(STATES)
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/ /g, "\\s+"))
    .join("|")})\\b\\.?(?:\\s+\\d{4})?(?:\\s*,?\\s*australia)?\\s*$`,
  "i",
);

// Words that end a street, so the suburb after them can be found in "45 King St Newstead".
const STREET_END = /\b(st|street|rd|road|ave|avenue|dr|drive|pde|parade|hwy|highway|ln|lane|pl|place|cres|crescent|ct|court|tce|terrace|blvd|boulevard|way|cct|circuit|cl|close|esp|esplanade|sq|square)\b\.?/gi;

const titleCase = (text: string) => text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * The city or suburb and state from an address: "Richmond, VIC" from "12 Smith St, Richmond VIC 3121". Just the
 * state when there is no suburb, and "Online" when no address is saved, as such a supplier sells from its website.
 * An address outside Australia shows its last part, such as "Denmark" from "Bredgade 1, Copenhagen, Denmark".
 */
export function supplierLocation(address: string | null | undefined): string {
  const text = (address ?? "").replace(/\s+/g, " ").trim();
  if (!text || /^online( only)?$/i.test(text)) return "Online";
  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  // "Richmond VIC 3121", or "VIC 3121" with the suburb in the part before, or a trailing "Australia".
  const tail = /^australia$/i.test(last) && parts.length > 1 ? parts.slice(0, -1) : parts;
  const end = tail[tail.length - 1] ?? "";
  const match = end.match(STATE_PATTERN);
  if (!match) {
    const plain = last.replace(/\b\d{4,}\b/g, "").trim();
    return plain && !/\d/.test(plain) ? plain : "Online";
  }
  const state = STATES[match[1].toLowerCase().replace(/\s+/g, " ")];
  let before = end.slice(0, match.index).replace(/,\s*$/, "").trim();
  if (!before && tail.length > 1) before = tail[tail.length - 2];
  // Drop a street from the front, keeping what follows its last street word.
  if (/\d/.test(before)) {
    let cut = -1;
    for (const m of before.matchAll(STREET_END)) cut = (m.index ?? 0) + m[0].length;
    before = cut >= 0 ? before.slice(cut).trim() : "";
  }
  const city = before.replace(/[^a-zA-Z' -]/g, "").trim();
  return city ? `${titleCase(city)}, ${state}` : state;
}
