import "server-only";
import { safeFetch } from "@/lib/net/safe-fetch";
import type { AuAddress } from "./address";
import { parseDomainListing, type ParsedListing } from "./domain";
import { domainSearchBody, pickDomainMatch, type DomainMatch } from "./domain-search";

// Domain's official Developer API. Used only when the studio has set DOMAIN_API_KEY, and only for the listing
// the designer pasted. This is Domain's supported way for other software to read a listing: no listing page is
// fetched and nothing is scraped. See https://developer.domain.com.au.

const API = "https://api.domain.com.au/v1/listings/";

export const domainApiEnabled = () => Boolean(process.env.DOMAIN_API_KEY?.trim());

export class DomainApiError extends Error {}

export async function fetchDomainListing(id: string): Promise<ParsedListing> {
  const key = process.env.DOMAIN_API_KEY?.trim();
  if (!key) throw new DomainApiError("The Domain listing link is not set up for this studio.");
  if (!/^\d{5,12}$/.test(id)) throw new DomainApiError("That does not look like a Domain listing link.");
  let response: Response;
  try {
    response = await fetch(`${API}${id}`, { headers: { "X-Api-Key": key, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new DomainApiError("Domain could not be reached. Try again shortly, or upload the photos.");
  }
  if (response.status === 404) throw new DomainApiError("Domain could not find that listing. It may have been taken down.");
  if (response.status === 401 || response.status === 403) throw new DomainApiError("Domain did not accept the studio's API key. Ask your studio admin to check it.");
  if (response.status === 429) throw new DomainApiError("Domain has had too many requests from this studio today. Try again later, or upload the photos.");
  if (!response.ok) throw new DomainApiError("Domain could not send that listing just now. Try again shortly, or upload the photos.");
  return parseDomainListing(await response.json().catch(() => null));
}

const SEARCH = "https://api.domain.com.au/v1/listings/residential/_search";

/**
 * Looks for this home among the listings in its suburb through Domain's official search, first for sale, then sold.
 * Only the studio's own API key is used, and only Domain's API is called: no listing page is ever fetched.
 */
export async function searchDomainByAddress(address: AuAddress & { suburb: string; state: string }): Promise<DomainMatch | null> {
  const key = process.env.DOMAIN_API_KEY?.trim();
  if (!key) throw new DomainApiError("Domain search is not set up for this studio.");
  for (const type of ["Sale", "Sold"] as const) {
    let response: Response;
    try {
      response = await fetch(SEARCH, {
        method: "POST",
        headers: { "X-Api-Key": key, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(domainSearchBody(address, type)),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new DomainApiError("Domain could not be reached. Try again shortly, or upload the photos.");
    }
    if (response.status === 401 || response.status === 403) throw new DomainApiError("Domain did not accept the studio's API key. Ask your studio admin to check it.");
    if (response.status === 429) throw new DomainApiError("Domain has had too many requests from this studio today. Try again later, or upload the photos.");
    // A sold search some API plans do not include is skipped, not shown as an error.
    if (!response.ok) {
      if (type === "Sold") return null;
      throw new DomainApiError("Domain could not search just now. Try again shortly, or upload the photos.");
    }
    const match = pickDomainMatch(await response.json().catch(() => null), address);
    if (match) return match;
  }
  return null;
}

/** Downloads one photo or floor plan the API listed. Same rules as any address the server fetches: public only, with size and time limits. */
export async function downloadListingFile(url: string) {
  const result = await safeFetch(url, { maxBytes: 20 * 1024 * 1024, timeoutMs: 20_000, accept: "image/*,application/pdf" });
  return result.body;
}
