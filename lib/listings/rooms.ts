// Matching a listing photo to one of the project's rooms. The picture is looked at for the kind of room it shows
// ("kitchen", "main bedroom"), and this file works out which of the project's own rooms that is. Pure, so tests
// can check it. A guess is only a suggestion: the designer confirms every room in the picker.

export type RoomKind =
  | "kitchen"
  | "living"
  | "dining"
  | "family"
  | "main_bedroom"
  | "bedroom"
  | "kids_bedroom"
  | "bathroom"
  | "ensuite"
  | "powder"
  | "laundry"
  | "study"
  | "entry"
  | "hallway"
  | "media"
  | "rumpus"
  | "butlers_pantry"
  | "walk_in_robe"
  | "outdoor"
  | "garage"
  | "stairs";

// Words that name each kind of room, most specific first within a kind. Australian listing and design words.
const KIND_WORDS: [RoomKind, RegExp][] = [
  ["main_bedroom", /\b(main|master|primary|parents'?|owners'?)\b[\w\s]{0,12}\b(bed|bedroom|suite|retreat)\b/],
  ["ensuite", /\ben[\s-]?suite\b/],
  ["butlers_pantry", /\bbutler'?s?\b|\bscullery\b|\bpantry\b/],
  ["walk_in_robe", /\bwalk[\s-]?in (robe|wardrobe|closet)\b|\bwir\b|\bdressing room\b/],
  ["powder", /\bpowder\b|\bwc\b|\btoilet\b|\bguest bath/],
  ["kids_bedroom", /\b(kids?|child(ren)?'?s?|boys?'?|girls?'?)\b[\w\s]{0,12}\b(bed|bedroom|room)\b|\bnursery\b/],
  ["bedroom", /\bbed(room)?s?\b|\bguest room\b/],
  ["bathroom", /\bbath(room)?s?\b|\bshower\b|\bwet area\b/],
  ["laundry", /\blaundry\b|\butility\b|\bmud\s?room\b/],
  ["kitchen", /\bkitchen(ette)?\b/],
  ["dining", /\bdining\b|\bmeals\b|\bbreakfast nook\b/],
  ["family", /\bfamily\b/],
  ["media", /\bmedia\b|\btheatre\b|\btheater\b|\bcinema\b|\btv room\b/],
  ["rumpus", /\brumpus\b|\bplay\s?room\b|\bgames room\b/],
  ["study", /\bstudy\b|\boffice\b|\blibrary\b|\bwork ?space\b/],
  ["entry", /\bentry\b|\bentrance\b|\bfoyer\b|\bvestibule\b/],
  ["hallway", /\bhall(way)?\b|\bcorridor\b|\blanding\b/],
  ["stairs", /\bstair(s|case|well)?\b/],
  ["living", /\bliving\b|\blounge\b|\bsitting\b|\bdrawing room\b/],
  ["outdoor", /\boutdoor\b|\balfresco\b|\bdeck\b|\bpatio\b|\bbalcony\b|\bterrace\b|\bgarden\b|\byard\b|\bpool\b|\bcourtyard\b|\bveranda(h)?\b|\bporch\b/],
  ["garage", /\bgarage\b|\bcarport\b|\bworkshop\b/],
];

// When the project has no room of exactly that kind, the closest kind that does the same job is tried next.
const CLOSE_KINDS: Partial<Record<RoomKind, RoomKind[]>> = {
  family: ["living", "rumpus"],
  living: ["family", "media"],
  dining: ["kitchen", "family", "living"],
  kitchen: ["dining", "family"],
  main_bedroom: ["bedroom"],
  kids_bedroom: ["bedroom"],
  ensuite: ["bathroom"],
  powder: ["bathroom"],
  bathroom: ["ensuite"],
  butlers_pantry: ["kitchen"],
  walk_in_robe: ["main_bedroom", "bedroom"],
  rumpus: ["family", "media"],
  media: ["living", "rumpus"],
  entry: ["hallway"],
  hallway: ["entry"],
  stairs: ["hallway", "entry"],
};

export const roomKindNames: Record<RoomKind, string> = {
  kitchen: "Kitchen",
  living: "Living Room",
  dining: "Dining Room",
  family: "Family Room",
  main_bedroom: "Main Bedroom",
  bedroom: "Bedroom",
  kids_bedroom: "Kids Bedroom",
  bathroom: "Bathroom",
  ensuite: "Ensuite",
  powder: "Powder Room",
  laundry: "Laundry",
  study: "Study",
  entry: "Entry",
  hallway: "Hallway",
  media: "Media Room",
  rumpus: "Rumpus Room",
  butlers_pantry: "Butler's Pantry",
  walk_in_robe: "Walk In Robe",
  outdoor: "Outdoor",
  garage: "Garage",
  stairs: "Stairs",
};

const tidy = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[_/,&+.()-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The kind of room a few words describe, such as "Master Suite" or "alfresco", or null when they name none. */
export function roomKindOf(text: string | null | undefined): RoomKind | null {
  if (!text) return null;
  const words = tidy(text);
  if (!words) return null;
  for (const [kind, pattern] of KIND_WORDS) if (pattern.test(words)) return kind;
  return null;
}

/** A trailing number in a room name, so "Bedroom 2" can match a picture captioned "bedroom two" or "2nd bedroom". */
function roomNumber(text: string): number | null {
  const words = tidy(text);
  const digit = words.match(/\b(\d{1,2})(st|nd|rd|th)?\b/);
  if (digit) return Number(digit[1]);
  const named = ["one", "two", "three", "four", "five", "six"].findIndex((w) => new RegExp(`\\b${w}\\b`).test(words));
  if (named >= 0) return named + 1;
  const ordinal = ["first", "second", "third", "fourth", "fifth", "sixth"].findIndex((w) => new RegExp(`\\b${w}\\b`).test(words));
  return ordinal >= 0 ? ordinal + 1 : null;
}

export type ProjectRoom = { id: string; name: string; type?: string | null };

/**
 * Which of the project's rooms a picture of `label` belongs in, or null when none fits. An exact name wins, then
 * a room of the same kind (with the same number when the label has one), then a room of a close kind.
 */
export function suggestRoom(label: string | null | undefined, rooms: ProjectRoom[]): string | null {
  if (!label || !rooms.length) return null;
  const wanted = tidy(label);
  const exact = rooms.find((r) => tidy(r.name) === wanted);
  if (exact) return exact.id;

  const kind = roomKindOf(label);
  if (!kind) return null;
  const kindOf = (r: ProjectRoom) => roomKindOf(r.name) ?? roomKindOf(r.type);
  const pick = (k: RoomKind) => {
    const same = rooms.filter((r) => kindOf(r) === k);
    if (!same.length) return null;
    const number = roomNumber(label);
    return (number != null ? same.find((r) => roomNumber(r.name) === number) : null) ?? same[0];
  };
  const direct = pick(kind);
  if (direct) return direct.id;
  for (const close of CLOSE_KINDS[kind] ?? []) {
    const near = pick(close);
    if (near) return near.id;
  }
  return null;
}
