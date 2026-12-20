// How fast picture copies may be fetched from each host. Big shared image networks (Shopify's, Squarespace's and
// the like) serve millions of sites and take a few requests at once. A supplier's own website gets one request at
// a time, about a second apart, and is left alone for the rest of the batch if it turns us away.

const SHARED_HOSTS = [
  "cdn.shopify.com",
  "shopifycdn.com",
  "shopifycdn.net",
  "squarespace.com",
  "squarespace-cdn.com",
  "wixstatic.com",
  "cloudfront.net",
  "cloudinary.com",
  "imgix.net",
  "akamaized.net",
  "bigcommerce.com",
  "ctfassets.net",
  "sanity.io",
];

export const SHARED_HOST_CONCURRENCY = 8;
export const OWN_HOST_GAP_MS = 1000;

/** The host a picture address points at, lower case, or null when it is not a web address. */
export function pictureHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** True for a big shared image network, false for a supplier's own site. */
export function isSharedImageHost(host: string): boolean {
  return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** A status that means the site does not want more requests now: stop asking it for this batch. */
export const isTurnedAway = (status: number) => status === 403 || status === 429 || status === 503;
