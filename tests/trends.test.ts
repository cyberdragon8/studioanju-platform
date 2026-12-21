import { describe, expect, it } from "vitest";
import { compareFused, fuseRanks, type RankedList } from "@/lib/catalogue/match-rank";
import { suggestFinishes, type SuggestFinish } from "@/lib/finishes/suggest";
import { colourDistance } from "@/lib/trends/colour";
import { estimateBriefCostUsd, TYPICAL_BRIEF_USD } from "@/lib/trends/cost";
import { itemKey, parseFeed, STORED_FEED_FIELDS, toStoredItem } from "@/lib/trends/feed";
import { momentumTable } from "@/lib/trends/history";
import { robotsAllows } from "@/lib/trends/robots";
import { distinctSources, sourceHue, sourceInitials, sourceRefs } from "@/lib/trends/source-mark";
import {
  activeBrief,
  applyTrendTerm,
  buildTrendContext,
  canApproveBrief,
  canEditBrief,
  capFor,
  DEFAULT_TREND_SETTINGS,
  finishTrendScore,
  isFirstOfMonthInBrisbane,
  MAX_TREND_CAP,
  momentumOf,
  monthOf,
  nudgeFit,
  sameTheme,
  themeKey,
  themeStrength,
  themesInUse,
  trendChip,
  trendScore,
  trendTerm,
  trendUseFor,
  type ScoringTheme,
  type TrendSettings,
} from "@/lib/trends/rules";
import { countSignals, groupAgreement } from "@/lib/trends/signal-counts";
import { schemeNoteText, schemeThemes } from "@/lib/trends/scheme-note";
import { SOURCE_SEEDS } from "@/lib/trends/sources";

const theme = (over: Partial<ScoringTheme> = {}): ScoringTheme => ({
  id: "t1",
  name: "Warm Clay Neutrals",
  kind: "colour",
  momentum: "rising",
  confidence: 0.8,
  colourHex: "#b8876b",
  attributes: { materials: ["terracotta"], colourFamilies: ["orange", "brown"], styles: ["organic modern"], words: ["clay"] },
  ...over,
});

const lists: RankedList[] = [
  { signal: "image", ids: ["a", "b", "c", "d", "e"] },
  { signal: "text", ids: ["c", "a", "f", "b"] },
  { signal: "keyword", ids: ["f", "e"] },
];

const on: TrendSettings = { ...DEFAULT_TREND_SETTINGS, useProducts: true, useFinishes: true };

