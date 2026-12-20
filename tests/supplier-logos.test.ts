import { describe, expect, it } from "vitest";
import { backgroundFor, cleanBackground, DARK_TILE, findLogoCandidates, headerRegion, largestFromSrcset, logoSized, pngsFromIco, sanitiseSvg, supplierInitials, WHITE_TILE } from "@/lib/suppliers/logo-parse";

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
