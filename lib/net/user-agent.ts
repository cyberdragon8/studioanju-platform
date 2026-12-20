// How the platform introduces itself when it reads other websites: supplier product pages and feeds, supplier
// logos, picture copies, inspiration pages and pin boards. A plain, honest bot name that does not name the studio
// or the platform. It says "compatible" and names itself, so it never passes for a person's browser. It is the same
// for every request and is never changed per site, and requests are never routed to hide where they come from.
export const BOT_NAME = "CatalogueReader";
export const BOT_USER_AGENT = `Mozilla/5.0 (compatible; ${BOT_NAME}/1.0)`;

// Robots rules written for the name the reader used before keep applying, so a site that turned the old name away
// still is. StudioAnju-FeedReader was the trend feed collector's name.
export const EARLIER_BOT_NAMES = ["StudioAnjuBot", "StudioAnju-FeedReader"] as const;