describe("trends off means identical ranking", () => {
  it("returns the very same ranked array when there is no trend, no scores or no cap", () => {
    const fused = fuseRanks(lists);
    expect(applyTrendTerm(fused, null, 0.3, compareFused)).toBe(fused);
    expect(applyTrendTerm(fused, undefined, 0.3, compareFused)).toBe(fused);
    expect(applyTrendTerm(fused, new Map(), 0.3, compareFused)).toBe(fused);
    expect(applyTrendTerm(fused, new Map([["a", 1]]), 0, compareFused)).toBe(fused);
  });

  it("keeps exactly the same order and scores when every trend score is zero", () => {
    const fused = fuseRanks(lists);
    const zero = new Map(fused.map((f) => [f.id, 0]));
    expect(applyTrendTerm(fused, zero, 0.3, compareFused)).toEqual(fused);
  });

  it("gives no trend context at all for every way trends can be off", () => {
    const themes = [theme()];
    const brief = { id: "b1" };
    expect(buildTrendContext({ ready: false, settings: on, projectMode: "on", use: "products", brief, themes })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: on, projectMode: null, use: "products", brief: null, themes })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: DEFAULT_TREND_SETTINGS, projectMode: null, use: "products", brief, themes })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: DEFAULT_TREND_SETTINGS, projectMode: "default", use: "finishes", brief, themes })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: on, projectMode: "off", use: "products", brief, themes })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: on, projectMode: null, use: "products", brief, themes: [] })).toBeNull();
    expect(buildTrendContext({ ready: true, settings: { ...on, excludeFading: true }, projectMode: null, use: "products", brief, themes: [theme({ momentum: "fading" })] })).toBeNull();
  });

  it("ships with every switch off and the strength Subtle", () => {
    expect(DEFAULT_TREND_SETTINGS).toEqual({ collect: false, useProducts: false, useFinishes: false, strength: "subtle", excludeFading: false });
    expect(trendUseFor(null, null, "products")).toBe(false);
    expect(trendUseFor(undefined, "default", "finishes")).toBe(false);
  });

  it("suggests the same finishes in the same order with no trend context", () => {
    const library: SuggestFinish[] = [
      { id: "1", kind: "paint", name: "Natural White", brand: "Dulux", code: null, colourHex: "#efe9df", finish: "matt", tags: [] },
      { id: "2", kind: "paint", name: "Terracotta Dust", brand: null, code: null, colourHex: "#b8876b", finish: null, tags: ["clay"] },
      { id: "3", kind: "tile", name: "Zellige Green", brand: null, code: null, colourHex: "#5f7350", finish: "gloss", tags: [] },
      { id: "4", kind: "timber", name: "Oak Floor", brand: null, code: null, colourHex: "#c8a46e", finish: null, tags: ["oak"] },
    ];
    const style = { palette: [{ hex: "#efe9df", name: "warm white" }], materials: ["oak"], keywords: ["calm"], avoid: [] };
    const plain = suggestFinishes(library, { location: "Walls", style });
    expect(suggestFinishes(library, { location: "Walls", style, trend: null })).toEqual(plain);
    expect(plain.every((s) => s.trend === null)).toBe(true);
  });

  it("leaves a fit score as it is with no trend", () => {
    expect(nudgeFit(72, 0, 0.3)).toBe(72);
    expect(nudgeFit(72, 0.9, 0)).toBe(72);
  });
});

describe("cap enforcement", () => {
  it("caps the cap at 10, 20 and 30 percent", () => {
    expect(capFor("subtle")).toBe(0.1);
    expect(capFor("balanced")).toBe(0.2);
    expect(capFor("strong")).toBe(0.3);
    expect(capFor(null)).toBe(0.1);
  });

  it("never lets the trend term pass the cap share of a result's own score, whatever the inputs", () => {
    for (const base of [0.001, 0.02, 0.5, 3]) {
      for (const trend of [0, 0.4, 1, 7, Number.NaN, -2]) {
        for (const cap of [0.1, 0.2, 0.3, 0.9, -1]) {
          const term = trendTerm(base, trend, cap);
          expect(term).toBeGreaterThanOrEqual(0);
          expect(term).toBeLessThanOrEqual(Math.min(MAX_TREND_CAP, Math.max(0, cap)) * base + 1e-12);
        }
      }
    }
    expect(trendTerm(0, 1, 0.3)).toBe(0);
  });

  it("only reorders what was already found, and lifts nothing past its cap", () => {
    const fused = fuseRanks(lists);
    const scores = new Map(fused.map((f) => [f.id, 1]));
    scores.set("not-found", 1);
    const out = applyTrendTerm(fused, scores, 0.3, compareFused);
    expect(out.map((r) => r.id).sort()).toEqual(fused.map((r) => r.id).sort());
    for (const r of out) {
      const before = fused.find((f) => f.id === r.id)!;
      expect(r.score).toBeLessThanOrEqual(before.score * 1.3 + 1e-12);
    }
  });

  it("lets a strong trend move a close result up, but not a far one", () => {
    const ranked = [
      { id: "top", score: 1, ranks: { image: 1 } },
      { id: "near", score: 0.95, ranks: { image: 2 } },
      { id: "far", score: 0.5, ranks: { image: 3 } },
    ];
    const out = applyTrendTerm(ranked, new Map([["near", 1], ["far", 1]]), 0.1, compareFused);
    expect(out.map((r) => r.id)).toEqual(["near", "top", "far"]);
  });

  it("keeps a nudged fit score within the cap and never above 100", () => {
    expect(nudgeFit(80, 1, 0.1)).toBe(88);
    expect(nudgeFit(95, 1, 0.3)).toBe(100);
    expect(nudgeFit(50, 1, 0.9)).toBe(65);
  });
});

