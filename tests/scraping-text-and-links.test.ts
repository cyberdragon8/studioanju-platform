import { describe, expect, it } from "vitest";
import { cleanText, decodeEntities, hasEntities } from "@/lib/scraping/entities";
import { parseJsonLdProducts } from "@/lib/scraping/jsonld";
import { parseMetaProduct } from "@/lib/scraping/meta";
import { parseShopifyProducts } from "@/lib/scraping/shopify";
import { fallbackSitemaps, linkedChildren, productLinksOnPage, sitemapCandidates } from "@/lib/scraping/site";
import { stripHtml } from "@/lib/scraping/types";

describe("html entities in supplier text", () => {
  it("decodes named and numeric entities, keeping the supplier's own characters", () => {
    expect(decodeEntities("Rock &amp; Roll")).toBe("Rock & Roll");
    expect(decodeEntities("Nomi&#39;s chair")).toBe("Nomi's chair");
    expect(decodeEntities("Satara&#8217;s table")).toBe("Satara’s table");
    expect(decodeEntities("&quot;Luna&quot; lamp")).toBe('"Luna" lamp');
    expect(decodeEntities("Oak&nbsp;table")).toBe("Oak table");
    expect(decodeEntities("2&ndash;3 seater &mdash; linen")).toBe("2–3 seater — linen");
    expect(decodeEntities("&#x2F;&#X41;&eacute;&hellip;")).toBe("/Aé…");
    expect(decodeEntities("Caf&eacute; &copy; 2026")).toBe("Café © 2026");
  });
  it("decodes text a supplier encoded twice, and old Windows numbers", () => {
    expect(decodeEntities("Coco&amp;#39;s sofa")).toBe("Coco's sofa");
    expect(decodeEntities("It&amp;amp;rsquo;s")).toBe("It’s");
    expect(decodeEntities("Don&#146;t")).toBe("Don’t");
  });
  it("leaves things that are not entities alone", () => {
    expect(decodeEntities("AT&T 5 & 6 &unknown; &#0;")).toBe("AT&T 5 & 6 &unknown; &#0;");
    expect(decodeEntities(null)).toBeNull();
    expect(cleanText("  Linen &amp;\n  Oak  ")).toBe("Linen & Oak");
  });
  it("knows when text still needs decoding", () => {
    expect(hasEntities("Nomi&#39;s")).toBe(true);
    expect(hasEntities("Nomi's")).toBe(false);
    expect(hasEntities("&unknown;")).toBe(false);
  });
  it("turns supplier html into plain text", () => {
    expect(stripHtml("<p>Soft &amp; durable&nbsp;wool&#8230;</p><p>Dry &lt;2 hours&gt;</p>")).toBe("Soft & durable wool… Dry <2 hours>");
    // A description encoded whole, tags and all.
    expect(stripHtml("&lt;p&gt;Hand loomed&lt;/p&gt;&lt;br /&gt;Recycled PET")).toBe("Hand loomed Recycled PET");
  });
  it("is decoded by every reader", () => {
    const [ld] = parseJsonLdProducts(`<script type="application/ld+json">{"@type":"Product","name":"Satara&#8217;s Day Bed","brand":{"name":"Satara &amp; Co"},"description":"&lt;p&gt;Teak &amp;amp; rope&lt;/p&gt;","offers":{"price":"100","name":"Natural &ndash; Large"}}</script>`, "https://x.example/p/a");
    expect(ld.name).toBe("Satara’s Day Bed");
    expect(ld.brand).toBe("Satara & Co");
    expect(ld.description).toBe("Teak & rope");
    expect(ld.variants[0].name).toBe("Natural – Large");

    const [shop] = parseShopifyProducts({ products: [{ id: 1, handle: "a", title: "Nomi&#39;s Chair", vendor: "Nomi &amp; Co", body_html: "<p>Oak&nbsp;&amp; cane</p>", variants: [{ id: 2, title: "Black &#8211; Oak", price: "10" }] }] }, "https://shop.example");
    expect(shop.name).toBe("Nomi's Chair");
    expect(shop.brand).toBe("Nomi & Co");
    expect(shop.description).toBe("Oak & cane");
    expect(shop.variants[0].name).toBe("Black – Oak");

    const [meta] = parseMetaProduct(`<meta property="og:title" content="Coco&#39;s Lamp | Shop"><meta property="og:site_name" content="Shop"><meta property="og:image" content="/i.jpg?a=1&amp;b=2">`, "https://x.example/p/lamp");
    expect(meta.name).toBe("Coco's Lamp");
    expect(meta.imageUrl).toBe("https://x.example/i.jpg?a=1&b=2");
  });
});

