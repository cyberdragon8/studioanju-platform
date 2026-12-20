import { describe, expect, it } from "vitest";
import { backgroundFor, backgroundImageUrl, cleanBackground, DARK_TILE, findLogoCandidates, GUESSED_LOGO_PATHS, headerRegion, homeAlternatesFromSitemap, iconsFromManifest, largestFromSrcset, logoSized, looksLikeIconSource, looksLikeShell, ogLooksLikeLogo, pngsFromIco, sanitiseSvg, supplierInitials, WHITE_TILE, wordmarkSized } from "@/lib/suppliers/logo-parse";

// Made-up pages for made-up suppliers. None of this markup comes from a real site.
const page = "https://www.oakandreed.example/";

const fullPage = `<!doctype html><html><head>
  <title>Oak and Reed Furniture</title>
  <link rel="icon" href="/favicon-32.png" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <meta property="og:image" content="https://cdn.oakandreed.example/share/hero-banner.jpg">
  <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"Home"},{"@type":"Organization","name":"Oak and Reed","logo":{"@type":"ImageObject","url":"https://cdn.oakandreed.example/brand/oak-reed-mark.png"}}]}</script>
</head><body>
  <header class="site-header">
    <nav><a href="/sofas">Sofas</a><img src="/icons/cart.svg" alt="Cart"></nav>
    <a href="/" class="header__logo-link"><img src="/img/oak-reed-logo.png" srcset="/img/oak-reed-logo.png 1x, /img/oak-reed-logo@2x.png 2x" alt="Oak and Reed" width="160" height="40"></a>
  </header>
  <main><img class="hero" src="/img/hero.jpg" alt="Living room"></main>
</body></html>`;

describe("finding a supplier's logo", () => {
  it("tries the header logo first, then the schema.org logo, the touch icon and the favicons", () => {
    const found = findLogoCandidates(fullPage, page);
    expect(found.map((c) => c.kind)).toEqual(["header", "jsonld", "apple-touch-icon", "favicon", "favicon", "favicon"]);
    expect(found[0].url).toBe("https://www.oakandreed.example/img/oak-reed-logo@2x.png");
    expect(found[1].url).toBe("https://cdn.oakandreed.example/brand/oak-reed-mark.png");
    expect(found[2].url).toBe("https://www.oakandreed.example/apple-touch-icon.png");
    // A vector favicon before a small bitmap one, and /favicon.ico always last.
    expect(found.slice(3).map((c) => c.url)).toEqual(["https://www.oakandreed.example/favicon.svg", "https://www.oakandreed.example/favicon-32.png", "https://www.oakandreed.example/favicon.ico"]);
  });

  it("never offers a banner sized share picture or a picture outside the header", () => {
    const urls = findLogoCandidates(fullPage, page).map((c) => c.url);
    expect(urls).not.toContain("https://cdn.oakandreed.example/share/hero-banner.jpg");
    expect(urls).not.toContain("https://www.oakandreed.example/img/hero.jpg");
    expect(urls).not.toContain("https://www.oakandreed.example/icons/cart.svg");
  });

  it("offers the share picture when it is small and square, or named as a logo", () => {
    const square = `<html><head><meta property="og:image" content="/share/mark.png"><meta property="og:image:width" content="400"><meta property="og:image:height" content="400"></head><body></body></html>`;
    expect(findLogoCandidates(square, page).map((c) => c.kind)).toEqual(["og-image", "favicon"]);
    const named = `<html><head><meta property="og:image" content="https://cdn.example/assets/company-logo.jpg"></head><body></body></html>`;
    expect(findLogoCandidates(named, page)[0]).toMatchObject({ kind: "og-image", url: "https://cdn.example/assets/company-logo.jpg" });
  });

  it("takes an inline svg logo from the header as it is", () => {
    const html = `<body><header><div id="brand-logo"><svg viewBox="0 0 100 20" aria-label="Linen House Co"><path d="M0 0h10v20H0z"/></svg></div><svg class="icon-search"><use href="#search"/></svg></header></body>`;
    const [first] = findLogoCandidates(html, page);
    expect(first.kind).toBe("header");
    expect(first.svg).toContain('<path d="M0 0h10v20H0z"/>');
    expect(first.svg?.startsWith("<svg")).toBe(true);
  });

  it("skips an svg logo that only points at a shared sprite", () => {
    const html = `<body><header><a class="logo"><svg class="logo"><use href="/sprite.svg#logo"></use></svg></a></header></body>`;
    expect(findLogoCandidates(html, page).filter((c) => c.kind === "header")).toEqual([]);
  });

  it("finds the logo near the top of the page when there is no header element", () => {
    const html = `<body><div class="top-bar"><a href="/"><img alt="Coastal Rug Studio logo" src="https://img.example/coastal.webp"></a></div></body>`;
    expect(findLogoCandidates(html, page)[0]).toMatchObject({ kind: "header", url: "https://img.example/coastal.webp" });
  });

  it("does not let a broken schema.org block stop the search", () => {
    const html = `<head><script type="application/ld+json">{ not json</script><script type="application/ld+json">{"@type":"FurnitureStore","logo":"/logo-square.png"}</script></head><body></body>`;
    expect(findLogoCandidates(html, page)[0]).toMatchObject({ kind: "jsonld", url: "https://www.oakandreed.example/logo-square.png" });
  });

  it("lists each address once", () => {
    const html = `<head><link rel="icon" href="/favicon.ico"><link rel="shortcut icon" href="/favicon.ico"></head><body></body>`;
    expect(findLogoCandidates(html, page).map((c) => c.url)).toEqual(["https://www.oakandreed.example/favicon.ico"]);
  });

  it("reads srcset, header regions and logo sizes", () => {
    expect(largestFromSrcset("/a.png 200w, /b.png 640w, /c.png 320w")).toBe("/b.png");
    expect(largestFromSrcset(null)).toBeNull();
    expect(headerRegion("<body><header>top</header><main>rest</main></body>")).toBe("<header>top</header>");
    expect(logoSized(400, 400)).toBe(true);
    expect(logoSized(1200, 630)).toBe(false);
    expect(logoSized(600, 100)).toBe(false);
    expect(logoSized(undefined, 200)).toBe(false);
  });
});