describe("trend scores", () => {
  it("scores a product on its likeness to a theme and its words", () => {
    const strong = trendScore([theme()], { text: "terracotta clay lamp", colourFamilies: ["orange"], styles: ["organic modern"], similarity: { t1: 0.62 } });
    const weak = trendScore([theme()], { text: "chrome stool", colourFamilies: ["grey"], styles: [], similarity: { t1: 0.2 } });
    expect(strong.score).toBeGreaterThan(0.5);
    expect(weak.score).toBe(0);
    expect(trendChip(strong)).toEqual({ label: "On Trend", reason: "On trend: warm clay neutrals, rising" });
    expect(trendChip(weak)).toBeNull();
  });

  it("weights a fading theme below a rising one", () => {
    const c = { text: "terracotta", colourFamilies: ["orange"], styles: [], similarity: { t1: 0.5 } };
    expect(trendScore([theme({ momentum: "fading" })], c).score).toBeLessThan(trendScore([theme()], c).score);
    expect(themesInUse([theme({ momentum: "fading" }), theme({ id: "t2" })], true).map((t) => t.id)).toEqual(["t2"]);
  });

  it("matches a finish by colour when it has no vector", () => {
    expect(colourDistance("#b8876b", "#b8876b")).toBe(0);
    const near = finishTrendScore([theme()], { name: "Clay Pot", kind: "paint", colourHex: "#b48a6e" });
    const far = finishTrendScore([theme()], { name: "Ice Blue", kind: "paint", colourHex: "#a8d0e6" });
    expect(near.score).toBeGreaterThan(far.score);
  });
});

describe("momentum", () => {
  const snap = (name: string, strength: number, kind: ScoringTheme["kind"] = "colour") => ({ name, kind, strength });

  it("is Steady for a first brief, with nothing to compare", () => {
    expect(momentumOf(snap("Herbal Greens", 0.7), [])).toBe("steady");
  });

  it("is Rising for a theme not in any earlier brief", () => {
    expect(momentumOf(snap("Herbal Greens", 0.4), [[snap("Warm Clay Neutrals", 0.6)]])).toBe("rising");
  });

  it("compares with the last brief the theme was in", () => {
    expect(momentumOf(snap("Warm Clay Neutrals", 0.8), [[snap("warm clay neutral", 0.5)]])).toBe("rising");
    expect(momentumOf(snap("Warm Clay Neutrals", 0.3), [[snap("Warm Clay Neutrals", 0.6)]])).toBe("fading");
    expect(momentumOf(snap("Warm Clay Neutrals", 0.55), [[snap("Warm Clay Neutrals", 0.6)]])).toBe("steady");
    expect(momentumOf(snap("Warm Clay Neutrals", 0.8), [[snap("Other", 0.5)], [snap("Warm Clay Neutrals", 0.5)]])).toBe("rising");
  });

  it("is Fading when it weakens a little every month", () => {
    expect(momentumOf(snap("Boucle", 0.5, "material"), [[snap("Boucle", 0.55, "material")], [snap("Boucle", 0.6, "material")]])).toBe("fading");
  });

  it("treats near names and near vectors as the same theme", () => {
    expect(themeKey("Warm Clay Neutrals")).toBe(themeKey("neutrals, warm clay"));
    expect(sameTheme(snap("Soft Curves", 0, "form"), snap("Curves Soft", 0, "form"))).toBe(true);
    expect(sameTheme({ ...snap("Olive", 0), embedding: [1, 0, 0] }, { ...snap("Sage", 0), embedding: [0.99, 0.05, 0] })).toBe(true);
    expect(sameTheme(snap("Olive Green", 0), snap("Travertine", 0, "material"))).toBe(false);
  });

  it("works out strength from the evidence", () => {
    expect(themeStrength({ feedItems: 0, totalFeedItems: 0, firstParty: 0, firstPartyTotal: 0, confidence: 0 })).toBe(0);
    expect(themeStrength({ feedItems: 20, totalFeedItems: 200, firstParty: 40, firstPartyTotal: 100, confidence: 1 })).toBe(1);
  });

  it("lays out momentum across months, one brief a month", () => {
    const table = momentumTable([
      { id: "3", month: "2026-12-01", themes: [{ name: "Warm Clay Neutrals", kind: "colour", momentum: "rising", strength: 0.8 }] },
      { id: "2b", month: "2026-11-01", themes: [{ name: "Ignored Draft", kind: "mood", momentum: "steady", strength: 0.4 }] },
      { id: "2", month: "2026-11-01", themes: [] },
      { id: "1", month: "2026-10-01", themes: [{ name: "warm clay neutral", kind: "colour", momentum: "steady", strength: 0.5 }, { name: "Chrome", kind: "material", momentum: "fading", strength: 0.2 }] },
    ]);
    expect(table.months).toEqual(["2026-12-01", "2026-11-01", "2026-10-01"]);
    expect(table.rows[0].name).toBe("Warm Clay Neutrals");
    expect(table.rows[0].cells.map((c) => c?.momentum ?? null)).toEqual(["rising", null, "steady"]);
  });
});

