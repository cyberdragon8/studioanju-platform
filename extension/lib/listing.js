// Works out a property listing from the realestate.com.au or domain.com.au page the designer has open: the
// address, beds, baths, car spaces, land size, and the addresses of the gallery photos and floor plans already on
// the page. Pure functions with no browser APIs, so the platform's unit tests cover the same file.
//
// Both sites prohibit automated scraping. Nothing here visits a page: it only reads what the designer's own
// browser already loaded, when the designer clicks Clip This Listing.

export const MAX_LISTING_FILES = 60;

// The listing sites, and the picture servers their galleries load from. The extension asks for permission to
// download from these picture servers only, and only when the designer sends a listing.
export const LISTING_SITES = {
  realestate: { name: "realestate.com.au", hosts: ["https://*.reastatic.net/*"] },
  domain: { name: "domain.com.au", hosts: ["https://*.domainstatic.com.au/*", "https://*.domain.com.au/*"] },
};

const IMAGE_HOST = /^https:\/\/([a-z0-9-]+\.)*(reastatic\.net|domainstatic\.com\.au|domain\.com\.au)\//i;
const NOT_A_PHOTO = /(logo|avatar|agent|agency|profile|icon|sprite|badge|placeholder|brand|staff|headshot|static-map|streetview|\.svg(\?|$)|\.gif(\?|$))/i;
const FLOOR_PLAN_WORDS = /floor[\s_-]?plan|site[\s_-]?plan/i;

export function listingSiteOf(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "realestate.com.au" || host.endsWith(".realestate.com.au")) return "realestate";
    if (host === "domain.com.au" || host.endsWith(".domain.com.au")) return "domain";
  } catch {
    // Not an address.
  }
  return null;
}

// A single listing, not a search page: realestate.com.au listings look like /property-house-nsw-suburb-123456789,
// and domain.com.au listings end in their number, like /12-sample-street-suburb-nsw-2000-2019876543.
export function isListingPage(url) {
  const site = listingSiteOf(url);
  if (!site) return false;
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    if (site === "realestate") return /^\/((sold|rent|buy)\/)?property-[a-z0-9-]+-\d{6,12}$/i.test(path);
    return /-\d{7,12}$/.test(path);
  } catch {
    return false;
  }
}

const asArray = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

// Text in a page's scripts often has its slashes escaped, as \/ or /.
const unescapeScript = (text) =>
  String(text ?? "")
    .replace(/\\u002F/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/\\u0026/gi, "&");

// realestate.com.au gives gallery pictures as a template with {size} in the address. This asks for a large one.
const REA_SIZE = "1600x1200-resize,extend";

// An address found inside CSS, such as url(...), can pick up the closing bracket. Brackets that are part of the
// address, such as filters:format(jpeg), are kept.
const trimBracket = (url) => {
  let out = url;
  while (out.endsWith(")") && (out.match(/\(/g) ?? []).length < (out.match(/\)/g) ?? []).length) out = out.slice(0, -1);
  return out;
};

function normalisePicture(raw) {
  const url = trimBracket(unescapeScript(raw))
    .replace(/&amp;/g, "&")
    .trim()
    .replace(/\{size\}/g, REA_SIZE)
    .replace(/%7Bsize%7D/gi, REA_SIZE);
  if (!IMAGE_HOST.test(url) || NOT_A_PHOTO.test(url) || /[{}]/.test(url)) return null;
  return url.slice(0, 1000);
}

// The same picture at different sizes is one picture. The key drops the size part of the address.
function pictureKey(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    if (/reastatic\.net$/i.test(u.hostname)) return `rea:${parts.filter((p) => !/^\d+x\d+(-[^/]*)?$/.test(p)).join("/")}`;
    const last = (parts[parts.length - 1] ?? "").replace(/\.(jpe?g|png|webp)$/i, "").replace(/-w\d+-h\d+$/i, "");
    return `dom:${last || u.pathname}`;
  } catch {
    return url;
  }
}

// How big an address says its picture is, so the largest copy of each picture is kept.
function pictureSize(url) {
  const sized = url.match(/(\d{3,4})x(\d{3,4})/) ?? url.match(/-w(\d{3,4})-h(\d{3,4})/);
  return sized ? Number(sized[1]) * Number(sized[2]) : 0;
}

