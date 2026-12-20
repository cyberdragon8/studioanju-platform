// What the Place the Furniture step of Create the Photo Tour says on its timeline. Pure, so it is tested. Placing is
// a help, not a must: when nothing can be placed (no linked rooms, nothing chosen), the run goes on and the pieces
// are set out the way a designer would.

export type PlaceResult = { ok: true; placed: number } | { ok: false; formError: string };

export function autoPlaceOutcome(result: PlaceResult): { placed: number; note: string } {
  if (!result.ok) return { placed: 0, note: `Nothing placed: ${result.formError.replace(/\.$/, "")}. Pieces are set out the way a designer would.` };
  if (result.placed === 0) return { placed: 0, note: "Everything was already placed" };
  return { placed: result.placed, note: result.placed === 1 ? "1 piece placed" : `${result.placed} pieces placed` };
}
