// Reading an Australian street address typed by a designer, and the realestate.com.au search for it. Pure, so tests
// can check it. Nothing here fetches anything: the search is only a link the designer opens in their own browser.

export type AuAddress = {
  /** The street part as typed, tidied, such as "3/12 Smith Street". */
  street: string | null;
  unit: string | null;
  number: string | null;
  /** The street's name with its type, such as "Smith Street". */
  streetName: string | null;
  suburb: string | null;
  /** The state's short name, such as NSW. */
  state: string | null;
  postcode: string | null;
  /** The whole address, tidied, such as "3/12 Smith Street, Paddington NSW 2021". */
  label: string;
};

const STATES: Record<string, string> = {
  nsw: "NSW",
  "new south wales": "NSW",
  vic: "VIC",
  victoria: "VIC",
  qld: "QLD",
  queensland: "QLD",
  sa: "SA",
  "south australia": "SA",
  wa: "WA",
  "western australia": "WA",
  tas: "TAS",
  tasmania: "TAS",
  nt: "NT",
  "northern territory": "NT",
  act: "ACT",
  "australian capital territory": "ACT",
};

// Street types and their short forms. The short form is used to compare two street names.
const STREET_TYPES: Record<string, string> = {
  street: "st",
  st: "st",
  road: "rd",
  rd: "rd",
  avenue: "ave",
  ave: "ave",
  av: "ave",
  drive: "dr",
  dr: "dr",
  court: "ct",
  ct: "ct",
  crescent: "cres",
  cres: "cres",
  cr: "cres",
  place: "pl",
  pl: "pl",
  lane: "ln",
  ln: "ln",
  parade: "pde",
  pde: "pde",
  terrace: "tce",
  tce: "tce",
  highway: "hwy",
  hwy: "hwy",
  boulevard: "bvd",
  bvd: "bvd",
  blvd: "bvd",
  close: "cl",
  cl: "cl",
  circuit: "cct",
  cct: "cct",
  way: "way",
  grove: "gr",
  gr: "gr",
  square: "sq",
  sq: "sq",
  esplanade: "esp",
  esp: "esp",
  parkway: "pkwy",
  pkwy: "pkwy",
  rise: "rise",
  row: "row",
  walk: "walk",
  mews: "mews",
  loop: "loop",
  track: "trk",
  circle: "cir",
  cir: "cir",
};

const stateWords = Object.keys(STATES)
  .sort((a, b) => b.length - a.length)
  .join("|");
const STATE_AT_END = new RegExp(`(?:^|[\\s,])(${stateWords})\\.?(?:[\\s,]+(\\d{4}))?\\s*$`, "i");
const POSTCODE_AT_END = /(?:^|[\s,])(\d{4})\s*$/;

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").replace(/^[\s,]+|[\s,]+$/g, "");

