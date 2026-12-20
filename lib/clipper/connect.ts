// Connecting the Web Clipper to a person's account in one click. Pure, so it runs on the server and in the
// browser, and is covered by unit tests.
//
// The extension lists the app's addresses under externally_connectable in its manifest, so a page on those
// addresses (and no other website) can send it a message. The Connect page makes a connection key for this
// browser and hands it to the extension with chrome.runtime.sendMessage. People only ever see "connection":
// the key itself is never named "token" on screen.

/** The addresses that may talk to the extension. Must match extension/manifest.json, externally_connectable. */
export const CONNECT_ORIGINS = ["https://app.studioanju.com.au", "http://localhost:3000"] as const;
export const CONNECT_MATCHES = CONNECT_ORIGINS.map((origin) => `${origin}/*`);

/**
 * The extension's id. The manifest carries a public key, so the hand-loaded download always has this id. A store
 * listing gets its own id: set NEXT_PUBLIC_CLIPPER_EXTENSION_ID once it is known. The extension also sends its
 * own id in the Connect link (?extension=), which covers any other copy.
 */
export const PACKAGED_EXTENSION_ID = "ecjfkdgnknnkljdnhdbaanefdadnlpfh";
export const CLIPPER_VERSION = "0.4.0";

const EXTENSION_ID = /^[a-p]{32}$/;
export const isExtensionId = (value: unknown): value is string => typeof value === "string" && EXTENSION_ID.test(value);

export function configuredExtensionId(env: string | undefined = process.env.NEXT_PUBLIC_CLIPPER_EXTENSION_ID): string {
  return isExtensionId(env) ? env : PACKAGED_EXTENSION_ID;
}

/** Messages the Connect page sends the extension, and what it answers. */
export const MESSAGE = { ping: "studio-anju/ping", connect: "studio-anju/connect", closeTab: "studio-anju/close-tab", import: "studio-anju/import" } as const;
/** `features` lists what this copy can do, such as "one-click-import" from version 0.4.0. Older copies leave it out. */
export type PingReply = { ok: true; app: "studio-anju-web-clipper"; version: string; connected: boolean; features?: string[] };
/** The answer to an import: started (the home's page is open, or the Allow page first), or why not. */
export type ImportReply = { ok: true; asking?: boolean } | { ok: false; reason: "connect" | "page" | "ticket" | "busy"; error: string };
export type ConnectReply = { ok: true; name: string } | { ok: false; error: string };

export const isPingReply = (reply: unknown): reply is PingReply => Boolean(reply && typeof reply === "object" && (reply as PingReply).ok === true && (reply as PingReply).app === "studio-anju-web-clipper");

/** A plain name for a browser from its user agent, such as "Chrome on Mac". Used as a new connection's name. */
export function browserName(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Brave/.test(ua) ? "Brave" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const system = /iPhone|iPad|iPod/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /CrOS/.test(ua) ? "Chromebook" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  return system ? `${browser} on ${system}` : browser;
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" });
const shortDate = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "short", year: "numeric" });

/** "today", "yesterday", "3 days ago" or a date, in Brisbane time like every other date in the studio. */
export function whenText(value: Date, now: Date = new Date()): string {
  const days = Math.round((Date.parse(dayKey.format(now)) - Date.parse(dayKey.format(value))) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return `on ${shortDate.format(value)}`;
}

/** The line under a connection, such as "Last used today" or "Not used yet". */
export const lastUsedText = (lastUsedAt: Date | null, now: Date = new Date()) => (lastUsedAt ? `Last used ${whenText(lastUsedAt, now)}` : "Not used yet");
