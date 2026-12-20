// Matching the rooms read from a floor plan to the project's rooms, so "Bed 2" on a plan finds "Bedroom 2" and
// "Lounge" finds "Living Room". Pure, so the Check the Rooms panel and the tests share it.

export type RoomType =
  | "living"
  | "family"
  | "dining"
  | "kitchen"
  | "main"
  | "bedroom"
  | "ensuite"
  | "bathroom"
  | "powder"
  | "laundry"
  | "study"
  | "rumpus"
  | "entry"
  | "hall"
  | "robe"
  | "garage"
  | "outdoor"
  | "pantry"
  | "nursery"
  | "guest";

// Words that name each kind of room, most specific first. Checked in order, so "main bedroom" is main, not bedroom.
const typeWords: [RoomType, RegExp][] = [
  ["ensuite", /\b(ensuite|en suite|ens)\b/],
  ["main", /\b(master|main bed(room)?|mbr|parents?( retreat)?|principal)\b/],
  ["robe", /\b(wir|walk in robe|robe|wardrobe|dressing)\b/],
  ["powder", /\b(powder|pwd|wc|toilet|loo)\b/],
  ["bathroom", /\b(bath|bathroom|bth|shower)\b/],
  ["laundry", /(\b(laundry|ldry|ldy)\b|\bl'?\s?dry\b)/],
  ["pantry", /\b(pantry|butler'?s?|scullery)\b/],
  ["kitchen", /\b(kitchen|kit|kitch)\b/],
  ["dining", /\b(dining|din|meals)\b/],
  ["rumpus", /\b(rumpus|games|media|theatre|theater|cinema|activity|play ?room)\b/],
  ["family", /\b(family|fam)\b/],
  ["living", /\b(living|lounge|liv|sitting|great room)\b/],
  ["study", /\b(study|office|library|den|home office|studio)\b/],
  ["nursery", /\b(nursery|baby)\b/],
  ["guest", /\b(guest)\b/],
  ["bedroom", /\b(bed|bedroom|bdrm|br|bed rm)\b/],
  ["entry", /\b(entry|entrance|foyer|porch entry|vestibule)\b/],
  ["hall", /\b(hall|hallway|corridor|passage|gallery)\b/],
  ["garage", /\b(garage|carport|car space)\b/],
  ["outdoor", /\b(alfresco|deck|patio|balcony|terrace|courtyard|verandah|veranda|porch|outdoor)\b/],
];

// Kinds of room that are close enough to suggest when the exact kind is not found.
const near: Partial<Record<RoomType, RoomType[]>> = {
  living: ["family", "rumpus"],
  family: ["living", "rumpus"],
  rumpus: ["family", "living"],
  main: ["bedroom"],
  bedroom: ["main", "guest", "nursery"],
  guest: ["bedroom"],
  nursery: ["bedroom"],
  bathroom: ["ensuite", "powder"],
  ensuite: ["bathroom"],
  powder: ["bathroom"],
  entry: ["hall"],
  hall: ["entry"],
  kitchen: ["pantry"],
  pantry: ["kitchen"],
};

const numberWords: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

export type ReadName = { type: RoomType | null; number: number | null; words: string[] };

/** What a room name says: its kind, its number (Bed 2 is 2), and its plain words. */
export function readRoomName(name: string): ReadName {
  const clean = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const type = typeWords.find(([, pattern]) => pattern.test(clean))?.[0] ?? null;
  const digits = clean.match(/\b(\d{1,2})\b/);
  const worded = clean.split(" ").find((w) => w in numberWords);
  const words = clean.split(" ").filter((w) => w.length > 1 && !/^\d+$/.test(w) && w !== "and" && w !== "room");
  return { type, number: digits ? Number(digits[1]) : worded ? numberWords[worded] : null, words };
}

/**
 * How well a room read from a plan matches a project room, from 0 to 1. The same kind and number is a full match.
 * The main bedroom counts as Bedroom 1. A near kind (Lounge and Family) is a weak match. Otherwise shared words count.
 */
export function roomNameScore(planName: string, projectName: string): number {
  if (planName.trim().toLowerCase() === projectName.trim().toLowerCase()) return 1;
  const a = readRoomName(planName);
  const b = readRoomName(projectName);
  const shared = a.words.filter((w) => b.words.includes(w)).length;
  const overlap = shared / Math.max(1, new Set([...a.words, ...b.words]).size);
  if (a.type && b.type) {
    const sameNumber = a.number === b.number;
    if (a.type === b.type) {
      if (sameNumber) return 0.95;
      // One has a number and the other does not, such as Bedroom and Bedroom 2.
      if (a.number === null || b.number === null) return 0.75;
      return 0.45;
    }
    const mainAndOne = (a.type === "main" && b.type === "bedroom" && b.number === 1) || (b.type === "main" && a.type === "bedroom" && a.number === 1);
    if (mainAndOne) return 0.85;
    if (near[a.type]?.includes(b.type)) return sameNumber ? 0.55 : 0.4;
    return Math.min(0.3, overlap * 0.5);
  }
  return Math.min(0.7, overlap * 0.9);
}

export type ProjectRoom = { id: string; name: string; lengthMm?: number | null; widthMm?: number | null };
export type PlanSpace = { id: string; name: string; roomId?: string | null; width: number; depth: number };
export type Suggestion = { roomId: string; name: string; score: number };
export type RoomMatch = { planRoomId: string; roomId: string | null; suggestions: Suggestion[]; createName: string | null };

// Only matches at least this good are suggested or chosen.
export const SUGGEST_FROM = 0.35;
export const CHOOSE_FROM = 0.5;

// A small lift when a project room's recorded size is close to the plan room's size, so Bedroom 2 and Bedroom 3 can
// be told apart when the names alone do not.
function sizeLift(space: PlanSpace, room: ProjectRoom) {
  if (!room.lengthMm || !room.widthMm) return 0;
  const long = Math.max(space.width, space.depth);
  const short = Math.min(space.width, space.depth);
  const off = Math.max(Math.abs(long - room.lengthMm) / room.lengthMm, Math.abs(short - room.widthMm) / room.widthMm);
  return off <= 0.1 ? 0.04 : off <= 0.2 ? 0.02 : 0;
}

/**
 * For each plan room: the project rooms it might be, best first, and the one to choose. Each project room is
 * chosen for one plan room at most, best matches first. A plan room already linked keeps its link. A plan room with
 * no good match offers to create a room with its own name.
 */
export function suggestRoomMatches(spaces: PlanSpace[], projectRooms: ProjectRoom[]): RoomMatch[] {
  const valid = new Set(projectRooms.map((r) => r.id));
  const scored = spaces.map((space) => ({
    space,
    suggestions: projectRooms
      .map((room) => ({ roomId: room.id, name: room.name, score: Math.min(1, Math.round((roomNameScore(space.name, room.name) + sizeLift(space, room)) * 100) / 100) }))
      .filter((s) => s.score >= SUGGEST_FROM)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, 4),
  }));

  const chosen = new Map<string, string>();
  const taken = new Set<string>();
  for (const { space } of scored) {
    if (space.roomId && valid.has(space.roomId) && !taken.has(space.roomId)) {
      chosen.set(space.id, space.roomId);
      taken.add(space.roomId);
    }
  }
  const pairs = scored
    .filter(({ space }) => !chosen.has(space.id))
    .flatMap(({ space, suggestions }) => suggestions.filter((s) => s.score >= CHOOSE_FROM).map((s) => ({ spaceId: space.id, roomId: s.roomId, score: s.score })))
    .sort((a, b) => b.score - a.score);
  for (const pair of pairs) {
    if (chosen.has(pair.spaceId) || taken.has(pair.roomId)) continue;
    chosen.set(pair.spaceId, pair.roomId);
    taken.add(pair.roomId);
  }
  return scored.map(({ space, suggestions }) => {
    const roomId = chosen.get(space.id) ?? null;
    return { planRoomId: space.id, roomId, suggestions, createName: roomId ? null : tidyRoomName(space.name) };
  });
}

const titleWord = (w: string) => (w.length <= 2 && /^(wc|wir)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
const expansions: [RegExp, string][] = [
  [/^bed\b/i, "Bedroom"],
  [/^br\b/i, "Bedroom"],
  [/^ens\b/i, "Ensuite"],
  [/^ldry\b/i, "Laundry"],
  [/^liv\b/i, "Living"],
  [/^din\b/i, "Dining"],
  [/^kit\b/i, "Kitchen"],
  [/^mbr\b/i, "Main Bedroom"],
];

/** A plan label made into a tidy room name in Title Case: "BED 2" becomes "Bedroom 2". */
export function tidyRoomName(name: string): string {
  let text = name.replace(/\s+/g, " ").trim();
  for (const [pattern, full] of expansions) text = text.replace(pattern, full);
  return text
    .split(" ")
    .map((w) => (/\d/.test(w) ? w : titleWord(w)))
    .join(" ")
    .slice(0, 80);
}
