import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { BOT_USER_AGENT } from "./user-agent";

// Fetches a URL a user supplied, without letting it reach private or internal addresses.
// Every redirect hop is checked again, the connection goes to the address that was checked, and the response size
// is capped.

export class FetchBlockedError extends Error {}

export class FetchStatusError extends FetchBlockedError {
  constructor(public status: number) {
    super(`That link could not be opened (the site answered ${status}).`);
  }
}

function isPrivateIPv4(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  );
}

/** The eight 16 bit groups of an IPv6 address, with any dotted IPv4 tail turned into the last two. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase().split("%")[0];
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    if (isIP(dotted[2]) !== 4) return null;
    const [a, b, c, d] = dotted[2].split(".").map(Number);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return groups.length === 8 && groups.every((g) => !Number.isNaN(g)) ? groups : null;
}

const ipv4From = (high: number, low: number) => `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;

function isPrivateIPv6(address: string): boolean {
  const g = ipv6Groups(address);
  if (!g) return true;
  const zeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  // :: and ::1, the unspecified and loopback addresses.
  if (zeroUpTo(7) && g[7] <= 1) return true;
  // ::a.b.c.d (IPv4 compatible), ::ffff:a.b.c.d (IPv4 mapped) and ::ffff:0:a.b.c.d (IPv4 translated) all carry an
  // IPv4 address, which decides.
  if (zeroUpTo(6)) return isPrivateIPv4(ipv4From(g[6], g[7]));
  if (zeroUpTo(5) && g[5] === 0xffff) return isPrivateIPv4(ipv4From(g[6], g[7]));
  if (zeroUpTo(4) && g[4] === 0xffff && g[5] === 0) return isPrivateIPv4(ipv4From(g[6], g[7]));
  // 64:ff9b::/96, the well known NAT64 prefix, reaches the IPv4 address in its last 32 bits.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateIPv4(ipv4From(g[6], g[7]));
  // 64:ff9b:1::/48, NAT64 for a local network.
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;
  // 2002::/16, 6to4, reaches the IPv4 address in bits 16 to 48.
  if (g[0] === 0x2002) return isPrivateIPv4(ipv4From(g[1], g[2]));
  // 2001::/32 Teredo tunnels and 2001:db8::/32 documentation addresses are never a public web site.
  if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) return true;
  // 100::/64, the discard prefix.
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
  // fc00::/7 unique local, fe80::/10 link local, fec0::/10 old site local, ff00::/8 multicast.
  if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00) return true;
  return false;
}

export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address);
  if (version === 6) return isPrivateIPv6(address);
  return true;
}

type Checked = { url: URL; address: string; family: 4 | 6 };

/** Checks a URL and every address its host name points to. Returns the first address, for the connection to use. */
async function checkUrl(input: string | URL): Promise<Checked> {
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

  const literal = isIP(host);
  const addresses: { address: string; family: number }[] = literal ? [{ address: host, family: literal }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new FetchBlockedError("That address cannot be reached.");
  return { url, address: addresses[0].address, family: addresses[0].family === 6 ? 6 : 4 };
}

export async function assertPublicUrl(input: string | URL): Promise<URL> {
  return (await checkUrl(input)).url;
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void;

/**
 * A DNS lookup that only ever answers with the address already checked, so the connection goes to that address
 * even if the name is changed to point somewhere private between the check and the connection.
 */
export function pinnedLookup(address: string, family: 4 | 6) {
  return (_hostname: string, options: { all?: boolean } | number | undefined, callback: LookupCallback) => {
    if (typeof options === "object" && options?.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

/** Fetches straight from the checked address, through a connection pool used for this one request. */
async function pinnedFetch(checked: Checked, init: { redirect: "manual"; signal: AbortSignal; headers: Record<string, string> }): Promise<{ response: Response; close: () => Promise<void> }> {
  const { Agent, fetch: pinned } = await import("undici");
  const agent = new Agent({ connect: { lookup: pinnedLookup(checked.address, checked.family) as never } });
  try {
    const response = (await pinned(checked.url, { ...init, dispatcher: agent })) as unknown as Response;
    return { response, close: () => agent.close().catch(() => undefined) };
  } catch (error) {
    await agent.close().catch(() => undefined);
    throw error;
  }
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
  let checked = await checkUrl(input);
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15000);

  for (let hop = 0; hop < 5; hop++) {
    const init = {
      redirect: "manual" as const,
      signal,
      headers: { "User-Agent": options.userAgent ?? BOT_USER_AGENT, Accept: options.accept ?? "*/*", ...(options.headers ?? {}) },
    };
    // A caller's own fetch (such as the proxy) resolves names itself. Otherwise the connection is pinned to the
    // address that was checked.
    const { response, close } = options.fetchImpl ? { response: await options.fetchImpl(checked.url, init), close: async () => undefined } : await pinnedFetch(checked, init);
    try {
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (!location) throw new FetchBlockedError("That link redirected without a destination.");
        checked = await checkUrl(new URL(location, checked.url));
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
      return { url: checked.url.toString(), contentType: (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
    } finally {
      await close();
    }
  }
  throw new FetchBlockedError("That link redirected too many times.");
}