describe("approval gating", () => {
  const b = (id: string, status: "making" | "draft" | "approved" | "failed", month: string, approvedAt: string | null = null) => ({ id, status, month, approvedAt: approvedAt ? new Date(approvedAt) : null, createdAt: new Date(`${month}T00:00:00Z`) });

  it("only ever picks the latest approved brief", () => {
    expect(activeBrief([b("1", "draft", "2026-12-01"), b("2", "failed", "2026-12-01"), b("3", "making", "2026-12-01")])).toBeNull();
    expect(activeBrief([b("new-draft", "draft", "2026-12-01"), b("old", "approved", "2026-10-01", "2026-10-02"), b("nov", "approved", "2026-11-01", "2026-11-02")])?.id).toBe("nov");
    // Approval without a date is not an approval.
    expect(activeBrief([b("odd", "approved", "2026-12-01")])).toBeNull();
  });

  it("lets only a draft be changed, and only a draft with themes be approved", () => {
    expect(canEditBrief("draft")).toBe(true);
    for (const s of ["approved", "making", "failed"] as const) expect(canEditBrief(s)).toBe(false);
    expect(canApproveBrief("draft", 3)).toBe(true);
    expect(canApproveBrief("draft", 0)).toBe(false);
    expect(canApproveBrief("approved", 3)).toBe(false);
  });

  it("uses the approved brief's themes only once a switch is on", () => {
    const ctx = buildTrendContext({ ready: true, settings: { ...on, strength: "balanced" }, projectMode: null, use: "products", brief: { id: "approved" }, themes: [theme()] });
    expect(ctx).toEqual({ briefId: "approved", strength: "balanced", cap: 0.2, themes: [theme()] });
  });
});

describe("per project override", () => {
  it("Off always wins, On always uses trends, Studio Default follows the studio", () => {
    expect(trendUseFor(on, "off", "products")).toBe(false);
    expect(trendUseFor(on, "off", "finishes")).toBe(false);
    expect(trendUseFor(DEFAULT_TREND_SETTINGS, "on", "products")).toBe(true);
    expect(trendUseFor(DEFAULT_TREND_SETTINGS, "on", "finishes")).toBe(true);
    expect(trendUseFor({ ...DEFAULT_TREND_SETTINGS, useProducts: true }, "default", "products")).toBe(true);
    expect(trendUseFor({ ...DEFAULT_TREND_SETTINGS, useProducts: true }, "default", "finishes")).toBe(false);
    expect(trendUseFor({ ...DEFAULT_TREND_SETTINGS, useFinishes: true }, null, "finishes")).toBe(true);
  });
});

