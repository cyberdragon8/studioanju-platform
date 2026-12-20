import { describe, expect, it } from "vitest";
import { pictureBlobPath, planPictureCopies } from "@/lib/catalogue/pictures";
import { choosePagesToRead, pageChoiceText, splitUnchanged, type KnownPage } from "@/lib/scraping/differential";
import { latestRound, runFigures, type RoundRun } from "@/lib/scraping/rounds";
import { isFirstSundayNight, wantsFullRead } from "@/lib/scraping/schedule";
import { parseShopifyProducts } from "@/lib/scraping/shopify";
import { parseSitemapEntries } from "@/lib/scraping/site";

// Brisbane is UTC+10 all year. 2026-12-20 is a Sunday.
const bne = (local: string) => new Date(`${local}+10:00`);
const now = bne("2026-12-20T22:00:00");
const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
const url = (slug: string) => `https://domo.example/products/${slug}`;

describe("reading the sitemap's lastmod", () => {
  it("reads each page's address and lastmod, and ignores pictures and bad dates", () => {
    const xml = `<urlset>
      <url><loc>${url("a")}</loc><lastmod>2026-12-18T09:30:00+10:00</lastmod><image:image><image:loc>https://cdn/x.jpg</image:loc></image:image></url>
      <url><loc>${url("b")}</loc><lastmod>2026-12-01</lastmod></url>
      <url><loc>${url("c")}</loc></url>
      <url><loc>${url("d")}</loc><lastmod>soon</lastmod></url>
    </urlset>`;
    expect(parseSitemapEntries(xml)).toEqual([
      { url: url("a"), lastmod: "2026-12-17T23:30:00.000Z" },
      { url: url("b"), lastmod: "2026-12-01T00:00:00.000Z" },
      { url: url("c"), lastmod: null },
      { url: url("d"), lastmod: null },
    ]);
  });
});

describe("choosing which product pages to read", () => {
  const known = new Map<string, KnownPage>([
    ["https://domo.example/products/old", { lastmod: daysAgo(40), lastReadAt: daysAgo(7) }],
    ["https://domo.example/products/edited", { lastmod: daysAgo(40), lastReadAt: daysAgo(7) }],
    ["https://domo.example/products/failed-last-time", { lastmod: null, lastReadAt: null }],
  ]);

  it("reads new pages and pages changed since our last read, and skips the rest", () => {
    const choice = choosePagesToRead(
      [
        { url: url("old"), lastmod: daysAgo(40).toISOString() },
        { url: url("edited"), lastmod: daysAgo(2).toISOString() },
        { url: url("brand-new"), lastmod: daysAgo(1).toISOString() },
        { url: url("failed-last-time"), lastmod: daysAgo(30).toISOString() },
      ],
      known,
      { full: false, now },
    );
    expect(choice.read).toEqual([url("brand-new"), url("failed-last-time"), url("edited")]);
    expect(choice.skipped).toEqual([url("old")]);
    expect(choice.counts).toEqual({ new: 2, changed: 1, rolling: 0, unchanged: 1 });
    expect(pageChoiceText(choice, false)).toBe("Checked 4 pages in the sitemap: 2 new, 1 changed, 1 unchanged. Reading 3 pages.");
  });

  it("reads a page again when its product is marked discontinued", () => {
    const choice = choosePagesToRead([{ url: url("old"), lastmod: daysAgo(40).toISOString() }], known, { full: false, now, discontinued: new Set([url("old")]) });
    expect(choice.read).toEqual([url("old")]);
  });

  it("reads every page on a full refresh", () => {
    const choice = choosePagesToRead(
      [
        { url: url("old"), lastmod: daysAgo(40).toISOString() },
        { url: url("brand-new"), lastmod: null },
      ],
      known,
      { full: true, now },
    );
    expect(choice.read).toEqual([url("brand-new"), url("old")]);
    expect(choice.skipped).toEqual([]);
  });
});

