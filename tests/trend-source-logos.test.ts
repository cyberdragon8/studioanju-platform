import { describe, expect, it } from "vitest";
import { bitmapFromIco, declaredIconSize, findSourceIcon, isStockIcon, looksLikeChallenge, MAX_ICON_DOWNLOADS, pickIconCandidates, refusesReaders, robotsAnswer, sourceHomeAddresses, type IconFetcher } from "@/lib/trends/source-logo-pick";

const page = "https://example.com/";

describe("picking a source's site icon", () => {
  it("puts a large square icon first, largest first, and the favicon last", () => {
    const html = `<head>
      <link rel="icon" href="/favicon-32.png" sizes="32x32">
      <link rel="apple-touch-icon" href="/apple.png">
      <link rel="icon" type="image/png" href="/icon-192.png" sizes="192x192">
      <link rel="mask-icon" href="/pinned.svg" color="#000">
    </head>`;
    const picked = pickIconCandidates(html, page);
    expect(picked.map((c) => c.url)).toEqual(["https://example.com/icon-192.png", "https://example.com/apple.png", "https://example.com/favicon-32.png", "https://example.com/favicon.ico"]);
    expect(picked[1]).toMatchObject({ kind: "apple-touch-icon", size: 180 });
    expect(picked.some((c) => c.url.includes("pinned"))).toBe(false);
  });

  it("ranks an SVG icon as large and puts a meta logo ahead of small icons", () => {
    const html = `<link rel="shortcut icon" href="https://cdn.example.net/fav.ico"><meta property="og:logo" content="/brand.png"><link rel="icon" href="/icon.svg" type="image/svg+xml">`;
    const picked = pickIconCandidates(html, page);
    expect(picked.map((c) => c.kind)).toEqual(["icon", "meta-logo", "icon", "favicon"]);
    expect(picked[0]).toMatchObject({ url: "https://example.com/icon.svg", vector: true });
    expect(picked[2].url).toBe("https://cdn.example.net/fav.ico");
  });

  it("prefers an Apple touch icon over a plain icon of the same size", () => {
    const html = `<link rel="icon" href="/a.png" sizes="180x180"><link rel="apple-touch-icon-precomposed" href="/b.png" sizes="180x180">`;
    expect(pickIconCandidates(html, page)[0].url).toBe("https://example.com/b.png");
  });

  it("resolves relative addresses against the page, drops data and script addresses, and does not repeat one", () => {
    const html = `<link rel="icon" href="data:image/png;base64,AAAA"><link rel="icon" href="javascript:alert(1)"><link rel="icon" href="img/i.png" sizes="96x96"><link rel="icon" href="/belle/img/i.png">`;
    const picked = pickIconCandidates(html, "https://example.com/belle/");
    expect(picked.map((c) => c.url)).toEqual(["https://example.com/belle/img/i.png", "https://example.com/favicon.ico"]);
  });

  it("only offers /favicon.ico when the page names no icon", () => {
    expect(pickIconCandidates("<html><head><title>x</title></head></html>", page)).toEqual([{ kind: "favicon", url: "https://example.com/favicon.ico", size: null, vector: false }]);
  });

  it("decodes numbered entities in an icon address", () => {
    const html = `<link rel="icon" href="https://cdn.example.net/i.png?fit=192%2C192&#038;format=auto" sizes="192x192">`;
    expect(pickIconCandidates(html, page)[0].url).toBe("https://cdn.example.net/i.png?fit=192%2C192&format=auto");
  });

  it("knows WordPress's stock favicon", () => {
    expect(isStockIcon("D5558CD419C8D46BDC958064CB97F963D1EA793866414C025906EC15033512ED")).toBe(true);
    expect(isStockIcon("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")).toBe(false);
  });

  it("reads a 32-bit bitmap from an .ico file, top row first", () => {
    const w = 2;
    const h = 2;
    const ico = new Uint8Array(6 + 16 + 40 + w * h * 4);
    const view = new DataView(ico.buffer);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    ico[6] = w;
    ico[7] = h;
    view.setUint32(6 + 8, 40 + w * h * 4, true);
    view.setUint32(6 + 12, 22, true);
    view.setUint32(22, 40, true);
    view.setInt32(26, w, true);
    view.setInt32(30, h * 2, true);
    view.setUint16(36, 32, true);
    // Bottom row stored first: blue pixels. Top row: red pixels. Each pixel is blue, green, red, alpha.
    ico.set([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255], 62);
    const bitmap = bitmapFromIco(ico);
    expect(bitmap).toMatchObject({ width: 2, height: 2 });
    expect([...bitmap!.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...bitmap!.rgba.slice(8, 12)]).toEqual([0, 0, 255, 255]);
    expect(bitmapFromIco(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("reads declared sizes", () => {
    expect(declaredIconSize("16x16 32x32 180x180")).toBe(180);
    expect(declaredIconSize("any")).toBeNull();
    expect(declaredIconSize(null)).toBeNull();
  });

  it("tries the saved page, then the site root", () => {
    expect(sourceHomeAddresses("https://www.homestolove.com.au/belle/")).toEqual(["https://www.homestolove.com.au/belle/", "https://www.homestolove.com.au/"]);
    expect(sourceHomeAddresses("https://leibal.com")).toEqual(["https://leibal.com/"]);
    expect(sourceHomeAddresses("ftp://x.com")).toEqual([]);
    expect(sourceHomeAddresses("")).toEqual([]);
  });
});

describe("robots and refusals", () => {
  it("reads robots.txt answers", () => {
    expect(robotsAnswer(200)).toBe("rules");
    expect(robotsAnswer(404)).toBe("none");
    expect(robotsAnswer(410)).toBe("none");
    expect(robotsAnswer(403)).toBe("stop");
    expect(robotsAnswer(429)).toBe("stop");
    expect(robotsAnswer(500)).toBe("stop");
  });

  it("knows a refusal or a check page", () => {
    expect(refusesReaders(403)).toBe(true);
    expect(refusesReaders(429)).toBe(true);
    expect(refusesReaders(200, "<html><head><title>Just a moment...</title>")).toBe(true);
    expect(looksLikeChallenge('<script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script>')).toBe(true);
    expect(refusesReaders(200, "<html><head><title>Belle</title></head></html>")).toBe(false);
  });
});

/** A pretend web: each address answers with a status and text, and every request is noted. */
function fakeWeb(routes: Record<string, { status: number; text?: string; url?: string; size?: number }>) {
  const asked: string[] = [];
  const io: IconFetcher = {
    async text(url) {
      asked.push(url);
      const r = routes[url];
      if (!r) throw new Error("unreachable");
      return { status: r.status, url: r.url ?? url, text: r.text ?? "" };
    },
    async bytes(url) {
      asked.push(url);
      const r = routes[url];
      if (!r) throw new Error("unreachable");
      return { status: r.status, body: new TextEncoder().encode(String(r.size ?? 0)) };
    },
    async measure(body) {
      const size = Number(new TextDecoder().decode(body));
      return size ? { size } : null;
    },
  };
  return { io, asked };
}

const home = `<link rel="apple-touch-icon" href="/apple.png"><link rel="icon" href="/fav.png" sizes="32x32">`;

describe("finding a source's icon politely", () => {
  it("reads robots.txt first, then the home page, then the best icon only", async () => {
    const { io, asked } = fakeWeb({ "https://example.com/robots.txt": { status: 404 }, "https://example.com/": { status: 200, text: home }, "https://example.com/apple.png": { status: 200, size: 180 } });
    const result = await findSourceIcon("https://example.com", io);
    expect(result).toMatchObject({ ok: true, sourceUrl: "https://example.com/apple.png", size: 180 });
    expect(asked).toEqual(["https://example.com/robots.txt", "https://example.com/", "https://example.com/apple.png"]);
  });

  it("does not read a home page robots.txt disallows", async () => {
    const { io, asked } = fakeWeb({ "https://example.com/robots.txt": { status: 200, text: "User-agent: *\nDisallow: /" }, "https://example.com/": { status: 200, text: home } });
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "robots" });
    expect(asked).toEqual(["https://example.com/robots.txt"]);
  });

  it("follows rules written for our own reader's name", async () => {
    const { io } = fakeWeb({ "https://example.com/robots.txt": { status: 200, text: "User-agent: CatalogueReader\nDisallow: /\n\nUser-agent: *\nAllow: /" }, "https://example.com/": { status: 200, text: home } });
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "robots" });
  });

  it("skips an icon robots.txt disallows and takes the next", async () => {
    const { io, asked } = fakeWeb({
      "https://example.com/robots.txt": { status: 200, text: "User-agent: *\nDisallow: /apple.png" },
      "https://example.com/": { status: 200, text: home },
      "https://example.com/fav.png": { status: 200, size: 32 },
      "https://example.com/favicon.ico": { status: 200, size: 48 },
    });
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: true, sourceUrl: "https://example.com/favicon.ico", size: 48 });
    expect(asked).not.toContain("https://example.com/apple.png");
  });

  it("stops at once when robots.txt refuses or rate limits", async () => {
    for (const status of [401, 403, 429, 503]) {
      const { io, asked } = fakeWeb({ "https://example.com/robots.txt": { status }, "https://example.com/": { status: 200, text: home } });
      expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "refused" });
      expect(asked).toEqual(["https://example.com/robots.txt"]);
    }
  });

  it("stops at a refused home page or a check page, without trying the site root", async () => {
    const refused = fakeWeb({ "https://example.com/robots.txt": { status: 404 }, "https://example.com/belle/": { status: 403 }, "https://example.com/": { status: 200, text: home } });
    expect(await findSourceIcon("https://example.com/belle/", refused.io)).toMatchObject({ ok: false, reason: "refused" });
    expect(refused.asked).toEqual(["https://example.com/robots.txt", "https://example.com/belle/"]);
    const check = fakeWeb({ "https://example.com/robots.txt": { status: 404 }, "https://example.com/": { status: 200, text: "<title>Just a moment...</title>" } });
    expect(await findSourceIcon("https://example.com", check.io)).toMatchObject({ ok: false, reason: "refused" });
  });

  it("stops asking for pictures after a 429", async () => {
    const { io, asked } = fakeWeb({ "https://example.com/robots.txt": { status: 404 }, "https://example.com/": { status: 200, text: home }, "https://example.com/apple.png": { status: 429 }, "https://example.com/fav.png": { status: 200, size: 32 } });
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "none_found" });
    expect(asked).not.toContain("https://example.com/fav.png");
  });

  it("falls back to the site root when the saved page is missing", async () => {
    const { io } = fakeWeb({ "https://example.com/robots.txt": { status: 404 }, "https://example.com/gone/": { status: 404 }, "https://example.com/": { status: 200, text: home }, "https://example.com/apple.png": { status: 200, size: 180 } });
    expect(await findSourceIcon("https://example.com/gone/", io)).toMatchObject({ ok: true, size: 180 });
  });

  it("checks the robots.txt of a site it was redirected to", async () => {
    const { io } = fakeWeb({
      "https://example.com/robots.txt": { status: 404 },
      "https://example.com/": { status: 200, text: home, url: "https://other.example.org/" },
      "https://other.example.org/robots.txt": { status: 200, text: "User-agent: *\nDisallow: /" },
    });
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "robots" });
  });

  it("asks for at most three pictures, and keeps none under 48px", async () => {
    const many = Array.from({ length: 6 }, (_, i) => `<link rel="icon" href="/i${i}.png" sizes="${200 - i}x${200 - i}">`).join("");
    const routes: Record<string, { status: number; text?: string; size?: number }> = { "https://example.com/robots.txt": { status: 404 }, "https://example.com/": { status: 200, text: many } };
    for (let i = 0; i < 6; i++) routes[`https://example.com/i${i}.png`] = { status: 200, size: 16 };
    const { io, asked } = fakeWeb(routes);
    expect(await findSourceIcon("https://example.com", io)).toMatchObject({ ok: false, reason: "none_found" });
    expect(asked.filter((u) => u.endsWith(".png"))).toHaveLength(MAX_ICON_DOWNLOADS);
  });

  it("needs a website", async () => {
    const { io, asked } = fakeWeb({});
    expect(await findSourceIcon("not a url", io)).toMatchObject({ ok: false, reason: "no_website" });
    expect(asked).toEqual([]);
  });
});
