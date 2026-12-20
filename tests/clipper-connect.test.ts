import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// One click Connect for the Web Clipper: the server action that makes a connection for this browser, the
// extension's manifest that lets only Studio Anju's pages message it, and the plain words shown on screen.

const mocks = vi.hoisted(() => ({
  count: vi.fn(async () => 0),
  inserted: [] as Record<string, unknown>[],
  audit: vi.fn(),
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": mocks.userAgent }) }));
vi.mock("@/lib/auth/session", () => ({ requirePermission: async () => ({ studio: { id: "studio-1" }, user: { id: "user-1", name: "Mark Reiken" } }) }));
vi.mock("@/lib/clipper/auth", () => ({ countTokens: mocks.count }));
vi.mock("@/lib/db/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        mocks.inserted.push(row);
        return { returning: async () => [{ id: "conn-1" }] };
      },
    }),
  },
}));

import { connectThisBrowser } from "@/app/(app)/catalogue/clipper/actions";
import { browserName, CLIPPER_VERSION, configuredExtensionId, CONNECT_MATCHES, isExtensionId, isPingReply, lastUsedText, PACKAGED_EXTENSION_ID, whenText } from "@/lib/clipper/connect";
import { hashToken, looksLikeToken } from "@/lib/clipper/token-format";
import { checkManifest, CONNECT_MATCHES as BUILD_MATCHES, extensionFiles } from "../scripts/build-clipper.mjs";

const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));

beforeEach(() => {
  mocks.inserted.length = 0;
  mocks.audit.mockClear();
  mocks.count.mockResolvedValue(0);
});

describe("connectThisBrowser", () => {
  it("makes a connection named for this browser and returns its key once", async () => {
    const result = await connectThisBrowser();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result).toMatchObject({ id: "conn-1", name: "Chrome on Mac" });
    expect(looksLikeToken(result.key)).toBe(true);
    // Only the hash is stored, never the key itself.
    expect(mocks.inserted).toHaveLength(1);
    expect(mocks.inserted[0]).toMatchObject({ studioId: "studio-1", userId: "user-1", name: "Chrome on Mac", tokenHash: hashToken(result.key), tokenPrefix: result.key.slice(0, 10), scope: "clip" });
    expect(JSON.stringify(mocks.inserted[0])).not.toContain(result.key);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "clipper.token_created", targetId: "conn-1", meta: { name: "Chrome on Mac", via: "connect" } }));
  });

  it("refuses an eleventh connection and makes nothing", async () => {
    mocks.count.mockResolvedValue(10);
    const result = await connectThisBrowser();
    expect(result).toEqual({ ok: false, formError: "You can have 10 connections at once. Disconnect one you no longer use first." });
    expect(mocks.inserted).toHaveLength(0);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("never says token in what it returns", async () => {
    mocks.count.mockResolvedValue(10);
    expect(JSON.stringify(await connectThisBrowser())).not.toMatch(/token/i);
  });
});

