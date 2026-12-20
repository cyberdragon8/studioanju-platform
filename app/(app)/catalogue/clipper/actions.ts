"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { countTokens } from "@/lib/clipper/auth";
import { browserName } from "@/lib/clipper/connect";
import { generateToken } from "@/lib/clipper/token-format";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { clipperTokens } from "@/lib/db/schema";
import { tokenNameSchema } from "@/lib/validation/clipper";

const MAX_CONNECTIONS = 10;
const tooMany = { ok: false as const, formError: `You can have ${MAX_CONNECTIONS} connections at once. Disconnect one you no longer use first.` };

// On screen this is a "connection". Underneath it is a personal key (a clipper token) the extension signs in
// with. The key itself is returned once, here, and never stored: only its hash is kept.
async function makeConnection(ctx: { studio: { id: string }; user: { id: string } }, name: string, via: "connect" | "paste") {
  const { token, hash, prefix } = generateToken();
  const [row] = await db.insert(clipperTokens).values({ studioId: ctx.studio.id, userId: ctx.user.id, name, tokenHash: hash, tokenPrefix: prefix, scope: "clip" }).returning({ id: clipperTokens.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "clipper.token_created", targetType: "clipper_token", targetId: row.id, meta: { name, via } });
  return { id: row.id, token };
}

// One click connect: makes a connection for the browser the person is using, named from its user agent, such
// as "Chrome on Mac". The Connect page hands the key straight to the extension, so nobody copies anything.
export async function connectThisBrowser() {
  const ctx = await requirePermission("suppliers.manage");
  if ((await countTokens(ctx.studio.id, ctx.user.id)) >= MAX_CONNECTIONS) return tooMany;
  const name = browserName((await headers()).get("user-agent"));
  const made = await makeConnection(ctx, name, "connect");
  return { ok: true as const, id: made.id, key: made.token, name };
}

// The fallback: makes a named connection whose key is shown once, to paste into the Web Clipper by hand.
export async function createClipperToken(input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = tokenNameSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  if ((await countTokens(ctx.studio.id, ctx.user.id)) >= MAX_CONNECTIONS) return tooMany;
  const made = await makeConnection(ctx, parsed.data.name, "paste");
  return { ok: true as const, token: made.token };
}

// Disconnects one of your own connections. An extension using it is signed out at its next request.
export async function revokeClipperToken(tokenId: string) {
  const ctx = await requirePermission("suppliers.manage");
  const gone = { ok: false as const, formError: "That connection has already been disconnected." };
  if (!z.uuid().safeParse(tokenId).success) return gone;
  const revoked = await db
    .update(clipperTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(clipperTokens.id, tokenId), eq(clipperTokens.studioId, ctx.studio.id), eq(clipperTokens.userId, ctx.user.id), isNull(clipperTokens.revokedAt)))
    .returning({ id: clipperTokens.id });
  if (!revoked.length) return gone;
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "clipper.token_revoked", targetType: "clipper_token", targetId: tokenId });
  return { ok: true as const };
}
