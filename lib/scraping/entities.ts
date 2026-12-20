// Supplier pages and feeds often write characters as HTML entities, such as &#39; for an apostrophe or &ndash; for
// a dash. These turn them back into the characters themselves, so product names and descriptions read as plain text.
// The supplier's own characters are kept: a curly quote or a dash stays a curly quote or a dash.

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", minus: "−", hyphen: "‐", dash: "‐",
  lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", prime: "′", Prime: "″",
  hellip: "…", bull: "•", middot: "·", sect: "§", para: "¶", dagger: "†", Dagger: "‡",
  copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷",
  frac14: "¼", frac12: "½", frac34: "¾", frasl: "⁄", sup1: "¹", sup2: "²", sup3: "³",
  micro: "µ", permil: "‰", cent: "¢", pound: "£", euro: "€", yen: "¥", curren: "¤",
  iexcl: "¡", iquest: "¿", brvbar: "¦", uml: "¨", macr: "¯", acute: "´", cedil: "¸",
  ordf: "ª", ordm: "º", not: "¬", shy: "", ensp: " ", emsp: " ", thinsp: " ", zwnj: "", zwj: "", lrm: "", rlm: "",
  larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", le: "≤", ge: "≥", ne: "≠",
  asymp: "≈", infin: "∞", check: "✓", star: "☆", hearts: "♥", diam: "⋄",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Aring: "Å", AElig: "Æ",
  Ccedil: "Ç", Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë", Igrave: "Ì", Iacute: "Í",
  Icirc: "Î", Iuml: "Ï", ETH: "Ð", Ntilde: "Ñ", Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô",
  Otilde: "Õ", Ouml: "Ö", Oslash: "Ø", Ugrave: "Ù", Uacute: "Ú", Ucirc: "Û", Uuml: "Ü",
  Yacute: "Ý", THORN: "Þ", szlig: "ß", agrave: "à", aacute: "á", acirc: "â", atilde: "ã",
  auml: "ä", aring: "å", aelig: "æ", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê",
  euml: "ë", igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", eth: "ð", ntilde: "ñ",
  ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", oslash: "ø", ugrave: "ù",
  uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý", thorn: "þ", yuml: "ÿ", Yuml: "Ÿ",
  OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Zcaron: "Ž", zcaron: "ž", fnof: "ƒ",
  circ: "ˆ", tilde: "˜", alpha: "α", beta: "β", gamma: "γ", delta: "δ", pi: "π", mu: "μ",
  Omega: "Ω", omega: "ω", Delta: "Δ", Sigma: "Σ", sigma: "σ",
};
// Older pages leave the semicolon off a few common ones, such as "&amp" or "&nbsp".
const LOOSE = new Set(["amp", "lt", "gt", "quot", "nbsp", "copy", "reg", "deg"]);
// Windows-1252 code points that pages write as numbers in the 128 to 159 range, such as &#146; for a curly apostrophe.
const CP1252: Record<number, string> = {
  128: "€", 130: "‚", 131: "ƒ", 132: "„", 133: "…", 134: "†", 135: "‡", 136: "ˆ", 137: "‰",
  138: "Š", 139: "‹", 140: "Œ", 142: "Ž", 145: "‘", 146: "’", 147: "“", 148: "”", 149: "•",
  150: "–", 151: "—", 152: "˜", 153: "™", 154: "š", 155: "›", 156: "œ", 158: "ž", 159: "Ÿ",
};

function fromCodePoint(code: number, original: string): string {
  if (CP1252[code]) return CP1252[code];
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return original;
  if (code === 0xa0) return " ";
  return String.fromCodePoint(code);
}

const ENTITY = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));?/g;

function decodeOnce(text: string): string {
  return text.replace(ENTITY, (match, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (dec) return fromCodePoint(Number.parseInt(dec, 10), match);
    if (hex) return fromCodePoint(Number.parseInt(hex, 16), match);
    if (!name) return match;
    const hasSemicolon = match.endsWith(";");
    if (hasSemicolon && name in NAMED) return NAMED[name];
    // Without the semicolon only the common ones are decoded, and only when the name stands alone.
    if (!hasSemicolon && LOOSE.has(name)) return NAMED[name];
    return match;
  });
}

/**
 * Turns every named and numeric HTML entity back into its character. Text a supplier encoded twice, such as
 * "&amp;#39;", is decoded fully. Non breaking spaces become plain spaces. Anything that is not an entity is left alone.
 */
export function decodeEntities(text: string): string;
export function decodeEntities(text: string | null | undefined): string | null;
export function decodeEntities(text: string | null | undefined): string | null {
  if (text == null) return null;
  let out = text;
  for (let pass = 0; pass < 3 && out.includes("&"); pass++) {
    const next = decodeOnce(out);
    if (next === out) break;
    out = next;
  }
  return out.replace(/ /g, " ");
}

/** Decodes entities and tidies the spacing of a short piece of supplier text, such as a product or option name. */
export function cleanText(text: string): string;
export function cleanText(text: string | null | undefined): string | null;
export function cleanText(text: string | null | undefined): string | null {
  if (text == null) return null;
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

/** Whether text still holds something that looks like an HTML entity. */
export const hasEntities = (text: string | null | undefined): boolean => Boolean(text && /&(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/.test(text) && decodeEntities(text) !== text);