describe("connection names and times", () => {
  it("names a browser in plain words", () => {
    expect(browserName(mocks.userAgent)).toBe("Chrome on Mac");
    expect(browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0")).toBe("Edge on Windows");
    expect(browserName("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36")).toBe("Chrome on Chromebook");
    expect(browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15")).toBe("Safari on Mac");
    expect(browserName("")).toBe("Browser");
    expect(browserName(null)).toBe("Browser");
  });

  it("says when in Brisbane days", () => {
    const now = new Date("2026-12-20T03:00:00Z"); // 1 pm in Brisbane
    expect(whenText(new Date("2026-12-19T15:00:00Z"), now)).toBe("today"); // 1 am the same Brisbane day
    expect(whenText(new Date("2026-12-19T12:00:00Z"), now)).toBe("yesterday");
    expect(whenText(new Date("2026-12-17T03:00:00Z"), now)).toBe("3 days ago");
    expect(whenText(new Date("2026-11-02T03:00:00Z"), now)).toBe("on 2 Nov 2026");
    expect(lastUsedText(null, now)).toBe("Not used yet");
    expect(lastUsedText(new Date("2026-12-20T01:00:00Z"), now)).toBe("Last used today");
  });
});

describe("the extension accepts messages only from Studio Anju", () => {
  it("lists exactly the app and local addresses under externally_connectable", () => {
    expect(manifest.externally_connectable).toEqual({ matches: ["https://app.studioanju.com.au/*", "http://localhost:3000/*"] });
    expect([...CONNECT_MATCHES].sort()).toEqual([...manifest.externally_connectable.matches].sort());
    expect([...BUILD_MATCHES].sort()).toEqual([...CONNECT_MATCHES].sort());
    expect(checkManifest(extensionFiles())).toEqual([]);
  });

  it("refuses a manifest that lets other sites or extensions in", () => {
    const withManifest = (change: Record<string, unknown>) => {
      const files = extensionFiles().filter((f: { name: string }) => f.name !== "manifest.json");
      return checkManifest([...files, { name: "manifest.json", data: Buffer.from(JSON.stringify({ ...manifest, ...change })) }]);
    };
    expect(withManifest({ externally_connectable: undefined }).join(" ")).toMatch(/externally_connectable is missing/);
    expect(withManifest({ externally_connectable: { matches: ["https://*/*"] } }).join(" ")).toMatch(/must list exactly/);
    expect(withManifest({ externally_connectable: { matches: CONNECT_MATCHES, ids: ["*"] } }).join(" ")).toMatch(/only list Studio Anju/);
  });

  it("has the id the app expects, from the key in its manifest, and the version the page shows", () => {
    const der = Buffer.from(manifest.key, "base64");
    const id = [...createHash("sha256").update(der).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
    expect(id).toBe(PACKAGED_EXTENSION_ID);
    expect(manifest.version).toBe(CLIPPER_VERSION);
    expect(manifest.version).toBe("0.4.0");
  });

  it("checks extension ids and ping replies", () => {
    expect(isExtensionId(PACKAGED_EXTENSION_ID)).toBe(true);
    expect(isExtensionId("not-an-id")).toBe(false);
    expect(isExtensionId("ECJFKDGNKNNKLJDNHDBAANEFDADNLPFH")).toBe(false);
    expect(configuredExtensionId(undefined)).toBe(PACKAGED_EXTENSION_ID);
    expect(configuredExtensionId("abcdefghijklmnopabcdefghijklmnop")).toBe("abcdefghijklmnopabcdefghijklmnop");
    expect(configuredExtensionId("rubbish")).toBe(PACKAGED_EXTENSION_ID);
    expect(isPingReply({ ok: true, app: "studio-anju-web-clipper", version: "0.3.0", connected: false })).toBe(true);
    expect(isPingReply({ ok: true })).toBe(false);
    expect(isPingReply(null)).toBe(false);
  });

  it("checks the sender's address again in the background worker", () => {
    const background = readFileSync("extension/background.js", "utf8");
    expect(background).toContain("onMessageExternal");
    expect(background).toMatch(/APP_ORIGINS\.includes\(origin\)/);
    expect(background).toContain('"https://app.studioanju.com.au", "http://localhost:3000"');
  });
});

describe("plain words on the Web Clipper screens", () => {
  it("never shows the word token", () => {
    const visible = ["app/(app)/catalogue/clipper/page.tsx", "app/(app)/catalogue/clipper/connect/page.tsx", "components/clipper/connections.tsx", "components/clipper/setup-steps.tsx", "components/clipper/connect-browser.tsx"];
    for (const file of visible) {
      // Strings in JSX text and quotes only: names in code such as revokeClipperToken are fine.
      const text = readFileSync(file, "utf8")
        .replace(/\/\/.*$/gm, "")
        .match(/>[^<>{}]+<|"[^"]*"|`[^`]*`/g)
        ?.filter((s) => !/^["`]@?[./@]/.test(s) && !s.includes("new-clipper-token"))
        .join(" ");
      expect(text ?? "", file).not.toMatch(/\btokens?\b/i);
    }
  });
});
