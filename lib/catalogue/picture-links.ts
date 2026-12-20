import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseVariantPathname } from "./picture-variants";

// Links to the small picture copies. A link carries an expiry and a signature over the stored path and that expiry,
// made with a key only the server holds, so only pages the studio's own team can open can hand one out, and it
// stops working after a week or two. Because each copy is named after its content and never changes, a valid link
// can be cached by the browser and Vercel's CDN until it expires, with no function call and no database read.
//
// The expiry is rounded up to the next whole week, so every page in the same week hands out the same link for the
// same picture and the browser's cache keeps working from page to page. A link is good for 7 to 14 days.

export const LINK_WEEK_SECONDS = 7 * 24 * 60 * 60;
const SIGNATURE_LENGTH = 32;

/** The key links are signed with, from the server's own secret. Null when none is set (links fall back to the old address). */
export function pictureLinkKey(secret = process.env.PICTURE_LINK_SECRET || process.env.BETTER_AUTH_SECRET): Buffer | null {
  if (!secret) return null;
  return createHmac("sha256", secret).update("studio-anju picture links v1").digest();
}

/** When a link made now expires, in seconds since 1970: the end of the week after this one. */
export function linkExpiry(nowMs = Date.now()): number {
  const now = Math.floor(nowMs / 1000);
  return (Math.floor(now / LINK_WEEK_SECONDS) + 2) * LINK_WEEK_SECONDS;
}

export function signPicture(pathname: string, expires: number, key: Buffer): string {
  return createHmac("sha256", key).update(`${pathname}\n${expires}`).digest("base64url").slice(0, SIGNATURE_LENGTH);
}

/** True when the signature matches the path and expiry and the link has not expired. Compared in constant time. */
export function verifyPicture(pathname: string, expires: number, signature: string, key: Buffer, nowMs = Date.now()): boolean {
  if (!Number.isSafeInteger(expires) || expires * 1000 <= nowMs) return false;
  // A link is never made for more than two weeks ahead, so a far-off expiry is not one of ours.
  if (expires * 1000 > nowMs + 2 * LINK_WEEK_SECONDS * 1000 + 60_000) return false;
  const expected = Buffer.from(signPicture(pathname, expires, key));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The stored path a link's studio and name stand for. */
export const linkPathname = (studioId: string, name: string) => `studios/${studioId}/pictures/${name}`;

/** A signed link to a small copy, or null when the path is not a small copy or there is no key. */
export function pictureLink(pathname: string | null | undefined, key = pictureLinkKey(), nowMs = Date.now()): string | null {
  if (!pathname || !key) return null;
  const parts = parseVariantPathname(pathname);
  if (!parts) return null;
  const expires = linkExpiry(nowMs);
  return `/api/pictures/${parts.studioId}/${parts.name}?e=${expires}&s=${signPicture(pathname, expires, key)}`;
}

/** How long a cache may keep a copy served for a link: until the link expires, and never more than a year. */
export function cacheSeconds(expires: number, nowMs = Date.now()): number {
  return Math.max(0, Math.min(31_536_000, expires - Math.floor(nowMs / 1000)));
}
