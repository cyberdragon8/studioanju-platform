import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));

const { absolutePicture, extraPictures, fullSizePicture, GALLERY_MAX, galleryUrls, htmlGalleryImages, looksLikeProductPicture, pictureKey } = await import("@/lib/scraping/gallery");
const { parseShopifyProducts } = await import("@/lib/scraping/shopify");
const { parseJsonLdProducts } = await import("@/lib/scraping/jsonld");
const { parseMetaProduct } = await import("@/lib/scraping/meta");
const { productPagePictures } = await import("@/lib/scraping/page-pictures");
const { galleryPosition, picturesToCopy, planGallerySync, unusedFiles } = await import("@/lib/catalogue/gallery-plan");
const { allPicturesText, backfillSummary, DEFAULT_PAGE_CAP, driveGalleryBackfill, PAGE_BATCH } = await import("@/lib/catalogue/gallery-backfill-driver");
const { looksLikeChallenge } = await import("@/lib/catalogue/picture-pace");
const { batchWhere, galleryPending, missingOf, missingOutputWhere } = await import("@/lib/catalogue/ingest-plan");
const { fingerprintOf, fingerprintSql } = await import("@/lib/catalogue/knowledge");

const CDN = "https://cdn.shopify.com/s/files/1/0001/products";
const STUDIO = "11111111-1111-4111-8111-111111111111";
const text = (q: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(q).sql;

describe("picture addresses", () => {
  it("treats the same picture at another size as the same picture", () => {
    expect(pictureKey(`${CDN}/chair_800x.jpg?v=1`)).toBe(pictureKey(`${CDN}/chair.jpg?v=2`));
    expect(pictureKey(`${CDN}/chair_800x600_crop_center@2x.jpg`)).toBe(pictureKey(`${CDN}/chair.jpg`));
    expect(pictureKey(`${CDN}/chair_grande.png`)).toBe(pictureKey(`${CDN}/chair.png`));
    expect(pictureKey("https://shop.example.com/wp-content/uploads/sofa-300x300.jpg")).toBe(pictureKey("https://www.shop.example.com/wp-content/uploads/sofa.jpg"));
    expect(pictureKey("https://img.example.com/pic.jpg?width=400&id=7")).toBe(pictureKey("https://img.example.com/pic.jpg?id=7"));
    // A query that finds the picture is part of what makes it different.
    expect(pictureKey("https://img.example.com/get?id=1")).not.toBe(pictureKey("https://img.example.com/get?id=2"));
    expect(pictureKey(`${CDN}/chair-back.jpg`)).not.toBe(pictureKey(`${CDN}/chair.jpg`));
  });

  it("stores Shopify pictures at full size and leaves other sites' addresses alone", () => {
    expect(fullSizePicture(`${CDN}/chair_800x.jpg?v=1&width=800`)).toBe(`${CDN}/chair.jpg?v=1`);
    expect(fullSizePicture("https://shop.example.com/uploads/sofa-300x300.jpg?x=1")).toBe("https://shop.example.com/uploads/sofa-300x300.jpg?x=1");
  });

  it("makes addresses absolute and skips data and non picture addresses", () => {
    expect(absolutePicture("//cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg");
    expect(absolutePicture("/images/a.jpg", "https://shop.example.com/p/one")).toBe("https://shop.example.com/images/a.jpg");
    expect(absolutePicture("data:image/png;base64,AAAA")).toBeNull();
    expect(absolutePicture("javascript:alert(1)")).toBeNull();
    expect(looksLikeProductPicture("https://shop.example.com/assets/logo.svg")).toBe(false);
    expect(looksLikeProductPicture("https://shop.example.com/images/site-logo.png")).toBe(false);
    expect(looksLikeProductPicture("https://shop.example.com/images/flagstone-table.jpg")).toBe(true);
  });

  it("keeps the main picture exactly as given, drops repeats and caps the list at 12", () => {
    const many = Array.from({ length: 20 }, (_, i) => `${CDN}/view-${i}.jpg`);
    const list = galleryUrls([` ${CDN}/hero.jpg?v=9 `, `${CDN}/hero_1024x.jpg?v=9`, ...many]);
    expect(list[0]).toBe(`${CDN}/hero.jpg?v=9`);
    expect(list).toHaveLength(GALLERY_MAX);
    expect(new Set(list.map(pictureKey)).size).toBe(list.length);
    expect(galleryUrls([null, undefined, "", `${CDN}/a.jpg`])).toEqual([`${CDN}/a.jpg`]);
  });

  it("leaves the main picture and its repeats out of the extra pictures", () => {
    expect(extraPictures(`${CDN}/hero.jpg?v=1`, [`${CDN}/hero.jpg?v=1`, `${CDN}/side.jpg`, `${CDN}/hero_800x.jpg`, `${CDN}/back.jpg`])).toEqual([`${CDN}/side.jpg`, `${CDN}/back.jpg`]);
    expect(extraPictures(null, [`${CDN}/a.jpg`])).toEqual([`${CDN}/a.jpg`]);
    expect(extraPictures("x", undefined)).toEqual([]);
  });
});

describe("each import reader returns every picture", () => {
  it("Shopify feed: every image in order, size repeats dropped, main picture unchanged", () => {
    const images = [
      { src: `${CDN}/oak-chair.jpg?v=1700000000` },
      { src: `${CDN}/oak-chair_800x.jpg?v=1700000000` },
      { src: `${CDN}/oak-chair-side.jpg?v=1700000001` },
      { src: `${CDN}/oak-chair-side_grande.jpg?v=1700000001` },
      { src: `${CDN}/oak-chair-detail.png?v=1700000002` },
      ...Array.from({ length: 15 }, (_, i) => ({ src: `${CDN}/oak-chair-room-${i}.jpg?v=1` })),
    ];
    const [p] = parseShopifyProducts({ products: [{ id: 1, handle: "oak-chair", title: "Oak Chair", images, variants: [{ id: 11, price: "450.00" }] }] }, "https://shop.example.com");
    expect(p.imageUrl).toBe(`${CDN}/oak-chair.jpg?v=1700000000`);
    expect(p.imageUrls?.[0]).toBe(p.imageUrl);
    expect(p.imageUrls?.slice(1, 3)).toEqual([`${CDN}/oak-chair-side.jpg?v=1700000001`, `${CDN}/oak-chair-detail.png?v=1700000002`]);
    expect(p.imageUrls).toHaveLength(12);
  });

  it("Shopify feed: a product with no pictures has an empty list", () => {
    const [p] = parseShopifyProducts({ products: [{ id: 1, handle: "a", title: "A", variants: [{ id: 2 }] }] }, "https://shop.example.com");
    expect(p.imageUrl).toBeNull();
    expect(p.imageUrls).toEqual([]);
  });

  it("JSON-LD: an image list and the options' images, main first", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      name: "Linen Sofa",
      url: "https://shop.example.com/p/linen-sofa",
      image: ["/media/sofa-front.jpg", { "@type": "ImageObject", url: "/media/sofa-side.jpg" }, "/media/sofa-front-600x600.jpg"],
      hasVariant: [
        { "@type": "Product", name: "Linen Sofa Sand", sku: "LS-S", image: "/media/sofa-sand.jpg", offers: { price: "2400" } },
        { "@type": "Product", name: "Linen Sofa Grey", sku: "LS-G", image: ["/media/sofa-grey.jpg", "/media/sofa-front.jpg"], offers: { price: "2400" } },
      ],
    })}</script>`;
    const [p] = parseJsonLdProducts(html, "https://shop.example.com/p/linen-sofa");
    expect(p.imageUrl).toBe("https://shop.example.com/media/sofa-front.jpg");
    expect(p.imageUrls).toEqual(["https://shop.example.com/media/sofa-front.jpg", "https://shop.example.com/media/sofa-side.jpg", "https://shop.example.com/media/sofa-sand.jpg", "https://shop.example.com/media/sofa-grey.jpg"]);
  });

  it("preview tags: every og:image, each once", () => {
    const html = `<meta property="og:title" content="Brass Lamp | Shop"><meta property="og:image" content="https://shop.example.com/img/lamp.jpg"><meta property="og:image:secure_url" content="https://shop.example.com/img/lamp.jpg"><meta property="og:image" content="https://shop.example.com/img/lamp-lit.jpg">`;
    const [p] = parseMetaProduct(html, "https://shop.example.com/lamp");
    expect(p.imageUrl).toBe("https://shop.example.com/img/lamp.jpg");
    expect(p.imageUrls).toEqual(["https://shop.example.com/img/lamp.jpg", "https://shop.example.com/img/lamp-lit.jpg"]);
  });

  const page = `<!doctype html><html><head>
    <meta property="og:title" content="Rattan Armchair">
    <meta property="og:image" content="https://shop.example.com/wp-content/uploads/armchair.jpg">
    <script type="application/ld+json">{"@type":"Product","name":"Rattan Armchair","url":"https://shop.example.com/product/rattan-armchair","image":"https://shop.example.com/wp-content/uploads/armchair.jpg","offers":{"price":"890"}}</script>
    </head><body>
    <header><img src="/wp-content/uploads/site-logo.png"></header>
    <div class="woocommerce-product-gallery woocommerce-product-gallery--with-images">
      <div class="woocommerce-product-gallery__image" data-thumb="/wp-content/uploads/armchair-100x100.jpg"><a href="/wp-content/uploads/armchair.jpg"><img src="/wp-content/uploads/armchair-600x600.jpg" data-large_image="/wp-content/uploads/armchair.jpg"></a></div>
      <div class="woocommerce-product-gallery__image"><a href="/wp-content/uploads/armchair-back.jpg"><img src="/wp-content/uploads/armchair-back-600x600.jpg"></a></div>
      <div class="woocommerce-product-gallery__image"><img data-src="/wp-content/uploads/armchair-room.webp" srcset="/wp-content/uploads/armchair-room-300x300.webp 300w, /wp-content/uploads/armchair-room-1200x1200.webp 1200w"></div>
    </div>
    <section class="related products"><h2>You may also like</h2><img src="/wp-content/uploads/other-chair.jpg"></section>
    </body></html>`;

  it("HTML gallery: the product's own gallery, large pictures preferred, related products left out", () => {
    const found = htmlGalleryImages(page, "https://shop.example.com/product/rattan-armchair");
    expect(found).toContain("https://shop.example.com/wp-content/uploads/armchair.jpg");
    expect(found).toContain("https://shop.example.com/wp-content/uploads/armchair-back.jpg");
    expect(found.some((u) => u.includes("armchair-room"))).toBe(true);
    expect(found.some((u) => u.includes("other-chair") || u.includes("logo"))).toBe(false);
    expect(new Set(found.map(pictureKey)).size).toBe(found.length);
    expect(htmlGalleryImages("<div class='content'><img src='/a.jpg'></div>", "https://shop.example.com/x")).toEqual([]);
  });

  it("a product page: block pictures, then the page gallery, main first and each once", () => {
    const list = productPagePictures(page, "https://shop.example.com/product/rattan-armchair");
    expect(list[0]).toBe("https://shop.example.com/wp-content/uploads/armchair.jpg");
    expect(list.filter((u) => pictureKey(u) === pictureKey("https://shop.example.com/wp-content/uploads/armchair.jpg"))).toHaveLength(1);
    expect(list).toContain("https://shop.example.com/wp-content/uploads/armchair-back.jpg");
    expect(list.length).toBeLessThanOrEqual(GALLERY_MAX);
  });
});

describe("keeping a gallery in step with the supplier", () => {
  const hero = `${CDN}/hero.jpg`;
  const a = `${CDN}/a.jpg`;
  const b = `${CDN}/b.jpg`;
  const c = `${CDN}/c.jpg`;

  it("saves a first list, main picture left out", () => {
    expect(planGallerySync(null, hero, [hero, a, b])).toEqual({ list: [a, b], changed: true, removed: [] });
    // Read with no extra pictures: an empty list is still saved, so the product counts as read.
    expect(planGallerySync(null, hero, [hero])).toEqual({ list: [], changed: true, removed: [] });
  });

  it("changes nothing when the supplier gives the same pictures", () => {
    expect(planGallerySync([a, b], hero, [hero, a, b])).toEqual({ list: [a, b], changed: false, removed: [] });
  });

  it("adds new pictures, removes dropped ones and notices a new order", () => {
    expect(planGallerySync([a, b], hero, [hero, a, c])).toEqual({ list: [a, c], changed: true, removed: [b] });
    expect(planGallerySync([a, b], hero, [hero, b, a])).toEqual({ list: [b, a], changed: true, removed: [] });
    expect(planGallerySync([a, b], hero, [hero])).toEqual({ list: [], changed: true, removed: [a, b] });
  });

  it("places gallery pictures after the main picture and copies only what is not held", () => {
    expect(galleryPosition([a, b, c], a)).toBe(1);
    expect(galleryPosition([a, b, c], c)).toBe(3);
    expect(picturesToCopy([a, b, c], [b])).toEqual([a, c]);
    expect(picturesToCopy([a], [a])).toEqual([]);
  });

  it("deletes a stored file only when nothing else uses it", () => {
    expect(unusedFiles(["s/1.jpg", "s/t1.webp", null, "s/1.jpg", "s/shared.webp"], ["s/shared.webp"])).toEqual(["s/1.jpg", "s/t1.webp"]);
    expect(unusedFiles([undefined, null], [])).toEqual([]);
  });
});

describe("copying gallery pictures", () => {
  it("is its own ingest stage, used only once the migration has run", () => {
    expect(text(missingOf("gallery"))).toBe("false");
    expect(text(missingOf("gallery", true))).toContain('from "product_galleries" g');
    const sql = text(galleryPending);
    expect(sql).toContain("cardinality(g.source_urls) > 0");
    expect(sql).toContain("g.copied_at < g.listed_at");
    expect(sql).toContain("g.copy_failures > 0 and g.copied_at < now() - interval '7 days'");
    expect(text(missingOutputWhere(STUDIO, { studio: true }))).not.toContain("product_galleries");
    expect(text(missingOutputWhere(STUDIO, { studio: true }, undefined, true))).toContain("product_galleries");
    expect(text(batchWhere(STUDIO, { supplierId: STUDIO }, "gallery", null, true))).toContain("product_galleries");
  });

  it("stops asking a site that answers with a bot check", () => {
    const page = (s: string) => new TextEncoder().encode(s);
    expect(looksLikeChallenge("text/html", page("<html><title>Just a moment...</title><script src='/cdn-cgi/challenge-platform/x.js'>"))).toBe(true);
    expect(looksLikeChallenge("text/html", page("<html><body>Not found</body></html>"))).toBe(false);
    expect(looksLikeChallenge("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false);
  });
});

describe("profiles are read again once a gallery arrives", () => {
  const product = { name: "Oak Chair", description: "Solid oak", imageBlobPathname: "studios/s/products/src-1.jpg" };

  it("keeps the old fingerprint for a product with no gallery, so nothing is profiled again for no reason", () => {
    expect(fingerprintOf(product)).toBe(fingerprintOf(product, []));
    // The same sum as before galleries counted.
    expect(fingerprintOf(product)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes when gallery pictures are stored, and only for the pictures that are read", () => {
    const one = fingerprintOf(product, ["g/1.jpg"]);
    expect(one).not.toBe(fingerprintOf(product));
    expect(fingerprintOf(product, ["g/1.jpg", "g/2.jpg"])).not.toBe(one);
    const eight = Array.from({ length: 8 }, (_, i) => `g/${i}.jpg`);
    expect(fingerprintOf(product, [...eight, "g/9.jpg"])).toBe(fingerprintOf(product, eight));
  });

  it("is worked out the same way in the database", () => {
    const sql = text(fingerprintSql);
    expect(sql).toContain("coalesce('|' || (select string_agg(g.blob_pathname, ',' order by g.sort_order, g.blob_pathname)");
    expect(sql).toContain("limit 8");
  });
});

describe("Get All Pictures", () => {
  const silent = { pause: async () => {}, finish: async () => {} };

  it("reads a Shopify feed page by page until a short page, and never opens product pages", async () => {
    const pages: number[] = [];
    let pageReads = 0;
    const totals = await driveGalleryBackfill({
      ...silent,
      startUrls: async () => ["https://shop.example.com"],
      feedPage: async (_s, page) => {
        pages.push(page);
        return { feed: true, products: page < 3 ? 250 : 40, read: page < 3 ? 250 : 40, changed: 10, more: page < 3, stopped: null };
      },
      pagesBatch: async () => {
        pageReads++;
        return { checked: 0, changed: 0, stopped: null };
      },
    });
    expect(pages).toEqual([1, 2, 3]);
    expect(pageReads).toBe(0);
    expect(totals).toMatchObject({ mode: "feed", feedPages: 3, productsRead: 540, changed: 30, stopped: null });
    expect(backfillSummary(totals)).toBe("Read 3 feed pages (540 products), 30 products with new pictures.");
  });

  it("stops at once when the feed turns us away, without reading product pages instead", async () => {
    let pageReads = 0;
    const totals = await driveGalleryBackfill({
      ...silent,
      startUrls: async () => ["https://shop.example.com"],
      feedPage: async () => ({ feed: true, products: 0, read: 0, changed: 0, more: false, stopped: "the site answered 429" }),
      pagesBatch: async () => {
        pageReads++;
        return { checked: 0, changed: 0, stopped: null };
      },
    });
    expect(pageReads).toBe(0);
    expect(totals.stopped).toBe("the site answered 429");
  });

  // A pretend supplier with no feed: 70 product pages, each stamped once read.
  function pageSite(total: number, refuseAfter = Infinity) {
    const read = new Set<number>();
    let requests = 0;
    const pagesBatch = async (limit: number) => {
      const unread = Array.from({ length: total }, (_, i) => i).filter((i) => !read.has(i)).slice(0, limit);
      let checked = 0;
      for (const i of unread) {
        if (requests >= refuseAfter) return { checked, changed: checked, stopped: "the site answered 429" };
        requests++;
        read.add(i);
        checked++;
      }
      return { checked, changed: checked, stopped: null };
    };
    return { read, pagesBatch, requests: () => requests };
  }

  it("reads product pages a batch at a time up to the cap, and the next run carries on", async () => {
    const site = pageSite(70);
    const deps = { ...silent, startUrls: async () => ["https://maker.example.com"], feedPage: async () => ({ feed: false, products: 0, read: 0, changed: 0, more: false, stopped: null }), pagesBatch: site.pagesBatch };
    const first = await driveGalleryBackfill(deps, 50);
    expect(first).toMatchObject({ mode: "pages", pagesRead: 50 });
    expect(site.read.size).toBe(50);
    const second = await driveGalleryBackfill(deps, 50);
    expect(second.pagesRead).toBe(20);
    expect(site.read.size).toBe(70);
    // Nothing is read twice.
    expect(site.requests()).toBe(70);
    const third = await driveGalleryBackfill(deps, 50);
    expect(third.pagesRead).toBe(0);
    expect(PAGE_BATCH).toBeLessThanOrEqual(DEFAULT_PAGE_CAP);
  });

  it("stops a page run when the site turns us away, and leaves the rest for later", async () => {
    const site = pageSite(70, 25);
    const deps = { ...silent, startUrls: async () => ["https://maker.example.com"], feedPage: async () => ({ feed: false, products: 0, read: 0, changed: 0, more: false, stopped: null }), pagesBatch: site.pagesBatch };
    const run = await driveGalleryBackfill(deps, 600);
    expect(run.stopped).toBe("the site answered 429");
    expect(site.read.size).toBe(25);
  });

  it("does nothing for a supplier with no import set up, and always finishes", async () => {
    let finished = 0;
    const totals = await driveGalleryBackfill({ startUrls: async () => [], feedPage: async () => ({ feed: false, products: 0, read: 0, changed: 0, more: false, stopped: null }), pagesBatch: async () => ({ checked: 0, changed: 0, stopped: null }), pause: async () => {}, finish: async () => void finished++ });
    expect(totals.mode).toBe("none");
    expect(finished).toBe(1);
  });

  it("says plainly where a supplier is up to", () => {
    expect(allPicturesText({ products: 1200, read: 200, withPictures: 150, pictures: 640 })).toBe("150 products with extra pictures, 640 pictures stored so far. 1,000 products not checked yet.");
    expect(allPicturesText({ products: 3, read: 3, withPictures: 0, pictures: 0 })).toBe("No extra pictures yet. Every product has been checked.");
  });
});
