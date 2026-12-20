import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Web Clipper tokens. A token is shown once when it is made. Only its hash is stored, so a copy of the
// database cannot be used to sign in. Pure, so it is covered by unit tests.

export const TOKEN_PREFIX = "sac_";
const TOKEN_PATTERN = /^sac_[A-Za-z0-9_-]{43}$/;

// What a clipper token may do. There is one scope today, and it covers only these actions.
export type ClipperScope = "clip";
export type ClipperAction = "session.read" | "projects.read" | "product.clip" | "listing.clip";
const scopeActions: Record<ClipperScope, readonly ClipperAction[]> = { clip: ["session.read", "projects.read", "product.clip", "listing.clip"] };

export function generateToken(): { token: string; hash: string; prefix: string } {
  // 32 random bytes. Long enough that a plain fast hash is safe: there is nothing to guess.
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashToken(token), prefix: token.slice(0, 10) };
}

export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export const looksLikeToken = (value: string) => TOKEN_PATTERN.test(value);

// Compares two hashes without giving away how many characters matched.
export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

// The token from an Authorization header, or null when the header is missing or is not a clipper token.
export function bearerToken(header: string | null | undefined): string | null {
  const match = (header ?? "").match(/^Bearer\s+(\S+)$/i);
  return match && looksLikeToken(match[1]) ? match[1] : null;
}

export function scopeAllows(scope: string | null | undefined, action: ClipperAction): boolean {
  return scope === "clip" && scopeActions.clip.includes(action);
}

// Only a browser extension's own pages may call the clipper API from a browser. Requests with no origin at
// all (not from a browser page) are let through to the token check.
const EXTENSION_ORIGIN = /^(chrome-extension|extension):\/\/[a-p]{32}$/;
export const isExtensionOrigin = (origin: string | null | undefined) => Boolean(origin && EXTENSION_ORIGIN.test(origin));

export function corsHeaders(origin: string | null | undefined): Record<string, string> {
  if (!isExtensionOrigin(origin)) return { Vary: "Origin" };
  return { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600", Vary: "Origin" };
}
