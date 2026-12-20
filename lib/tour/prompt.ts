import type { StyleProfileContent } from "@/lib/db/schema";
import type { RenderItem, RenderPart } from "@/lib/renders/prompt";

// The instruction sent to the image model for one room of a photo tour. Pure, so it can be tested and shown to the
// designer. It follows the render prompt (lib/renders/prompt.ts): each product's picture straight after its name.
//
// Image 1 is always the plain 360 degree view captured from the 3D model. It has been turned sideways so that the
// placed furniture sits in the middle of the picture and the left and right edges fall on the quietest stretch of
// wall (see chooseCentreYaw in lib/tour/geometry.ts). Image models compose around the middle of a picture, so this
// keeps them true to where the furniture really is, and keeps the join at the edges on plain wall.

// The image model accepts 14 pictures. One is the 360 degree view, so up to 13 products can be shown.
export const MAX_TOUR_REFERENCES = 12;

export type PanoramaPromptInput = {
  roomName: string;
  roomSize: string | null;
  profile: StyleProfileContent | null;
  items: RenderItem[];
  finishes?: string[];
  notes: string | null;
  // Whether plain furniture shapes in the 3D view mark where furniture has been placed on the plan.
  blocks: boolean;
};

const countWord = (n: number) => (n === 1 ? "one" : n === 2 ? "two" : n === 3 ? "three" : String(n));

export function buildPanoramaPrompt(input: PanoramaPromptInput): { prompt: string; parts: RenderPart[] } {
  const lines: string[] = [];
  const parts: RenderPart[] = [];
  let pending: string[] = [];
  let images = 0;
  const say = (...text: string[]) => {
    lines.push(...text);
    pending.push(...text);
  };
  const show = () => {
    if (pending.length) parts.push({ text: pending.join("\n") });
    pending = [];
    parts.push({ image: images });
    images += 1;
  };
  const room = input.roomName.toLowerCase();

  say(
    `Image 1 is a 360 degree equirectangular panorama, exactly twice as wide as it is high, rendered from a plain 3D model of a ${room}. The camera stands in the room at eye height. It shows the true shape of the room: where every wall, corner, doorway and window is, the ceiling and the floor.`,
  );
  show();
  say(
    "The picture uses equirectangular projection: straight lines appear curved, the left edge and the right edge look in the same direction and must join up seamlessly when wrapped round, the top row looks straight up at the ceiling and the bottom row looks straight down at the floor.",
    `Create a photorealistic 360 degree equirectangular panorama of this same ${room}, finished and furnished. Keep exactly the same projection, the same 2:1 framing, the same camera position and height, and every wall, corner, doorway and window in exactly the same place in the picture. Do not add, move, widen or remove any doorway or window. Doorways stay open and show a soft glimpse of the next room. Windows show soft daylight outside.`,
    "Give the room realistic floors, wall finishes, a ceiling, skirting boards, door and window frames, and natural daylight.",
  );
  if (input.roomSize) say(`The room measures ${input.roomSize}. Keep every piece in true proportion to it.`);
  if (input.profile) {
    say(`Design direction: ${input.profile.summary}`);
    if (input.profile.palette.length) say(`Colour palette: ${input.profile.palette.map((c) => c.name || c.hex).join(", ")}.`);
    if (input.profile.avoid.length) say(`Avoid: ${input.profile.avoid.join(", ")}.`);
  }

  if (input.items.length) {
    say(
      input.blocks
        ? "Plain, untextured furniture shapes in image 1 mark where furniture stands and its true size. Replace each shape with the matching piece below, in exactly that place, facing the same way, at that size. A piece without a shape goes where an interior designer would put it."
        : "Arrange the pieces below the way an interior designer would for this room, at true scale, against the walls and around the room rather than all in one spot.",
      "Furnish the room with exactly these pieces and nothing else. Each is a real product the studio will supply. Show each one exactly as many times as its quantity, never more.",
      "Reproduce each product faithfully from its photo: the same shape, proportions, legs or base, materials, colours and details. Do not restyle, simplify or substitute any of them.",
    );
    for (const item of input.items) {
      const details = [item.materials, item.colour, item.sizeText].filter(Boolean).join(", ");
      const line = `- ${item.quantity} x ${item.slot}: ${item.productName}${details ? ` (${details})` : ""}.`;
      if (item.hasImage && images <= MAX_TOUR_REFERENCES) {
        say(`${line} Image ${images + 1} is this exact product:`);
        show();
      } else {
        say(line);
      }
    }
    say(`Count check before you finish: ${input.items.map((i) => `${countWord(i.quantity)} ${i.slot.toLowerCase()}`).join(", ")}. No pairs or extra copies of any piece.`);
  }

  const finishes = (input.finishes ?? []).map((f) => f.trim()).filter(Boolean).slice(0, 12);
  if (finishes.length) say(`Finishes: ${finishes.join("; ")}.`);
  say(
    "Do not add any furniture, lighting, rugs, cushions, throws, bedding, curtains, art, mirrors, plants, flowers, vases, books, bowls or other objects that are not in the list. If something is not listed, leave that space empty. A sparse room is correct.",
    finishes.length ? "Apply the finishes listed above to the surfaces they name. Any surface without a listed finish stays plain and neutral." : "Keep the walls, floor and ceiling plain and neutral: soft white walls, a light timber floor and a white ceiling.",
  );
  if (input.notes?.trim()) say(`Designer's notes: ${input.notes.trim()}`);
  say("Style of image: editorial interiors photography, natural daylight, realistic materials, light and shadows, true to life proportions. No people, no text, no logos, no watermarks.");
  parts.push({ text: pending.join("\n") });
  return { prompt: lines.join("\n"), parts };
}

