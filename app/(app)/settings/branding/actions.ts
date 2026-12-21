"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { studioBranding } from "@/lib/db/schema";
import { brandingSchema } from "@/lib/validation/branding";

export async function saveBranding(input: unknown) {
  const ctx = await requirePermission("studio.manage_branding");
  const parsed = brandingSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const values = { primaryColor: parsed.data.primaryColor.toLowerCase(), accentColor: parsed.data.accentColor.toLowerCase() };
  await db
    .insert(studioBranding)
    .values({ studioId: ctx.studio.id, ...values })
    .onConflictDoUpdate({ target: studioBranding.studioId, set: { ...values, updatedAt: new Date() } });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "branding.updated", targetType: "studio", targetId: ctx.studio.id, meta: values });
  return { ok: true as const };
}