describe("the rolling slice for sitemaps with no lastmod", () => {
  // 20 known pages, read 7 to 26 days ago, and 2 new ones. None give a lastmod.
  const known = new Map<string, KnownPage>(Array.from({ length: 20 }, (_, i) => [url(`p${i}`), { lastmod: null, lastReadAt: daysAgo(7 + i) }]));
  const listed = [...Array.from({ length: 20 }, (_, i) => ({ url: url(`p${i}`), lastmod: null })), { url: url("new-1"), lastmod: null }, { url: url("new-2"), lastmod: null }];

  it("reads the new pages and the quarter of known pages read longest ago", () => {
    const choice = choosePagesToRead(listed, known, { full: false, now });
    expect(choice.counts).toEqual({ new: 2, changed: 0, rolling: 5, unchanged: 15 });
    expect(choice.read).toEqual([url("new-1"), url("new-2"), url("p19"), url("p18"), url("p17"), url("p16"), url("p15")]);
  });

  it("checks every known page within four weekly runs", () => {
    const records = new Map(known);
    const checked = new Set<string>();
    let at = now;
    for (let week = 0; week < 4; week++) {
      const choice = choosePagesToRead(listed.slice(0, 20), records, { full: false, now: at });
      for (const page of choice.read) {
        checked.add(page);
        records.set(page, { lastmod: null, lastReadAt: at });
      }
      at = new Date(at.getTime() + 7 * 24 * 60 * 60 * 1000);
    }
    expect(checked.size).toBe(20);
  });

  it("leaves pages read in the last six days alone, so a nightly schedule does not read them every night", () => {
    const fresh = new Map<string, KnownPage>(Array.from({ length: 8 }, (_, i) => [url(`p${i}`), { lastmod: null, lastReadAt: daysAgo(1) }]));
    const choice = choosePagesToRead(Array.from({ length: 8 }, (_, i) => ({ url: url(`p${i}`), lastmod: null })), fresh, { full: false, now });
    expect(choice.read).toEqual([]);
    expect(choice.counts.unchanged).toBe(8);
  });
});