/** "PADDINGTON" or "paddington" becomes "Paddington". Mixed case, such as "McMahons Point", is kept. */
function nameCase(s: string) {
  if (s !== s.toUpperCase() && s !== s.toLowerCase()) return s;
  return s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

/** The street part split into unit, number and street name. */
function splitStreet(street: string): Pick<AuAddress, "unit" | "number" | "streetName"> {
  const s = street.replace(/^(?:lot)\s+\S+\s+/i, "");
  const slash = s.match(/^(?:(?:unit|apartment|apt|flat|u)\s*)?(\d+[a-z]?)\s*\/\s*(\d+[a-z]?(?:-\d+[a-z]?)?)\s+(.+)$/i);
  if (slash) return { unit: slash[1].toUpperCase(), number: slash[2].toUpperCase(), streetName: nameCase(slash[3]) };
  const worded = s.match(/^(?:unit|apartment|apt|flat|u)\s*(\d+[a-z]?),?\s+(\d+[a-z]?(?:-\d+[a-z]?)?)\s+(.+)$/i);
  if (worded) return { unit: worded[1].toUpperCase(), number: worded[2].toUpperCase(), streetName: nameCase(worded[3]) };
  const plain = s.match(/^(\d+[a-z]?(?:-\d+[a-z]?)?)\s+(.+)$/i);
  if (plain) return { unit: null, number: plain[1].toUpperCase(), streetName: nameCase(plain[2]) };
  return { unit: null, number: null, streetName: s ? nameCase(s) : null };
}

/**
 * Reads an Australian address such as "3/12 Smith St, Paddington NSW 2021" or "12 smith street paddington nsw".
 * Returns null for an empty address. Parts that cannot be found are left empty.
 */
export function parseAuAddress(raw: string | null | undefined): AuAddress | null {
  let rest = tidy((raw ?? "").replace(/,?\s*australia\s*$/i, ""));
  if (!rest) return null;

  let state: string | null = null;
  let postcode: string | null = null;
  const st = rest.match(STATE_AT_END);
  if (st) {
    state = STATES[st[1].toLowerCase()];
    postcode = st[2] ?? null;
    rest = tidy(rest.slice(0, st.index));
  } else {
    const pc = rest.match(POSTCODE_AT_END);
    if (pc) {
      postcode = pc[1];
      rest = tidy(rest.slice(0, pc.index));
    }
  }

  let street: string | null = null;
  let suburb: string | null = null;
  const parts = rest.split(", ").filter(Boolean);
  if (parts.length > 1) {
    suburb = parts.pop() ?? null;
    street = parts.join(", ");
  } else if (rest) {
    // No commas: the suburb is whatever follows the first street type after the street's name, such as
    // "Paddington" in "12 Smith St Paddington", or "St Kilda" in "5 Acland St St Kilda".
    const words = rest.split(" ");
    const from = /^\d/.test(words[0]) ? 2 : 1;
    const at = words.findIndex((w, i) => i >= from && i < words.length - 1 && Boolean(STREET_TYPES[w.toLowerCase().replace(/\.$/, "")]));
    if (at > 0) {
      street = words.slice(0, at + 1).join(" ");
      suburb = words.slice(at + 1).join(" ");
    } else if (/^\d/.test(rest)) {
      street = rest;
    } else {
      suburb = rest;
    }
  }

  suburb = suburb ? nameCase(suburb) : null;
  const split = street ? splitStreet(street) : { unit: null, number: null, streetName: null };
  const tidyStreet = split.number && split.streetName ? `${split.unit ? `${split.unit}/` : ""}${split.number} ${split.streetName}` : street ? nameCase(street) : null;
  const place = [suburb, state, postcode].filter(Boolean).join(" ");
  const label = [tidyStreet, place].filter(Boolean).join(", ");
  return { street: tidyStreet, ...split, suburb, state, postcode, label };
}

/** A street name in one form to compare, such as "smith st" for both "Smith Street" and "SMITH ST". */
export function streetKey(name: string | null | undefined): string {
  const words = (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length > 1) {
    const last = STREET_TYPES[words[words.length - 1]];
    if (last) words[words.length - 1] = last;
  }
  return words.join(" ");
}

const plus = (s: string) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("+");

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, " ")
    .replace(/\//g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join("-");

/**
 * The realestate.com.au page for an address, opened by the designer in their own browser. With a street number this
 * is the home's own property page, which holds its past listing photos and floor plan even when it is not for sale.
 * Without one it falls back to the sold search for the suburb. Null when there is no address to search.
 */
export function realestateSearchUrl(raw: string | null | undefined): string | null {
  const a = parseAuAddress(raw);
  if (!a) return null;
  if (a.number && a.streetName && a.suburb && a.state && a.postcode) {
    const words = a.streetName.split(/\s+/);
    const last = STREET_TYPES[words[words.length - 1].toLowerCase().replace(/\.$/, "")];
    if (last) words[words.length - 1] = last;
    const street = `${a.unit ? `${a.unit} ` : ""}${a.number} ${words.join(" ")}`;
    return `https://www.realestate.com.au/property/${slug(`${street} ${a.suburb} ${a.state} ${a.postcode}`)}/`;
  }
  const base = "https://www.realestate.com.au/sold/in-";
  if (a.suburb) {
    const where = `${plus(a.suburb)}${a.state ? `,+${plus([a.state, a.postcode].filter(Boolean).join(" "))}` : a.postcode ? `,+${a.postcode}` : ""}`;
    return `${base}${where}/list-1`;
  }
  if (a.postcode) return `${base}${a.postcode}/list-1`;
  return `${base}${plus(a.label.replace(/,/g, " "))}/list-1`;
}
