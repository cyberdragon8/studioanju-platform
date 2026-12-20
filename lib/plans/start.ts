import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { floorPlans } from "@/lib/db/schema";
import { jobs } from "@/lib/jobs/start";
import { emptyPlan } from "./geometry";

// Records a stored floor plan file and starts reading it, the same way for an upload on Floor Plans and for a
// floor plan imported from a property listing. The caller has already checked the file is a PDF, JPG, PNG or WebP.
export async function startPlanFromFile(input: { studioId: string; userId: string; projectId: string; name: string; pathname: string; contentType: string; sizeBytes: number; via?: string }) {
  const [plan] = await db
    .insert(floorPlans)
    .values({ studioId: input.studioId, projectId: input.projectId, name: input.name, sourcePathname: input.pathname, sourceContentType: input.contentType, sourceSizeBytes: input.sizeBytes, status: "extracting", geometry: emptyPlan(), createdBy: input.userId })
    .returning({ id: floorPlans.id });
  await audit({ studioId: input.studioId, userId: input.userId, action: "plan.uploaded", targetType: "floor_plan", targetId: plan.id, meta: { projectId: input.projectId, ...(input.via ? { via: input.via } : {}) } });
  await jobs.readPlan(input.studioId, plan.id);
  return plan.id;
}