describe("making an svg logo safe", () => {
  it("removes scripts, event handlers, outside links and embedded html", () => {
    const dirty = `<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 10 10">
      <script>alert("x")</script><script href="https://evil.example/x.js"/>
      <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
      <a href="javascript:alert(1)"><rect width="10" height="10" fill="#222" onclick="steal()"/></a>
      <image xlink:href="https://tracker.example/pixel.png"/>
      <use href="#shape"/>
      <rect style="fill:url(https://evil.example/f.svg#g)" width="2" height="2"/>
      <set attributeName="href" to="javascript:alert(1)"/>
    </svg>`;
    const clean = sanitiseSvg(dirty)!;
    expect(clean.startsWith("<svg")).toBe(true);
    expect(clean.endsWith("</svg>")).toBe(true);
    expect(clean).not.toMatch(/<script|onload|onclick|foreignObject|iframe|javascript:|evil\.example|tracker\.example|<set\b/i);
    expect(clean).toContain('<use href="#shape"/>');
    expect(clean).toContain('fill="#222"');
  });

  it("keeps embedded pictures and refuses what is not an svg", () => {
    expect(sanitiseSvg('<svg><image href="data:image/png;base64,iVBORw0KGgo="/></svg>')).toContain("data:image/png;base64");
    expect(sanitiseSvg("<html><body>Not a logo</body></html>")).toBeNull();
    expect(sanitiseSvg("<svg><path d='M0 0'/>")).toBeNull();
  });
});

describe("a supplier's initials", () => {
  it("uses the first letters of the first two words that matter", () => {
    expect(supplierInitials("Oak and Reed Furniture")).toBe("OR");
    expect(supplierInitials("The Linen House")).toBe("LH");
    expect(supplierInitials("Mobilia")).toBe("M");
    expect(supplierInitials("coastal rug studio pty ltd")).toBe("CR");
    expect(supplierInitials("Émile & Co")).toBe("E");
    expect(supplierInitials("  ")).toBe("?");
    expect(supplierInitials("The Co")).toBe("TC");
  });
});

