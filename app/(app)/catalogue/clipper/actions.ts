"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { countTokens } from "@/lib/clipper/auth";
import { generateToken } from "@/lib/clipper/token-format";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { clipperTokens } from "@/lib/db/schema";
import { tokenNameSchema } from "@/lib/validation/clipper";

const MAX_TOKENS = 10;

// Makes a personal Web Clipper token. The token itself is returned once, here, and never stored.
export async function createClipperToken(input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = tokenNameSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  if ((await countTokens(ctx.studio.id, ctx.user.id)) >= MAX_TOKENS) return { ok: false as const, formError: `You can have ${MAX_TOKENS} tokens at once. Revoke one you no longer use first.` };

  const { token, hash, prefix } = generateToken();
  const [row] = await db.insert(clipperTokens).values({ studioId: ctx.studio.id, userId: ctx.user.id, name: parsed.data.name, tokenHash: hash, tokenPrefix: prefix, scope: "clip" }).returning({ id: clipperTokens.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "clipper.token_created", targetType: "clipper_token", targetId: row.id, meta: { name: parsed.data.name } });
  return { ok: true as const, token };
}

// Revokes one of your own tokens. An extension using it is signed out at its next request.
export async function revokeClipperToken(tokenId: string) {
  const ctx = await requirePermission("suppliers.manage");
  const gone = { ok: false as const, formError: "That token has already been revoked." };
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