describe("skipping unchanged Shopify products", () => {
  const feed = (updatedAt: string, price: string, available = true) =>
    parseShopifyProducts({ products: [{ id: 1, handle: "linen-sofa", title: "Linen Sofa", updated_at: updatedAt, variants: [{ id: 11, title: "Default Title", price, available }] }] }, "https://shop.example")[0];

  it("gives each product a version from its updated_at and its prices and stock", () => {
    const base = feed("2026-12-01T10:00:00+10:00", "3499.00");
    expect(base.sourceVersion).toMatch(/^2026-12-01T10:00:00\+10:00#[0-9a-f]{12}$/);
    expect(feed("2026-12-01T10:00:00+10:00", "3499.00").sourceVersion).toBe(base.sourceVersion);
    expect(feed("2026-12-08T10:00:00+10:00", "3499.00").sourceVersion).not.toBe(base.sourceVersion);
    // Stock changes do not always move updated_at, so the fingerprint catches them.
    expect(feed("2026-12-01T10:00:00+10:00", "3499.00", false).sourceVersion).not.toBe(base.sourceVersion);
    expect(feed("2026-12-01T10:00:00+10:00", "3299.00").sourceVersion).not.toBe(base.sourceVersion);
  });

  it("skips products whose version matches what we saved", () => {
    const found = [
      { externalId: "same", sourceVersion: "v1" },
      { externalId: "moved", sourceVersion: "v2" },
      { externalId: "brand-new", sourceVersion: "v1" },
      { externalId: "was-discontinued", sourceVersion: "v1" },
      { externalId: "never-versioned", sourceVersion: "v1" },
      { externalId: "no-version-in-feed", sourceVersion: null },
    ];
    const stored = new Map([
      ["same", { sourceVersion: "v1", discontinuedAt: null }],
      ["moved", { sourceVersion: "v1", discontinuedAt: null }],
      ["was-discontinued", { sourceVersion: "v1", discontinuedAt: daysAgo(3) }],
      ["never-versioned", { sourceVersion: null, discontinuedAt: null }],
      ["no-version-in-feed", { sourceVersion: null, discontinuedAt: null }],
    ]);
    const { save, unchanged } = splitUnchanged(found, stored, false);
    expect(unchanged.map((p) => p.externalId)).toEqual(["same"]);
    expect(save.map((p) => p.externalId)).toEqual(["moved", "brand-new", "was-discontinued", "never-versioned", "no-version-in-feed"]);
    expect(splitUnchanged(found, stored, true).unchanged).toEqual([]);
  });
});

describe("reusing pictures we already hold", () => {
  it("names a stored picture after its address, so one address is one file", () => {
    const a = pictureBlobPath("studio-1", "https://cdn.example/sofa.jpg", "jpg");
    expect(a).toMatch(/^studios\/studio-1\/products\/src-[0-9a-f]{32}\.jpg$/);
    expect(pictureBlobPath("studio-1", "https://cdn.example/sofa.jpg", "jpg")).toBe(a);
    expect(pictureBlobPath("studio-1", "https://cdn.example/chair.jpg", "jpg")).not.toBe(a);
  });

  it("never downloads a picture address another product already holds, and downloads each new one once", () => {
    const plan = planPictureCopies(
      [
        { id: "p1", imageUrl: "https://cdn.example/sofa.jpg" },
        { id: "p2", imageUrl: "https://cdn.example/chair.jpg" },
        { id: "p3", imageUrl: "https://cdn.example/chair.jpg" },
      ],
      [{ imageUrl: "https://cdn.example/sofa.jpg", imageBlobPathname: "studios/s/products/old.jpg", imageContentType: "image/jpeg" }],
    );
    expect(plan.reuse).toEqual([{ id: "p1", imageBlobPathname: "studios/s/products/old.jpg", imageContentType: "image/jpeg" }]);
    expect(plan.fetch).toEqual([{ imageUrl: "https://cdn.example/chair.jpg", ids: ["p2", "p3"] }]);
  });
});

describe("the monthly full check", () => {
  it("falls on the first Sunday night of the month, including the early hours of Monday", () => {
    expect(isFirstSundayNight(bne("2027-01-03T22:00:00"))).toBe(true);
    expect(isFirstSundayNight(bne("2027-01-04T02:15:00"))).toBe(true);
    expect(isFirstSundayNight(bne("2026-12-06T23:00:00"))).toBe(true);
    // 20 December is the third Sunday.
    expect(isFirstSundayNight(bne("2026-12-20T22:00:00"))).toBe(false);
    expect(isFirstSundayNight(bne("2027-01-10T22:00:00"))).toBe(false);
    // A Monday that is the first of the month, in the evening, is not Sunday night.
    expect(isFirstSundayNight(bne("2027-02-01T22:00:00"))).toBe(false);
  });

  it("reads everything on the first Sunday, or when the last full read is over five weeks old", () => {
    expect(wantsFullRead(bne("2027-01-03T22:00:00"), daysAgo(1))).toBe(true);
    expect(wantsFullRead(now, daysAgo(14))).toBe(false);
    expect(wantsFullRead(now, daysAgo(36))).toBe(true);
    expect(wantsFullRead(now, null)).toBe(true);
  });
});

describe("run figures", () => {
  it("reads like Domo: 12 new, 30 changed, 840 unchanged", () => {
    expect(runFigures({ productsNew: 12, productsChanged: 30, productsUnchanged: 840, pricesChanged: 1, discontinued: 2 })).toBe("12 new, 30 changed, 840 unchanged, 1 price change, 2 possibly discontinued");
  });

  it("marks a round as a full refresh when its runs were", () => {
    const base: RoundRun = { id: "r1", supplierId: "a", supplierName: "Domo", trigger: "update_all:x", status: "succeeded", startedAt: now, finishedAt: now, productsNew: 12, productsChanged: 30, productsUnchanged: 840, pricesChanged: 0, discontinued: 0, pagesFetched: 50, fullRefresh: true, error: null };
    const round = latestRound([base])!;
    expect(round.full).toBe(true);
    expect(round.productsUnchanged).toBe(840);
  });
});