describe("the tile behind a logo", () => {
  const rgba = (pixels: [number, number, number, number][]) => Uint8Array.from(pixels.flat());

  it("is dark for a white logo on a clear background, and white otherwise", () => {
    const whiteOnClear = rgba([...Array(6).fill([255, 255, 255, 255]), ...Array(4).fill([0, 0, 0, 0])]);
    expect(backgroundFor(whiteOnClear)).toBe(DARK_TILE);
    const darkOnClear = rgba([...Array(6).fill([20, 20, 20, 255]), ...Array(4).fill([0, 0, 0, 0])]);
    expect(backgroundFor(darkOnClear)).toBe(WHITE_TILE);
    const solidWhiteSquare = rgba(Array(10).fill([255, 255, 255, 255]));
    expect(backgroundFor(solidWhiteSquare)).toBe(WHITE_TILE);
    expect(backgroundFor(rgba(Array(4).fill([0, 0, 0, 0])))).toBe(WHITE_TILE);
  });

  it("accepts only real colours", () => {
    expect(cleanBackground("#FFF")).toBe("#ffffff");
    expect(cleanBackground(" #1F1F1F ")).toBe("#1f1f1f");
    expect(cleanBackground("red")).toBeNull();
    expect(cleanBackground("#12345")).toBeNull();
    expect(cleanBackground(null)).toBeNull();
  });
});

describe("pictures inside an ico file", () => {
  it("returns the PNG entries, largest first", () => {
    const png = (tag: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag]);
    const small = png(1);
    const large = png(2);
    const header = new Uint8Array(6 + 32);
    const view = new DataView(header.buffer);
    view.setUint16(2, 1, true);
    view.setUint16(4, 2, true);
    header[6] = 16;
    view.setUint32(6 + 8, small.length, true);
    view.setUint32(6 + 12, 38, true);
    header[22] = 0; // 256px
    view.setUint32(22 + 8, large.length, true);
    view.setUint32(22 + 12, 38 + small.length, true);
    const file = new Uint8Array([...header, ...small, ...large]);
    const found = pngsFromIco(file);
    expect(found).toHaveLength(2);
    expect(found[0][8]).toBe(2);
    expect(pngsFromIco(Uint8Array.from([1, 2, 3, 4, 5, 6]))).toEqual([]);
  });
});

