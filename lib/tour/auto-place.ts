import "server-only";
import { placeFurnitureForStudio } from "@/lib/plans/auto-place";
import { autoPlaceOutcome } from "./auto-place-note";

// Placing the chosen furniture on the plan belongs to Floor Plans (lib/plans/auto-place.ts). Create the Photo Tour
// calls it from its background job, with no signed-in person, for the plan the tour is built from.
export const AUTO_PLACE_AVAILABLE = true;

export async function placeAutomatically(studioId: string, projectId: string, options: { planId?: string | null; userId?: string | null } = {}) {
  const result = await placeFurnitureForStudio(studioId, projectId, null, { planId: options.planId ?? undefined, userId: options.userId ?? null });
  return autoPlaceOutcome(result);
}
