import type { TrendRegion, TrendSourceKind } from "@/lib/db/schema/trends";

// The sources every studio starts with, from the research in docs/research/interior-design-media.md: its Top 10 To
// Follow First, then the other strong entries. Seeded into trend_sources the first time the Trends page opens (and
// before the monthly job), so a studio can switch each on or off and add its own.
//
// A feed address is given only for an official RSS or Atom feed that was fetched live on 21 December 2026 and
// returned recent items, with the site's robots.txt allowing it. Sources without one are reference links: an admin
// can add a short note on what they read, or upload a forecast the studio owns a copy of. Checked and left as
// reference links: est living (did not answer), The Local Project and Vogue Living (refuse automated readers),
// Habitus (no feed), Indesignlive (its feed is gone), Interior Design (its feed is empty), Australian House & Garden
// (its own feed address repeats the whole Homes To Love feed, which is listed on its own), and every forecast.

export type SourceSeed = { key: string; name: string; region: TrendRegion; kind: TrendSourceKind; website: string; feedUrl: string | null; enabled: boolean; notes: string };

export const SOURCE_SEEDS: SourceSeed[] = [
  // The Top 10 To Follow First.
  { key: "est-living", name: "est living", region: "AU", kind: "website", website: "https://estliving.com", feedUrl: null, enabled: true, notes: "Top 10. The closest match for neutral, soft contemporary interiors. Weekly newsletter." },
  { key: "belle", name: "Belle", region: "AU", kind: "magazine", website: "https://www.homestolove.com.au/belle/", feedUrl: "https://www.homestolove.com.au/belle/feed/", enabled: true, notes: "Top 10. Sets the bar for high end Australian homes and runs the awards that shape reputations." },
  { key: "the-design-files", name: "The Design Files", region: "AU", kind: "website", website: "https://thedesignfiles.net", feedUrl: "https://thedesignfiles.net/feed/", enabled: true, notes: "Top 10. The biggest Australian design audience, with AU and NZ homes." },
  { key: "habitus", name: "Habitus", region: "AU", kind: "magazine", website: "https://www.habitusliving.com", feedUrl: null, enabled: true, notes: "Top 10. Thoughtful, place based homes across the Indo Pacific. Suits subtropical Brisbane work." },
  { key: "the-local-project", name: "The Local Project", region: "AU", kind: "magazine", website: "https://thelocalproject.com.au", feedUrl: null, enabled: true, notes: "Top 10. Warm minimal studios in print and video." },
  { key: "yellowtrace", name: "Yellowtrace", region: "AU", kind: "website", website: "https://www.yellowtrace.com.au", feedUrl: "https://www.yellowtrace.com.au/feed/", enabled: true, notes: "Top 10. Daily, edited and design literate, and it publishes Brisbane homes." },
  { key: "dezeen-interiors", name: "Dezeen Interiors", region: "EU", kind: "website", website: "https://www.dezeen.com/interiors/", feedUrl: "https://www.dezeen.com/interiors/feed/", enabled: true, notes: "Top 10. One daily global feed of interiors news." },
  { key: "ark-journal", name: "Ark Journal", region: "EU", kind: "magazine", website: "https://www.ark-journal.com", feedUrl: "https://www.ark-journal.com/feed/", enabled: true, notes: "Top 10. The best European reference for tactile, neutral, Scandinavian soft minimalism." },
  { key: "australian-house-and-garden", name: "Australian House & Garden", region: "AU", kind: "magazine", website: "https://www.homestolove.com.au/australian-house-and-garden/", feedUrl: null, enabled: true, notes: "Top 10. The largest homes audience in Australia, so the best sign of what clients will ask for. Its stories come through Homes To Love." },
  { key: "dulux-forecast", name: "Dulux Colour Forecast 2027", region: "AU", kind: "forecast", website: "https://www.dulux.com.au/colour/colour-trends/2027-forecast/", feedUrl: null, enabled: true, notes: "Top 10. Australian colours with the Sensory palette for neutral schemes. Upload the forecast pages you have." },

  // Other strong sources in Australia.
  { key: "homes-to-love", name: "Homes To Love", region: "AU", kind: "website", website: "https://www.homestolove.com.au", feedUrl: "https://www.homestolove.com.au/feed/", enabled: false, notes: "Are Media's homes site, which carries Australian House & Garden. Also travel and lifestyle, so off to start." },
  { key: "home-beautiful", name: "Home Beautiful", region: "AU", kind: "magazine", website: "https://www.homebeautiful.com.au", feedUrl: "https://www.homebeautiful.com.au/feed/", enabled: true, notes: "Mainstream Australian homes and decorating." },
  { key: "interiorsau", name: "InteriorsAu", region: "AU", kind: "magazine", website: "https://architectureau.com/interiorsau/", feedUrl: "https://architectureau.com/interiorsau/rss.xml", enabled: true, notes: "Australian interiors from Architecture Media." },
  { key: "houses", name: "Houses", region: "AU", kind: "magazine", website: "https://architectureau.com/houses/", feedUrl: "https://architectureau.com/houses/rss.xml", enabled: true, notes: "Architect led Australian homes." },
  { key: "green-magazine", name: "Green Magazine", region: "AU", kind: "magazine", website: "https://greenmagazine.com.au", feedUrl: "https://greenmagazine.com.au/feed", enabled: true, notes: "Sustainable homes, gardens and materials." },
  { key: "design-anthology", name: "Design Anthology", region: "AU", kind: "magazine", website: "https://design-anthology.com", feedUrl: "https://design-anthology.com/feed", enabled: true, notes: "Asia Pacific design, with an Australian edition." },
  { key: "vogue-living", name: "Vogue Living", region: "AU", kind: "magazine", website: "https://www.vogue.com.au/living", feedUrl: null, enabled: true, notes: "Premium Australian interiors. Its site refuses automated readers, so follow by newsletter." },
  { key: "indesignlive", name: "Indesignlive", region: "AU", kind: "website", website: "https://www.indesignlive.com", feedUrl: null, enabled: false, notes: "Commercial and residential design news. Its feed has been taken down." },
  { key: "haymes", name: "Haymes Paint Colour Planet", region: "AU", kind: "forecast", website: "https://www.haymespaint.com.au/pages/colour-planet", feedUrl: null, enabled: true, notes: "Colours made for Australian light. Upload forecast pages you own." },
  { key: "taubmans", name: "Taubmans Colour Trends", region: "AU", kind: "forecast", website: "https://www.taubmans.com.au/colour-trends/down-to-earth", feedUrl: null, enabled: false, notes: "Grounded neutrals and whites." },

  // The United States.
  { key: "elle-decor", name: "Elle Decor", region: "US", kind: "magazine", website: "https://www.elledecor.com", feedUrl: "https://www.elledecor.com/rss/all.xml/", enabled: true, notes: "High end American interiors." },
  { key: "dwell", name: "Dwell", region: "US", kind: "magazine", website: "https://www.dwell.com", feedUrl: "https://www.dwell.com/@dwell/rss", enabled: true, notes: "Modern homes and design." },
  { key: "remodelista", name: "Remodelista", region: "US", kind: "website", website: "https://www.remodelista.com", feedUrl: "https://www.remodelista.com/rss/", enabled: true, notes: "Calm, practical, material led interiors." },
  { key: "domino", name: "Domino", region: "US", kind: "website", website: "https://www.domino.com", feedUrl: "https://www.domino.com/feed/", enabled: true, notes: "Decorating trends that reach clients early." },
  { key: "sight-unseen", name: "Sight Unseen", region: "US", kind: "website", website: "https://www.sightunseen.com", feedUrl: "https://www.sightunseen.com/feed/", enabled: true, notes: "New furniture and object design." },
  { key: "design-milk", name: "Design Milk", region: "US", kind: "website", website: "https://design-milk.com", feedUrl: "https://design-milk.com/feed/", enabled: true, notes: "New products and furniture launches." },
  { key: "leibal", name: "Leibal", region: "US", kind: "website", website: "https://leibal.com", feedUrl: "https://leibal.com/feed/", enabled: true, notes: "Minimal design and interiors." },
  { key: "architectural-digest", name: "Architectural Digest", region: "US", kind: "magazine", website: "https://www.architecturaldigest.com", feedUrl: "https://www.architecturaldigest.com/feed/rss", enabled: false, notes: "The largest design title. Broad, with celebrity homes, so off to start." },
  { key: "interior-design", name: "Interior Design", region: "US", kind: "magazine", website: "https://interiordesign.net", feedUrl: null, enabled: false, notes: "Trade title. Its feed answers but is empty." },
  { key: "pantone", name: "Pantone Colour of the Year", region: "US", kind: "forecast", website: "https://www.pantone.com/color-of-the-year", feedUrl: null, enabled: true, notes: "The most covered colour announcement each year. Useful for accents, not paint." },
  { key: "pinterest-predicts", name: "Pinterest Predicts", region: "Global", kind: "forecast", website: "https://business.pinterest.com/pinterest-predicts/", feedUrl: null, enabled: true, notes: "Yearly trends from search data, such as bare plaster, stone and patina." },

  // Europe, the UK and Scandinavia.
  { key: "world-of-interiors", name: "The World of Interiors", region: "EU", kind: "magazine", website: "https://www.worldofinteriors.com", feedUrl: "https://www.worldofinteriors.com/feed/rss", enabled: true, notes: "Rich, collected European interiors." },
  { key: "livingetc", name: "Livingetc", region: "EU", kind: "magazine", website: "https://www.livingetc.com", feedUrl: "https://www.livingetc.com/feeds.xml", enabled: true, notes: "Modern UK interiors and trend pieces." },
  { key: "house-and-garden-uk", name: "House & Garden UK", region: "EU", kind: "magazine", website: "https://www.houseandgarden.co.uk", feedUrl: "https://www.houseandgarden.co.uk/feed/rss", enabled: true, notes: "Classic and contemporary British interiors." },
  { key: "minimalissimo", name: "Minimalissimo", region: "EU", kind: "website", website: "https://minimalissimo.com", feedUrl: "https://minimalissimo.com/feed/", enabled: true, notes: "Minimal architecture, interiors and objects." },
  { key: "wallpaper", name: "Wallpaper*", region: "EU", kind: "magazine", website: "https://www.wallpaper.com", feedUrl: "https://www.wallpaper.com/feeds.xml", enabled: false, notes: "Design, architecture and culture. Broad, so off to start." },
  { key: "designboom", name: "designboom", region: "EU", kind: "website", website: "https://www.designboom.com", feedUrl: "https://www.designboom.com/feed/", enabled: false, notes: "Architecture and design news. Mostly buildings, so off to start." },
];

/** The keys of every seed, for telling a seeded source from one the studio added. */
export const SEED_KEYS = new Set(SOURCE_SEEDS.map((s) => s.key));
export const isSeedKey = (key: string) => SEED_KEYS.has(key);

export const regionLabels: Record<TrendRegion, string> = { AU: "Australia", US: "United States", EU: "Europe and UK", Global: "Global" };
export const sourceKindLabels: Record<TrendSourceKind, string> = { magazine: "Magazine", website: "Website", forecast: "Colour Forecast", fair: "Fair" };