// Second pass: more places a logo hides. All markup below is made up for imaginary suppliers.
describe("more places a logo can be", () => {
  const shop = "https://www.tidewaterhome.example/";

  it("reads the logo from a Shopify style theme settings block, filling in the width", () => {
    const html = `<head><script type="application/json" id="theme-settings">{"colors":{"accent":"#333"},"logo":"\\/\\/www.tidewaterhome.example\\/cdn\\/shop\\/files\\/tidewater-wordmark_{width}x.png?v=17"}</script></head><body><header><nav>Shop</nav></header></body>`;
    const [first] = findLogoCandidates(html, shop);
    expect(first).toMatchObject({ kind: "theme", url: "https://www.tidewaterhome.example/cdn/shop/files/tidewater-wordmark_400x.png?v=17" });
  });

  it("reads a theme logo given as an object with a src", () => {
    const html = `<head><script>window.theme = {"logo_image":{"src":"https://cdn.tidewaterhome.example/logo-main.svg","alt":"Tidewater"}};</script></head><body></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "theme", url: "https://cdn.tidewaterhome.example/logo-main.svg" });
  });

  it("finds the Shopify header heading logo", () => {
    const html = `<body><header><h1 class="header__heading"><a href="/" class="header__heading-link"><img src="//www.tidewaterhome.example/cdn/shop/files/tw.png?width=300" class="header__heading-logo motion-reduce" width="300" height="60" alt="Tidewater Home"></a></h1></header></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "header", url: "https://www.tidewaterhome.example/cdn/shop/files/tw.png?width=300", width: 300, height: 60 });
  });

  it("finds WordPress, Squarespace and Wix style logo classes", () => {
    const wordpress = `<body><header id="masthead"><a href="/" class="custom-logo-link" rel="home"><img src="/wp-content/uploads/2026/01/fernhill.png" class="custom-logo" alt="Fernhill Lighting"></a></header></body>`;
    expect(findLogoCandidates(wordpress, shop)[0]).toMatchObject({ kind: "header", url: "https://www.tidewaterhome.example/wp-content/uploads/2026/01/fernhill.png" });
    const squarespace = `<body><header><div class="header-title-logo"><a href="/"><img src="https://images.example/mossvale/header.png?format=750w" alt="Mossvale"></a></div></header></body>`;
    expect(findLogoCandidates(squarespace, shop)[0]).toMatchObject({ kind: "header", url: "https://images.example/mossvale/header.png?format=750w" });
    const wix = `<body><div id="SITE_HEADER"><div data-testid="site-logo"><img src="https://static.example/media/abc123~mv2.png" alt=""></div></div></body>`;
    expect(findLogoCandidates(wix, shop)[0]).toMatchObject({ kind: "header", url: "https://static.example/media/abc123~mv2.png" });
  });

  it("takes the biggest source of a picture element in the header", () => {
    const html = `<body><header><a class="site-logo" href="/"><picture><source type="image/webp" srcset="/img/brand-200.webp 200w, /img/brand-600.webp 600w"><img src="/img/brand-200.png" alt="Brand"></picture></a></header></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "header", url: "https://www.tidewaterhome.example/img/brand-600.webp" });
  });

  it("finds a logo drawn as a background in an inline style", () => {
    const html = `<body><header><a href="/" class="logo" style="width:180px; background-image: url('/assets/marlow-logo.png'); background-size:contain"></a></header></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "header", url: "https://www.tidewaterhome.example/assets/marlow-logo.png" });
    expect(backgroundImageUrl("background:#fff url(/x.svg) no-repeat")).toBe("/x.svg");
    expect(backgroundImageUrl("color:red")).toBeNull();
  });

  it("looks past an announcement bar header to the top of the page", () => {
    const html = `<body><header class="announcement">Free delivery</header><div class="nav-wrap"><a class="brand" href="/"><img src="/brand/wordmark.svg"></a></div></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "header", url: "https://www.tidewaterhome.example/brand/wordmark.svg" });
  });

  it("offers a share picture that is named as a logo or shaped like a wordmark", () => {
    const named = `<head><meta property="og:image" content="https://cdn.example/files/Brand_Mark_Black.png"></head><body></body>`;
    expect(findLogoCandidates(named, shop)[0]).toMatchObject({ kind: "og-image" });
    const wordmark = `<head><meta property="og:image" content="https://cdn.example/files/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="240"></head><body></body>`;
    expect(findLogoCandidates(wordmark, shop)[0]).toMatchObject({ kind: "og-image", url: "https://cdn.example/files/share.png" });
    const photo = `<head><meta property="og:image" content="https://cdn.example/files/living-room.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"></head><body></body>`;
    expect(findLogoCandidates(photo, shop).map((c) => c.kind)).not.toContain("og-image");
    expect(ogLooksLikeLogo("https://cdn.example/a/hero.jpg", 1600, 900)).toBe(false);
    expect(wordmarkSized(600, 120)).toBe(true);
    expect(wordmarkSized(1200, 630)).toBe(false);
  });

  it("offers the pinned tab icon after the touch icon", () => {
    const html = `<head><link rel="mask-icon" href="/safari-pinned-tab.svg" color="#222"><link rel="apple-touch-icon" href="/apple-touch-icon.png"></head><body></body>`;
    expect(findLogoCandidates(html, shop).map((c) => c.kind)).toEqual(["apple-touch-icon", "mask-icon", "favicon"]);
  });

  it("names the web app manifest, and reads its biggest icon", () => {
    const html = `<head><link rel="manifest" href="/site.webmanifest"></head><body></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "manifest", url: "https://www.tidewaterhome.example/site.webmanifest", manifest: true });
    const manifest = JSON.stringify({ icons: [{ src: "/android-chrome-192.png", sizes: "192x192" }, { src: "icons/icon-512.png", sizes: "512x512" }, { src: "/mask.png", sizes: "1024x1024", purpose: "maskable" }] });
    const icons = iconsFromManifest(manifest, "https://www.tidewaterhome.example/static/site.webmanifest");
    expect(icons.map((i) => i.url)).toEqual(["https://www.tidewaterhome.example/static/icons/icon-512.png", "https://www.tidewaterhome.example/android-chrome-192.png"]);
    expect(icons[0]).toMatchObject({ kind: "manifest", width: 512 });
    expect(iconsFromManifest("not json", shop)).toEqual([]);
  });

  it("reads a Brand logo from schema.org", () => {
    const html = `<head><script type="application/ld+json">{"@type":"Product","name":"Chair","brand":{"@type":"Brand","name":"Kestrel","logo":"/brand/kestrel.png"}}</script></head><body></body>`;
    expect(findLogoCandidates(html, shop)[0]).toMatchObject({ kind: "jsonld", url: "https://www.tidewaterhome.example/brand/kestrel.png" });
  });

  it("puts anything that says it is under 64px behind the rest, with /favicon.ico last", () => {
    const html = `<head><link rel="icon" href="/favicon-32x32.png" sizes="32x32"><link rel="apple-touch-icon" href="/touch-57.png" sizes="57x57"><link rel="icon" href="/icon-192.png" sizes="192x192"></head><body></body>`;
    expect(findLogoCandidates(html, shop).map((c) => c.url)).toEqual([
      "https://www.tidewaterhome.example/icon-192.png",
      "https://www.tidewaterhome.example/touch-57.png",
      "https://www.tidewaterhome.example/favicon-32x32.png",
      "https://www.tidewaterhome.example/favicon.ico",
    ]);
  });

  it("guesses common logo addresses only for a page drawn by script", () => {
    const shell = `<html><head><script src="/app.js"></script></head><body><div id="root"></div><noscript>Turn on JavaScript</noscript></body></html>`;
    expect(looksLikeShell(shell)).toBe(true);
    const urls = findLogoCandidates(shell, shop).map((c) => c.url);
    for (const path of GUESSED_LOGO_PATHS) expect(urls).toContain(new URL(path, shop).toString());
    const normal = `<html><head><script src="/app.js"></script></head><body><div id="root"><header><img src="/a.png" alt="A"></header><p>Furniture for every room.</p></div></body></html>`;
    expect(looksLikeShell(normal)).toBe(false);
    expect(findLogoCandidates(normal, shop).some((c) => c.kind === "guess")).toBe(false);
  });

  it("finds the other versions of the home page in a sitemap, Australian English first", () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
      <url><loc>https://www.tidewaterhome.example/sofas</loc></url>
      <url><loc>https://www.tidewaterhome.example/</loc>
        <xhtml:link rel="alternate" hreflang="x-default" href="https://www.tidewaterhome.example/"/>
        <xhtml:link rel="alternate" hreflang="en-us" href="https://www.tidewaterhome.example/us"/>
        <xhtml:link rel="alternate" hreflang="en-au" href="https://www.tidewaterhome.example/au"/>
        <xhtml:link rel="alternate" hreflang="fr" href="https://www.tidewaterhome.example/fr"/>
      </url></urlset>`;
    expect(homeAlternatesFromSitemap(xml, "https://www.tidewaterhome.example")).toEqual(["https://www.tidewaterhome.example/au", "https://www.tidewaterhome.example/us", "https://www.tidewaterhome.example/fr"]);
    expect(homeAlternatesFromSitemap("<urlset></urlset>", shop)).toEqual([]);
  });

  it("tells a kept icon from a kept logo", () => {
    expect(looksLikeIconSource("https://www.example/favicon.ico")).toBe(true);
    expect(looksLikeIconSource("https://www.example/apple-touch-icon.png")).toBe(true);
    expect(looksLikeIconSource("https://cdn.example/icons/icon-192x192.png")).toBe(true);
    expect(looksLikeIconSource("https://www.example/img/logo.svg")).toBe(false);
    expect(looksLikeIconSource(null)).toBe(false);
  });
});
