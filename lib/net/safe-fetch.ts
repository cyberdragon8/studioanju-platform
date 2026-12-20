import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { BOT_USER_AGENT } from "./user-agent";

// Fetches a URL a user supplied, without letting it reach private or internal addresses.
// Every redirect hop is checked again, and the response size is capped.

export class FetchBlockedError extends Error {}

export class FetchStatusError extends FetchBlockedError {
  constructor(public status: number) {
    super(`That link could not be opened (the site answered ${status}).`);
  }
}

export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return true; // link local
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (lower.startsWith("::ffff:")) return true;
    return false;
  }
  return true;
}

export async function assertPublicUrl(input: string | URL): Promise<URL> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new FetchBlockedError("That is not a valid web address.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchBlockedError("Only web links starting with http or https can be used.");
  if (url.username || url.password) throw new FetchBlockedError("Links with a username or password cannot be used.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new FetchBlockedError("That address cannot be reached.");

  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new FetchBlockedError("That address cannot be reached.");
  return url;
}

export type SafeResponse = { url: string; contentType: string; body: Buffer };

type FetchLike = (url: URL, init: { redirect: "manual"; signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;

export type SafeFetchOptions = {
  maxBytes: number;
  accept?: string;
  timeoutMs?: number;
  userAgent?: string;
  // Lets a caller route the request another way (for example through a proxy). Address checks still apply.
  fetchImpl?: FetchLike;
  // Extra request headers, for example a session cookie.
  headers?: Record<string, string>;
};

export async function safeFetch(input: string, options: SafeFetchOptions): Promise<SafeResponse> {
  const doFetch: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init));
  let url = await assertPublicUrl(input);
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15000);

  for (let hop = 0; hop < 5; hop++) {
    const response = await doFetch(url, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": options.userAgent ?? BOT_USER_AGENT, Accept: options.accept ?? "*/*", ...(options.headers ?? {}) },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new FetchBlockedError("That link redirected without a destination.");
      url = await assertPublicUrl(new URL(location, url));
      continue;
    }
    if (!response.ok) throw new FetchStatusError(response.status);

    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > options.maxBytes) throw new FetchBlockedError("That file is too large.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = response.body?.getReader();
    if (!reader) throw new FetchBlockedError("That link returned nothing.");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > options.maxBytes) {
        await reader.cancel();
        throw new FetchBlockedError("That file is too large.");
      }
      chunks.push(value);
    }
    return { url: url.toString(), contentType: (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
  }
  throw new FetchBlockedError("That link redirected too many times.");
}
