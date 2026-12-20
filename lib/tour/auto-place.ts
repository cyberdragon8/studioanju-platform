// Placing the chosen furniture on the plan automatically belongs to Floor Plans (lib/plans/auto-place.ts, owned
// there). Until that is on main, Build Your Tour keeps Furniture Placed as a check and links to Floor Plans, and
// Create the Photo Tour leaves unplaced pieces to be set out the way a designer would.
export const AUTO_PLACE_AVAILABLE = false;

export async function placeAutomatically(studioId: string, projectId: string): Promise<{ placed: number }> {
  void studioId;
  void projectId;
  return { placed: 0 };
}
