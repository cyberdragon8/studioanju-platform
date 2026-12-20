"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { clients } from "@/lib/db/schema";
import { blank, clientSchema } from "@/lib/validation/projects";

export async function saveClient(clientId: string | null, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = clientSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const d = parsed.data;
  const values = { name: d.name, email: blank(d.email.toLowerCase()), phone: blank(d.phone), address: blank(d.address), notes: blank(d.notes) };

  if (clientId) {
    const updated = await db
      .update(clients)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(clients.studioId, ctx.studio.id), eq(clients.id, clientId)))
      .returning({ id: clients.id });
    if (!updated[0]) return { ok: false as const, formError: "That client no longer exists." };
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "client.updated", targetType: "client", targetId: clientId });
    reindexSoon({ type: "client", id: clientId });
    return { ok: true as const, id: clientId };
  }

  const [row] = await db.insert(clients).values({ studioId: ctx.studio.id, ...values }).returning({ id: clients.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "client.created", targetType: "client", targetId: row.id });
  reindexSoon({ type: "client", id: row.id });
  return { ok: true as const, id: row.id };
}
