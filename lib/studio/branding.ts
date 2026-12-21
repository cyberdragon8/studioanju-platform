import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { studioBranding } from "@/lib/db/schema";

// The studio's saved colours and logo. Read only on the server, by a page that has already checked who is asking,
// so it is kept out of the server actions file where any browser could call it.
export async function getBranding(studioId: string) {
  const rows = await db.select().from(studioBranding).where(eq(studioBranding.studioId, studioId)).limit(1);
  return rows[0] ?? null;
}
