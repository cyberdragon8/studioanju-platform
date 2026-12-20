"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { memberships, supplierUpdateSettings } from "@/lib/db/schema";
import { isMissingTable } from "@/lib/learn/db-errors";

// Who gets the summary when a supplier update finishes. Studio admins only. Null puts it back to every studio admin.

const fail = (formError: string) => ({ ok: false as const, formError });

export async function saveSummaryRecipients(input: unknown) {
  const ctx = await requirePermission("studio.manage_team");
  const parsed = z.object({ userIds: z.array(z.string().min(1)).max(200).nullable() }).safeParse(input);
  if (!parsed.success) return fail("Tick who should get the summary.");
  let userIds = parsed.data.userIds;
  if (userIds) {
    // Only people on the studio's team, never clients.
    const team = userIds.length
      ? await db
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(and(eq(memberships.studioId, ctx.studio.id), inArray(memberships.userId, userIds), ne(memberships.role, "client")))
      : [];
    userIds = [...new Set(team.map((m) => m.userId))];
    if (!userIds.length) return fail("Tick at least one person, or choose Every Studio Admin.");
  }
  try {
    await db
      .insert(supplierUpdateSettings)
      .values({ studioId: ctx.studio.id, summaryRecipients: userIds, updatedAt: new Date() })
      .onConflictDoUpdate({ target: supplierUpdateSettings.studioId, set: { summaryRecipients: userIds, updatedAt: new Date() } });
  } catch (error) {
    if (isMissingTable(error)) return fail("This setting is not ready yet. Try again after the next update to the app.");
    throw error;
  }
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "suppliers.summary_recipients_saved", targetType: "studio", targetId: ctx.studio.id, meta: { count: userIds?.length ?? null } });
  revalidatePath("/settings/suppliers");
  return { ok: true as const, userIds };
}