// The parts of a script inside "key": [ ... ], with brackets matched, for each list under a key that matches.
function keyedLists(text, keys) {
  const lists = [];
  for (const match of text.matchAll(new RegExp(`"(${keys})"\\s*:\\s*\\[`, "gi"))) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < text.length; end++) {
      if (text[end] === "[") depth++;
      else if (text[end] === "]" && --depth === 0) break;
    }
    lists.push(text.slice(match.index, end + 1));
    if (lists.length > 20) break;
  }
  return lists;
}

const FLOOR_PLAN_KEYS = "floor_?plans?|floorPlans?";
// Where a listing page's scripts keep its own gallery. A page also lists other homes (similar listings, the
// agent's other homes), so when a gallery list is found only its pictures are used.
const GALLERY_KEYS = "images|photos|gallery|galleryImages|media|slides";

const URLS = /https:\/\/[a-z0-9.-]+\/[^"'\s<>\\]+/gi;

function jsonNodes(blocks) {
  const nodes = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    nodes.push(node);
    if (node["@graph"]) walk(node["@graph"]);
    if (node.mainEntity) walk(node.mainEntity);
    if (node.itemOffered) walk(node.itemOffered);
  };
  for (const block of blocks ?? []) {
    try {
      walk(JSON.parse(block));
    } catch {
      // A broken block on the page is skipped.
    }
  }
  return nodes;
}

