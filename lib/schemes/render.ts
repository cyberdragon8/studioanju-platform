import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { renders, roomSchemes } from "@/lib/db/schema";
import { generateRender } from "@/lib/renders/generate";
import { RENDERING } from "./compare";

// Makes a render of a scheme from its pieces' supplier photos, so schemes can be compared by eye.
// Run inside the propose and re-pick jobs. A scheme that failed or has no products is not rendered.
// The scheme's progress reads "Rendering the room" while it runs and is cleared when it finishes either way.
// Returns the new render's id, so the job can check it against the products next.
export async function renderScheme(studioId: string, schemeId: string): Promise<string | null> {
  const where = and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.id, schemeId));
  const [scheme] = await db.select().from(roomSchemes).where(where).limit(1);
  // A scheme being re-picked again has its own progress, which is left alone.
  if (!scheme || scheme.status === "proposing") return null;
  try {
    if (scheme.status === "failed") return null;
    if (scheme.progress !== RENDERING) await db.update(roomSchemes).set({ progress: RENDERING }).where(where);
    const [row] = await db
      .insert(renders)
      .values({ studioId, projectId: scheme.projectId, roomId: scheme.roomId, schemeId, baseKind: "none", notes: null, createdBy: scheme.createdBy })
      .returning({ id: renders.id });
    await generateRender(studioId, row.id);
    return row.id;
  } finally {
    await db.update(roomSchemes).set({ progress: null }).where(and(where, ne(roomSchemes.status, "proposing")));
  }
}
