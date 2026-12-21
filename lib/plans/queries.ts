import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { extractPlan } from "@/lib/ai/extract-plan";
import { db } from "@/lib/db";
import { floorPlans, planVersions } from "@/lib/db/schema";
import { readPrivateFile } from "@/lib/storage";
import { geometryFromExtraction } from "./from-extraction";
import { safeError } from "@/lib/log/safe-error";

// Every query takes the studio id and filters on it.

export function listPlans(studioId: string, projectId: string) {
  return db
    .select({ id: floorPlans.id, name: floorPlans.name, status: floorPlans.status, scaleConfirmed: floorPlans.scaleConfirmed, updatedAt: floorPlans.updatedAt, geometry: floorPlans.geometry })
    .from(floorPlans)
    .where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.projectId, projectId)))
    .orderBy(desc(floorPlans.createdAt));
}

export async function getPlan(studioId: string, planId: string) {
  const rows = await db.select().from(floorPlans).where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, planId))).limit(1);
  return rows[0] ?? null;
}

export function listPlanVersions(studioId: string, planId: string, limit = 10) {
  return db
    .select({ id: planVersions.id, createdAt: planVersions.createdAt })
    .from(planVersions)
    .where(and(eq(planVersions.studioId, studioId), eq(planVersions.planId, planId)))
    .orderBy(desc(planVersions.createdAt))
    .limit(limit);
}

// Reads an uploaded plan with AI and saves the result as a draft for the designer to check.
export async function runPlanExtraction(studioId: string, planId: string) {
  const where = and(eq(floorPlans.studioId, studioId), eq(floorPlans.id, planId));
  try {
    const plan = await getPlan(studioId, planId);
    if (!plan?.sourcePathname || !plan.sourceContentType) return;
    const file = await readPrivateFile(plan.sourcePathname);
    const { plan: geometry, scaleKnown } = geometryFromExtraction(await extractPlan(file, plan.sourceContentType));
    if (!geometry.rooms.length) {
      await db.update(floorPlans).set({ status: "failed", error: "No rooms could be found on that plan. Check it is a floor plan, or draw the plan yourself." }).where(where);
      return;
    }
    await db.update(floorPlans).set({ geometry, status: "draft", scaleConfirmed: scaleKnown ? "from_plan" : "no", error: null, updatedAt: new Date() }).where(where);
  } catch (error) {
    console.error("Plan extraction failed", planId, safeError(error));
    await db.update(floorPlans).set({ status: "failed", error: "The plan could not be read. Try again, or draw the plan yourself." }).where(where);
  }
}