function addressOf(nodes, raw) {
  for (const node of nodes) {
    const a = node.address && typeof node.address === "object" ? node.address : null;
    if (a && (a.streetAddress || a.addressLocality)) return clean([a.streetAddress, [a.addressLocality, a.addressRegion, a.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")).slice(0, 300);
  }
  const og = (raw.meta ?? []).find(([k]) => k === "og:title")?.[1];
  const title = clean(og || raw.h1 || raw.title || "");
  // Titles carry the site's name and the listing kind, such as " - House for Sale - realestate.com.au".
  return title
    .replace(/\s*[|-]\s*(realestate\.com\.au|domain(\.com\.au)?)\s*$/i, "")
    .replace(/\s*[|-]\s*[a-z ]*for (sale|rent)\s*$/i, "")
    .slice(0, 300);
}

const numberFrom = (text, pattern) => {
  const match = text.match(pattern);
  const n = match ? Number(match[1]) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : null;
};

/** Land size in square metres from words like "Land size 650m²", "650 sqm land" or "1.2 ha". */
export function landSizeFrom(text) {
  const units = "(m²|m2|sqm|sq m|square metres|square meters|ha|hectares?|acres?)";
  const match =
    text.match(new RegExp(`land(?:\\s*(?:size|area))?\\s*:?\\s*(?:approx\\.?|about)?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*${units}`, "i")) ??
    text.match(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${units}\\s*(?:land|block|lot)\\b`, "i"));
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2].toLowerCase();
  const m2 = unit.startsWith("ha") || unit.startsWith("hect") ? value * 10000 : unit.startsWith("acre") ? value * 4046.86 : value;
  return m2 > 0 && m2 <= 10_000_000 ? Math.round(m2) : null;
}

/**
 * The listing on the open page. `raw` is what lib/collect.js read: the address, title, heading, JSON-LD blocks,
 * meta tags, page scripts that name the picture servers, the page's pictures with their alt text, the labels
 * of icons (such as "4 bedrooms") and the page's text.
 */
export function extractListing(raw) {
  const site = listingSiteOf(raw.url);
  const nodes = jsonNodes(raw.jsonLd);
  const text = clean([...(raw.labels ?? []), raw.text ?? ""].join(" \n "));

  const fromLd = (keys) => {
    for (const node of nodes) {
      for (const k of keys) {
        const v = node[k] && typeof node[k] === "object" ? node[k].value : node[k];
        if (v != null && Number.isFinite(Number(v))) return Math.round(Number(v));
      }
    }
    return null;
  };
  const bedrooms = fromLd(["numberOfBedrooms"]) ?? numberFrom(text, /(\d{1,2})\s*(?:bed(?:room)?s?)\b/i) ?? numberFrom(text, /\bbed(?:room)?s?\s*:?\s*(\d{1,2})\b/i);
  const bathrooms = fromLd(["numberOfBathroomsTotal", "numberOfFullBathrooms"]) ?? numberFrom(text, /(\d{1,2})\s*(?:bath(?:room)?s?)\b/i) ?? numberFrom(text, /\bbath(?:room)?s?\s*:?\s*(\d{1,2})\b/i);
  const carSpaces = numberFrom(text, /(\d{1,2})\s*(?:car(?:\s?spaces?|\s?parks?)?|parking(?: spaces?)?|garages?)\b/i) ?? numberFrom(text, /\b(?:car(?:\s?spaces?)?|parking)\s*:?\s*(\d{1,2})\b/i);

  // Pictures: the gallery in the page's data (every photo, including those not yet scrolled to) and JSON-LD.
  const found = new Map();
  const captions = new Map();
  for (const img of raw.images ?? []) {
    const url = normalisePicture(img.src);
    if (url && clean(img.alt)) captions.set(pictureKey(url), clean(img.alt).slice(0, 200));
  }
  const add = (rawUrl, floorPlan, caption) => {
    const url = normalisePicture(rawUrl);
    if (!url) return;
    const key = pictureKey(url);
    const was = found.get(key);
    const named = caption || captions.get(key) || null;
    const plan = Boolean(floorPlan || was?.floorPlan || FLOOR_PLAN_WORDS.test(url) || FLOOR_PLAN_WORDS.test(named ?? ""));
    const keep = !was || pictureSize(url) > pictureSize(was.url) ? url : was.url;
    found.set(key, { url: keep, floorPlan: plan, caption: was?.caption || named, order: was?.order ?? found.size });
  };

  const scripts = (raw.scripts ?? []).map(unescapeScript);
  const planUrls = scripts.flatMap((plain) => keyedLists(plain, FLOOR_PLAN_KEYS).flatMap((list) => list.match(URLS) ?? []));
  const galleryUrls = scripts.flatMap((plain) => keyedLists(plain, GALLERY_KEYS).flatMap((list) => list.match(URLS) ?? []));
  const fromScripts = galleryUrls.length ? galleryUrls : scripts.flatMap((plain) => plain.match(URLS) ?? []);
  const plans = new Set(planUrls);
  for (const url of fromScripts) add(url, plans.has(url), null);
  for (const url of planUrls) add(url, true, null);
  for (const node of nodes) {
    for (const entry of asArray(node.image).concat(asArray(node.photo))) {
      if (typeof entry === "string") add(entry, false, null);
      else if (entry && typeof entry === "object") add(entry.url ?? entry.contentUrl ?? "", false, clean(entry.caption ?? entry.name ?? "") || null);
    }
  }
  // The page's own pictures only when its data named none: they include other homes, such as similar listings.
  if (!found.size) for (const img of raw.images ?? []) add(img.src, false, clean(img.alt) || null);
  if (!found.size) for (const [k, v] of raw.meta ?? []) if (k === "og:image" || k === "twitter:image") add(v, false, null);

  const all = [...found.values()].sort((a, b) => a.order - b.order);
  const pick = (list) => list.map(({ url, caption }) => ({ url, caption }));

  return {
    url: raw.url,
    site,
    address: addressOf(nodes, raw),
    bedrooms,
    bathrooms,
    carSpaces,
    landSizeM2: landSizeFrom(text),
    photos: pick(all.filter((f) => !f.floorPlan)).slice(0, MAX_LISTING_FILES),
    floorPlans: pick(all.filter((f) => f.floorPlan)).slice(0, 10),
  };
}

/** What the extension sends to start a clipped listing. The platform checks the same shape. */
export function buildListingRequest(listing, { projectId, files }) {
  return {
    projectId,
    url: listing.url,
    address: (listing.address ?? "").slice(0, 300),
    bedrooms: listing.bedrooms ?? null,
    bathrooms: listing.bathrooms ?? null,
    carSpaces: listing.carSpaces ?? null,
    landSizeM2: listing.landSizeM2 ?? null,
    files,
  };
}

/** One short line about the home, such as "4 bed, 2 bath, 2 car, 650 m² land". */
export function listingFactsLine(l) {
  return [l.bedrooms ? `${l.bedrooms} bed` : "", l.bathrooms ? `${l.bathrooms} bath` : "", l.carSpaces ? `${l.carSpaces} car` : "", l.landSizeM2 ? `${l.landSizeM2.toLocaleString("en-AU")} m² land` : ""].filter(Boolean).join(", ");
}
