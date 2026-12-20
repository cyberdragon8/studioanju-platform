import "server-only";
import { gunzipSync } from "node:zlib";
import { FetchStatusError, safeFetch } from "@/lib/net/safe-fetch";
import { sameSite } from "./login-form";
import { BOT_USER_AGENT } from "@/lib/net/user-agent";
import { robotsAllows } from "./site";

const userAgent = BOT_USER_AGENT;

// Oxylabs is used only here, as a proxy for supplier scraping, and only for suppliers that have it switched on.
export function proxyConfigured() {
  return Boolean(process.env.OXYLABS_USERNAME && process.env.OXYLABS_PASSWORD);
}

// The proxy client is loaded only when a supplier actually uses it.
async function proxiedFetch(target: URL, init: { redirect: "manual"; signal: AbortSignal; headers: Record<string, string> }): Promise<Response> {
  const { fetch: proxyFetch, ProxyAgent } = await import("undici");
  const endpoint = process.env.OXYLABS_ENDPOINT ?? "pr.oxylabs.io:7777";
  const dispatcher = new ProxyAgent({ uri: `http://${endpoint}`, token: `Basic ${Buffer.from(`${process.env.OXYLABS_USERNAME}:${process.env.OXYLABS_PASSWORD}`).toString("base64")}` });
  try {
    const response = await proxyFetch(target, { ...init, dispatcher });
    // Read the body now so the proxy connection can be closed.
    return new Response(await response.arrayBuffer(), { status: response.status, headers: Object.fromEntries(response.headers.entries()) });
  } finally {
    await dispatcher.close().catch(() => undefined);
  }
}

export type SupplierPage = { url: string; contentType: string; text: string; viaProxy: boolean };

export async function fetchSupplierPage(url: string, options: { useProxy: boolean; accept?: string; maxBytes?: number; session?: { cookie: string; host: string } | null }): Promise<SupplierPage> {
  const viaProxy = options.useProxy && proxyConfigured();
  const response = await safeFetch(url, {
    maxBytes: options.maxBytes ?? 12 * 1024 * 1024,
    accept: options.accept ?? "text/html,application/json,application/xml",
    timeoutMs: 30000,
    userAgent,
    // A portal session is only sent to the portal itself. Redirects to another site are followed without it
    // being re-checked per hop, so the session is limited to requests that start on the portal.
    headers: options.session && sameSite(url, options.session.host) ? { Cookie: options.session.cookie } : undefined,
    fetchImpl: viaProxy ? proxiedFetch : undefined,
  });
  // Sitemaps are often served as .gz files. Those are unpacked here, up to a fixed size.
  const packed = response.body.length > 2 && response.body[0] === 0x1f && response.body[1] === 0x8b;
  const body = packed ? gunzipSync(response.body, { maxOutputLength: 64 * 1024 * 1024 }) : response.body;
  return { url: response.url, contentType: response.contentType, text: body.toString("utf8"), viaProxy };
}

// Loads the site's robots.txt once per run. A site with no robots file allows everything.
export async function loadRobots(origin: string, useProxy: boolean): Promise<string> {
  try {
    return (await fetchSupplierPage(`${origin}/robots.txt`, { useProxy, accept: "text/plain", maxBytes: 512 * 1024 })).text;
  } catch (error) {
    if (error instanceof FetchStatusError && error.status >= 400 && error.status < 500) return "";
    throw error;
  }
}

export const allowedByRobots = (robots: string, url: string) => {
  const u = new URL(url);
  return robotsAllows(robots, u.pathname + u.search);
};
