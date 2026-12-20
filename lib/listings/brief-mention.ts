// Whether a brief talks about a property listing, so the Brief page can offer to import its photos. Pure.

const MENTION = /realestate\.com\.au|domain\.com\.au|\blistings?\b/i;

/** True when the text mentions realestate.com.au, domain.com.au or a listing. */
export function briefMentionsListing(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => Boolean(t && MENTION.test(t)));
}
