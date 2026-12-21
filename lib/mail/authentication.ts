// Whether an inbound email really came from the address in its From line, from the Authentication-Results header
// the receiving mail server adds (RFC 8601). Anyone can write any From address, so mail is filed by its sender only
// when this says the sender's domain vouched for it:
//   - DMARC passed for the From domain, or
//   - where the domain has no DMARC record, both SPF and DKIM passed for a domain aligned with the From domain.
// Any DMARC, SPF or DKIM failure for the domain counts against it, so a forged "pass" added further down the
// message by the sender cannot outweigh the receiving server's own "fail".
//
// Set INBOUND_AUTHSERV_ID to the receiving server's name (the first word of its Authentication-Results header) to
// trust only that server's results. Pure, so it is tested on its own.

export type AuthResult = { method: string; result: string; props: Record<string, string> };
export type AuthResults = { authservId: string; results: AuthResult[] };

/** Removes RFC 5322 comments, (like this), which may hold anything. */
function stripComments(value: string): string {
  let out = "";
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Splits on a separator outside quotes. */
function splitOutsideQuotes(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (ch === separator && !quoted) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts;
}

/** Reads one Authentication-Results header value. */
export function parseAuthenticationResults(value: string): AuthResults | null {
  const clean = stripComments(value.replace(/\r?\n[ \t]+/g, " "));
  const [first, ...rest] = splitOutsideQuotes(clean, ";");
  const authservId = first?.trim().split(/\s+/)[0]?.toLowerCase();
  if (!authservId) return null;
  const results: AuthResult[] = [];
  for (const part of rest) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const head = tokens.shift();
    const match = head?.match(/^([a-z0-9_.-]+)=([a-z]+)$/i);
    if (!match) continue;
    const props: Record<string, string> = {};
    for (const token of tokens) {
      const eq = token.indexOf("=");
      if (eq <= 0) continue;
      props[token.slice(0, eq).toLowerCase()] = token.slice(eq + 1).replace(/^"|"$/g, "").toLowerCase();
    }
    results.push({ method: match[1].toLowerCase(), result: match[2].toLowerCase(), props });
  }
  return { authservId, results };
}

/** Every Authentication-Results value in the headers, however the provider grouped them. */
export function authenticationResultsHeaders(headers: Record<string, unknown> | null | undefined): string[] {
  if (!headers) return [];
  const values: string[] = [];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== "authentication-results") continue;
    if (Array.isArray(value)) values.push(...value.filter((v): v is string => typeof v === "string"));
    else if (typeof value === "string") values.push(value);
  }
  return values;
}

const domainOf = (value: string | undefined): string | null => {
  if (!value) return null;
  const at = value.lastIndexOf("@");
  const domain = (at >= 0 ? value.slice(at + 1) : value).trim().toLowerCase().replace(/\.$/, "");
  return /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain) ? domain : null;
};

/** Relaxed alignment: the same domain, or one is a subdomain of the other. */
export function aligned(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export type SenderCheck = { verified: boolean; reason: "dmarc" | "spf_dkim" | "failed" | "no_results" };

export function senderAuthenticated(headers: Record<string, unknown> | null | undefined, fromEmail: string, trustedAuthservId: string | null = process.env.INBOUND_AUTHSERV_ID?.trim().toLowerCase() || null): SenderCheck {
  const fromDomain = domainOf(fromEmail);
  if (!fromDomain) return { verified: false, reason: "failed" };
  const parsed = authenticationResultsHeaders(headers)
    .map(parseAuthenticationResults)
    .filter((r): r is AuthResults => r !== null)
    .filter((r) => !trustedAuthservId || r.authservId === trustedAuthservId);
  const results = parsed.flatMap((r) => r.results);
  if (!results.length) return { verified: false, reason: "no_results" };

  const dmarc = results.filter((r) => r.method === "dmarc" && (!r.props["header.from"] || aligned(domainOf(r.props["header.from"]), fromDomain)));
  const spf = results.filter((r) => r.method === "spf");
  const dkim = results.filter((r) => r.method === "dkim");
  const spfDomain = (r: AuthResult) => domainOf(r.props["smtp.mailfrom"] ?? r.props["smtp.helo"]);
  const dkimDomain = (r: AuthResult) => domainOf(r.props["header.d"] ?? r.props["header.i"]);

  // Any failure for the From domain wins over any pass.
  const bad = (r: string) => r === "fail" || r === "softfail" || r === "permerror";
  if (dmarc.some((r) => bad(r.result))) return { verified: false, reason: "failed" };

  if (dmarc.some((r) => r.result === "pass")) return { verified: true, reason: "dmarc" };
  // With a DMARC result that is not a pass (none, temperror), or none at all, both checks must pass and align.
  const spfAligned = spf.filter((r) => aligned(spfDomain(r), fromDomain));
  const dkimAligned = dkim.filter((r) => aligned(dkimDomain(r), fromDomain));
  if (spfAligned.some((r) => bad(r.result)) || dkimAligned.some((r) => bad(r.result))) return { verified: false, reason: "failed" };
  if (spfAligned.some((r) => r.result === "pass") && dkimAligned.some((r) => r.result === "pass")) return { verified: true, reason: "spf_dkim" };
  return { verified: false, reason: "failed" };
}

/** The note shown on a message that was not filed by its sender because the sender could not be confirmed. */
export const UNVERIFIED_SENDER_NOTE = "We could not confirm this came from the sender's real address.";
