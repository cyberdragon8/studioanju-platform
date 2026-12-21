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

// A Shopify store serves its pictures through Shopify's own image network at /cdn/shop/ on the store's address,
// not from the supplier's server, so they are paced like cdn.shopify.com. Anything else on that address is the
// supplier's own site.
const SHOPIFY_STORE_CDN = "#shopify-network";

/** How pictures are grouped for pacing: the host, marked when the address is a Shopify store's picture network. */
export function paceGroup(url: string): string | null {
  const host = pictureHost(url);
  if (!host) return null;
  try {
    return new URL(url).pathname.startsWith("/cdn/shop/") ? `${host}${SHOPIFY_STORE_CDN}` : host;
  } catch {
    return host;
  }
}

/** True for a pacing group on a big shared image network, false for a supplier's own site. */
export function isSharedPace(group: string): boolean {
  return group.endsWith(SHOPIFY_STORE_CDN) || isSharedImageHost(group);
}

/** True for a big shared image network, false for a supplier's own site. */
export function isSharedImageHost(host: string): boolean {
  return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** A status that means the site does not want more requests now: stop asking it for this batch. */
export const isTurnedAway = (status: number) => status === 403 || status === 429 || status === 503;

/**
 * A page sent back where a picture was asked for, that is a bot check ("Just a moment", a captcha) rather than the
 * picture. That site is not asked again in the batch: a check is never worked around.
 */
export function looksLikeChallenge(contentType: string, body: Uint8Array): boolean {
  if (!/html|text/i.test(contentType) && !(body.length && body[0] === 0x3c)) return false;
  const head = Buffer.from(body.subarray(0, 64 * 1024)).toString("utf8");
  return /cf-chl|challenge-platform|cf_chl_opt|just a moment|attention required|captcha|are you a robot|verify you are human|access denied|perimeterx|px-captcha|datadome|incapsula|distil_r_captcha/i.test(head);
}