// Up to this many site photos of a room are sent. With the products, the picture count stays inside the model's 14.
export const MAX_SITE_PHOTOS = 4;
export const MAX_PHOTO_TOUR_REFERENCES = 9;

export type PhotoPanoramaPromptInput = Omit<PanoramaPromptInput, "blocks"> & { photos: number };

// The instruction for a room made from its site photos, when the project has no floor plan to draw the room from.
// Images 1 to n are the room as it is now. The model keeps its shape, windows, doors and fixed features, takes away
// the current owner's things and furnishes it with the chosen products, as one 360 degree picture.
export function buildPhotoPanoramaPrompt(input: PhotoPanoramaPromptInput): { prompt: string; parts: RenderPart[] } {
  const lines: string[] = [];
  const parts: RenderPart[] = [];
  let pending: string[] = [];
  let images = 0;
  const say = (...text: string[]) => {
    lines.push(...text);
    pending.push(...text);
  };
  const show = () => {
    if (pending.length) parts.push({ text: pending.join("\n") });
    pending = [];
    parts.push({ image: images });
    images += 1;
  };
  const room = input.roomName.toLowerCase();
  const photos = Math.max(1, Math.min(input.photos, MAX_SITE_PHOTOS));

  say(photos === 1 ? `Image 1 is a photo of a real ${room} as it is today.` : `Images 1 to ${photos} are photos of one real ${room} as it is today, taken from different spots.`);
  for (let i = 0; i < photos; i++) show();
  say(
    `Create a photorealistic 360 degree equirectangular panorama of this same ${room}, exactly twice as wide as it is high, as if taken by a 360 camera standing in the middle of the room at eye height.`,
    "The picture uses equirectangular projection: straight lines appear curved, the left edge and the right edge look in the same direction and must join up seamlessly when wrapped round, the top row looks straight up at the ceiling and the bottom row looks straight down at the floor.",
    "Keep the room true to the photos: the same shape and size, the same windows, doors, ceiling, built in joinery and fixed features, in the same places relative to each other. Where the photos do not show part of the room, continue it plainly and believably.",
    "Take away everything the current owner has in the room: their furniture, rugs, art, clutter and personal things. Then furnish it as described below.",
  );
  if (input.roomSize) say(`The room measures ${input.roomSize}. Keep every piece in true proportion to it.`);
  if (input.profile) {
    say(`Design direction: ${input.profile.summary}`);
    if (input.profile.palette.length) say(`Colour palette: ${input.profile.palette.map((c) => c.name || c.hex).join(", ")}.`);
    if (input.profile.avoid.length) say(`Avoid: ${input.profile.avoid.join(", ")}.`);
  }
  if (input.items.length) {
    say(
      "Arrange the pieces below the way an interior designer would for this room, at true scale, against the walls and around the room rather than all in one spot.",
      "Furnish the room with exactly these pieces and nothing else. Each is a real product the studio will supply. Show each one exactly as many times as its quantity, never more.",
      "Reproduce each product faithfully from its photo: the same shape, proportions, legs or base, materials, colours and details. Do not restyle, simplify or substitute any of them.",
    );
    for (const item of input.items) {
      const details = [item.materials, item.colour, item.sizeText].filter(Boolean).join(", ");
      const line = `- ${item.quantity} x ${item.slot}: ${item.productName}${details ? ` (${details})` : ""}.`;
      if (item.hasImage && images < photos + MAX_PHOTO_TOUR_REFERENCES) {
        say(`${line} Image ${images + 1} is this exact product:`);
        show();
      } else {
        say(line);
      }
    }
    say(`Count check before you finish: ${input.items.map((i) => `${countWord(i.quantity)} ${i.slot.toLowerCase()}`).join(", ")}. No pairs or extra copies of any piece.`);
  } else {
    say("Leave the room empty of furniture, finished and freshly painted, ready for the new design.");
  }
  const finishes = (input.finishes ?? []).map((f) => f.trim()).filter(Boolean).slice(0, 12);
  if (finishes.length) say(`Finishes: ${finishes.join("; ")}. Apply them to the surfaces they name. Any other surface keeps its look from the photos, cleaned and refreshed.`);
  say("Do not add any furniture, lighting, rugs, cushions, throws, bedding, curtains, art, mirrors, plants, flowers, vases, books, bowls or other objects that are not in the list. A sparse room is correct.");
  if (input.notes?.trim()) say(`Designer's notes: ${input.notes.trim()}`);
  say("Style of image: editorial interiors photography, natural daylight, realistic materials, light and shadows, true to life proportions. No people, no text, no logos, no watermarks.");
  parts.push({ text: pending.join("\n") });
  return { prompt: lines.join("\n"), parts };
}