describe("feed item storage keeps only allowed fields", () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Design Site</title>
    <item>
      <title><![CDATA[Warm clay tones are back &#8211; here&#8217;s how]]></title>
      <link>https://example.com/clay?utm=1&amp;x=2</link>
      <guid>https://example.com/?p=1</guid>
      <pubDate>Thu, 17 Dec 2026 01:10:46 +0000</pubDate>
      <dc:creator>A Writer</dc:creator>
      <category>Colour</category>
      <media:content url="https://example.com/photo.jpg" />
      <description><![CDATA[<p><img src="https://example.com/photo.jpg" alt="room"/>Clay, terracotta and sand are leading the new season.</p>]]></description>
      <content:encoded><![CDATA[<p>THE WHOLE ARTICLE TEXT, which must never be kept.</p>]]></content:encoded>
    </item>
    <item><title>No link here</title></item>
  </channel></rss>`;

  it("keeps only the headline, link, date, source, summary and its key", () => {
    const items = parseFeed(rss).map((r) => toStoredItem(r, { key: "design-site", name: "Design Site" }));
    expect(items[1]).toBeNull();
    const item = items[0]!;
    expect(Object.keys(item).sort()).toEqual([...STORED_FEED_FIELDS].sort());
    expect(item.title).toBe("Warm clay tones are back, here’s how");
    expect(item.url).toBe("https://example.com/clay?utm=1&x=2");
    expect(item.publishedAt?.toISOString()).toBe("2026-12-17T01:10:46.000Z");
    expect(item.summary).toBe("Clay, terracotta and sand are leading the new season.");
    expect(item.source).toBe("Design Site");
    const all = JSON.stringify(item);
    for (const dropped of ["WHOLE ARTICLE", "photo.jpg", "A Writer", "Colour", "<p>", "img"]) expect(all).not.toContain(dropped);
  });

  it("cuts a long summary short and never keeps a dash", () => {
    const long = parseFeed(`<rss><channel><item><title>T</title><link>https://e.com/a</link><description>${"word ".repeat(400)}a — b</description></item></channel></rss>`);
    const item = toStoredItem(long[0], { key: "k", name: "K" })!;
    expect(item.summary!.length).toBeLessThanOrEqual(364);
    expect(item.summary!.endsWith("...")).toBe(true);
  });

  it("reads Atom feeds too, and only http links", () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom item</title><link rel="alternate" href="https://e.com/atom"/><id>tag:e.com,1</id><updated>2026-12-01T00:00:00Z</updated><summary>Short.</summary><content>Full text</content></entry><entry><title>Bad</title><link href="javascript:alert(1)"/></entry></feed>`;
    const items = parseFeed(atom).map((r) => toStoredItem(r, { key: "a", name: "A" }));
    expect(items[0]).toMatchObject({ title: "Atom item", url: "https://e.com/atom", summary: "Short." });
    expect(items[1]).toBeNull();
  });

  it("gives the same item the same key every time", () => {
    expect(itemKey("s", "https://e.com/a")).toBe(itemKey("s", "https://e.com/a"));
    expect(itemKey("s", "https://e.com/a")).not.toBe(itemKey("s", "https://e.com/b"));
  });
});

describe("robots.txt", () => {
  it("follows the rules for every robot, longest match first", () => {
    const txt = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /wp-admin/\nDisallow: /private\nAllow: /private/feed\n";
    expect(robotsAllows(txt, "/feed/")).toBe(true);
    expect(robotsAllows(txt, "/wp-admin/x")).toBe(false);
    expect(robotsAllows(txt, "/private/page")).toBe(false);
    expect(robotsAllows(txt, "/private/feed/")).toBe(true);
    expect(robotsAllows(null, "/anything")).toBe(true);
  });

  it("uses our own group when a site names us", () => {
    expect(robotsAllows("User-agent: StudioAnju-FeedReader\nDisallow: /feed\n\nUser-agent: *\nAllow: /", "/feed/")).toBe(false);
    expect(robotsAllows("User-agent: CatalogueReader\nDisallow: /feed\n\nUser-agent: *\nAllow: /", "/feed/")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*.xml$", "/feeds.xml")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*.xml$", "/feeds.xml?x=1")).toBe(true);
  });
});

describe("sources, signals, scheme notes and cost", () => {
  it("seeds the Top 10 and only gives a feed where one was checked", () => {
    expect(new Set(SOURCE_SEEDS.map((s) => s.key)).size).toBe(SOURCE_SEEDS.length);
    expect(SOURCE_SEEDS.filter((s) => s.notes.startsWith("Top 10")).length).toBe(10);
    for (const s of SOURCE_SEEDS) {
      if (s.feedUrl) expect(s.feedUrl.startsWith("https://")).toBe(true);
      if (s.kind === "forecast") expect(s.feedUrl).toBeNull();
    }
  });

  it("counts signals and how they changed", () => {
    const g = countSignals(
      [
        { styles: ["Japandi"], materials: ["oak"], colours: ["beige"] },
        { styles: ["japandi"], materials: ["oak", "Oak"], colours: ["multi"] },
      ],
      [{ styles: ["coastal"], materials: ["oak"], colours: [] }, { styles: [], materials: [], colours: [] }],
    );
    expect(g.total).toBe(2);
    expect(g.styles[0]).toEqual({ name: "japandi", n: 2, change: null });
    expect(g.materials[0]).toEqual({ name: "oak", n: 2, change: 2 });
    expect(g.colours.map((c) => c.name)).toEqual(["beige"]);
    expect(groupAgreement(g, { materials: ["oak"], colourFamilies: [], styles: [], words: [] })).toBe(2);
  });

  it("notes the one or two themes a scheme leans to", () => {
    const themes = [theme(), theme({ id: "t2", name: "Chrome Shine", colourHex: "#c0c0c0", attributes: { materials: ["chrome"], colourFamilies: ["grey"], styles: [], words: [] } })];
    const picked = schemeThemes(themes, { palette: [{ hex: "#b9886a" }], materials: ["terracotta", "linen"], similarity: { t1: 0.55, t2: 0.1 } });
    expect(picked.map((t) => t.id)).toEqual(["t1"]);
    expect(schemeNoteText(picked)).toBe("Leans to this month's trends: warm clay neutrals (rising).");
    expect(schemeNoteText([])).toBeNull();
  });

  it("estimates about seven cents a brief", () => {
    expect(TYPICAL_BRIEF_USD).toBeGreaterThan(0.05);
    expect(TYPICAL_BRIEF_USD).toBeLessThan(0.1);
    expect(estimateBriefCostUsd({ items: 10_000, notes: 0, forecasts: 0, previousThemes: 0 })).toBe(estimateBriefCostUsd({ items: 200, notes: 0, forecasts: 0, previousThemes: 0 }));
  });

  it("runs the monthly job on the first in Brisbane", () => {
    // 8pm UTC on 31 December is 6am on 1 January in Brisbane.
    expect(isFirstOfMonthInBrisbane(new Date("2026-12-31T20:00:00Z"))).toBe(true);
    expect(isFirstOfMonthInBrisbane(new Date("2026-12-30T20:00:00Z"))).toBe(false);
    expect(monthOf(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
  });
});

describe("source marks", () => {
  it("makes up to two initials, skipping small words, numbers and symbols", () => {
    expect(sourceInitials("The Design Files")).toBe("DF");
    expect(sourceInitials("Belle")).toBe("B");
    expect(sourceInitials("est living")).toBe("EL");
    expect(sourceInitials("Australian House & Garden")).toBe("AH");
    expect(sourceInitials("Dulux Colour Forecast 2027")).toBe("DC");
    expect(sourceInitials("Wallpaper*")).toBe("W");
    expect(sourceInitials("The World of Interiors")).toBe("WI");
    expect(sourceInitials("  ")).toBe("?");
  });

  it("gives the same name the same hue every time, ignoring case and spaces", () => {
    expect(sourceHue("Dezeen Interiors")).toBe(sourceHue(" dezeen interiors "));
    expect(Number.isFinite(sourceHue("Ark Journal"))).toBe(true);
  });

  it("lists each cited source once, in the order first cited", () => {
    expect(distinctSources([{ source: "Belle" }, { source: "Dwell" }, { source: "belle" }, { source: " " }])).toEqual(["Belle", "Dwell"]);
  });
});

describe("sourceRefs", () => {
  it("keeps each source once, with its id when any item has it", () => {
    expect(sourceRefs([{ source: "Belle" }, { source: "Dwell", sourceId: "d1" }, { source: "belle", sourceId: "b1" }, { source: " " }])).toEqual([
      { name: "Belle", sourceId: "b1" },
      { name: "Dwell", sourceId: "d1" },
    ]);
  });
});