describe("missing sitemaps", () => {
  it("tries the usual places when the sitemap robots.txt names is missing", () => {
    const robots = "User-agent: *\nAllow: /\nSitemap: https://www.jamessaid.com.au/sitemap_index.xml";
    const listed = sitemapCandidates("https://www.jamessaid.com.au/", robots);
    expect(listed).toEqual(["https://www.jamessaid.com.au/sitemap_index.xml"]);
    expect(fallbackSitemaps("https://www.jamessaid.com.au/", listed)).toEqual(["https://www.jamessaid.com.au/sitemap.xml", "https://www.jamessaid.com.au/product-sitemap.xml"]);
  });
  it("looks in a section of the site first", () => {
    expect(fallbackSitemaps("https://shop.example.com/au", ["https://shop.example.com/au/sitemap.xml"])).toEqual([
      "https://shop.example.com/au/sitemap_index.xml",
      "https://shop.example.com/au/product-sitemap.xml",
      "https://shop.example.com/sitemap.xml",
      "https://shop.example.com/sitemap_index.xml",
      "https://shop.example.com/product-sitemap.xml",
    ]);
  });
});

describe("product links on a range page", () => {
  const range = `
    <a href="/">Home</a><a href="/about">About</a><a href="/contact">Contact</a><a href="/cart">Cart</a>
    <a href="/current-range">Current</a><a href="/themes/2020/static/css/style.css">x</a>
    <a href="/p/vida">Vida</a><a href="/p/vida/sonoma">Sonoma</a><a href="/p/vida/miami#">Miami</a>
    <a href="https://www.therugest.com/p/zermatt/stone">Stone</a><a href="/p/zermatt">Zermatt</a>
    <a href="https://www.instagram.com/therugest">Instagram</a><a href="mailto:sales@therugest.com">Mail</a>
    <a href='/p/milford/midnight?colour=1'>Midnight</a>`;
  it("keeps product pages on the same site and drops range pages that other links sit under", () => {
    expect(productLinksOnPage(range, "https://www.therugest.com/current-range")).toEqual([
      "https://www.therugest.com/p/vida/sonoma",
      "https://www.therugest.com/p/vida/miami",
      "https://www.therugest.com/p/zermatt/stone",
      "https://www.therugest.com/p/milford/midnight",
    ]);
  });
  it("follows pages under the range page's own address", () => {
    const page = `<a href="/limited-edition">All</a><a href="/limited-edition/adonis-gilded">A</a><a href="/limited-edition/agami-eucalyptus">B</a><a href="/blog/rugs">Blog</a>`;
    expect(productLinksOnPage(page, "https://www.therugest.com/limited-edition")).toEqual(["https://www.therugest.com/limited-edition/adonis-gilded", "https://www.therugest.com/limited-edition/agami-eucalyptus"]);
  });
  it("honours robots.txt", () => {
    expect(productLinksOnPage(range, "https://www.therugest.com/current-range", "User-agent: *\nDisallow: /p/zermatt")).toEqual([
      "https://www.therugest.com/p/vida/sonoma",
      "https://www.therugest.com/p/vida/miami",
      "https://www.therugest.com/p/milford/midnight",
    ]);
  });
  it("skips filter pages and tells a range page from a product", () => {
    const page = `<a href="/current-range/tags/round">Round</a><a href="/p/vida/sonoma">A</a><a href="/p/vida/miami">B</a><a href="/p/vida/hampton">C</a>`;
    expect(productLinksOnPage(page, "https://www.therugest.com/current-range")).toHaveLength(3);
    expect(linkedChildren(page, "https://www.therugest.com/p/vida")).toBe(3);
    expect(linkedChildren(page, "https://www.therugest.com/p/vida/sonoma")).toBe(0);
  });
});
