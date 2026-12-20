import type { StyleProfileContent } from "@/lib/db/schema";
import { countList, countWord, pieceCount } from "./check-rules";

// Builds the instruction sent to the image model for a room render. Pure, so it can be tested and shown to the designer.

export type RenderItem = { slot: string; quantity: number; productName: string; materials: string | null; colour: string | null; sizeText: string | null; hasImage: boolean };

// Under a scheme's small room impression, which always comes second to the scheme's products.
export const IMPRESSION_CAPTION = "Indicative. The products listed are what you buy.";
export const RENDER_CAPTION = "Indicative visualisation only. Colours, proportions and products may differ from what is supplied.";
// Product pictures sent with a render. The image model accepts up to 14 images, and one is kept for the starting picture.
export const MAX_REFERENCE_IMAGES = 12;

// The message sent to the image model, in order. A number stands for that image in the list of pictures sent.
// Each product's picture follows straight after its name, which keeps the model from mixing products up.
export type RenderPart = { text: string } | { image: number };

// finishes: the paints, tiles, floors and fabrics chosen for the room, one line each, such as
// "Feature wall: Dulux Natural White (paint, low sheen, #ece6da)".
// baseKind "plan" starts from a floor plan picture, "inspiration" takes only the mood of an inspiration picture, and
// "render" refines an earlier render. direction holds the render studio's lines (style words, light, camera, shape);
// without it the picture is asked for at eye level in natural daylight, as before.
export function buildRenderPrompt(input: {
  roomName: string;
  roomSize: string | null;
  baseKind: "photo" | "view" | "none" | "plan" | "inspiration" | "render";
  profile: StyleProfileContent | null;
  items: RenderItem[];
  notes: string | null;
  finishes?: string[];
  direction?: string[];
}): { prompt: string; imageOrder: string[]; parts: RenderPart[] } {
  const lines: string[] = [];
  const imageOrder: string[] = [];
  const parts: RenderPart[] = [];
  let pending: string[] = [];
  const say = (...text: string[]) => {
    lines.push(...text);
    pending.push(...text);
  };
  const show = (label: string) => {
    if (pending.length) parts.push({ text: pending.join("\n") });
    pending = [];
    parts.push({ image: imageOrder.length });
    imageOrder.push(label);
  };
  const next = () => imageOrder.length + 1;

  if (input.baseKind === "photo") {
    say(`Image ${next()} is a photograph of a client's ${input.roomName.toLowerCase()} as it is today:`);
    show("The room as it is now");
    say(`Create a photorealistic interior design photograph of this same room after it has been restyled. Keep the room itself exactly as it is: the same walls, windows, doors, ceiling, fixed joinery, floor area and camera position. Remove all of the existing loose furniture, rugs, lighting and decoration, and furnish it with only the pieces listed below.`);
  } else if (input.baseKind === "view") {
    say(`Image ${next()} is a view from a 3D model of a ${input.roomName.toLowerCase()}. It shows the true shape of the room: where the walls, doorways and windows are, and the camera position. Its floors, walls and lighting are a rough guide to the chosen finishes. The simple furniture shapes in it mark where each piece sits and how big it is:`);
    show("View from the 3D plan");
    say(`Create a photorealistic interior design photograph of this same room, finished and furnished. Keep the walls, doorways, windows and camera position exactly as shown. Give the room realistic floors, wall finishes, ceiling, skirting, window frames and natural daylight. Replace the simple furniture shapes with the real pieces listed below, at the same size and in the same places.`);
  } else if (input.baseKind === "plan") {
    say(`Image ${next()} is the floor plan of the client's home:`);
    show("The floor plan");
    say(`Find the ${input.roomName.toLowerCase()} on this plan. Create a photorealistic interior design photograph taken inside that room, finished and furnished. Keep its true shape from the plan: where every wall, doorway and window is, and its proportions. Give it realistic floors, wall finishes, ceiling, skirting, window frames and natural light, and furnish it with only the pieces listed below. Do not show the plan itself.`);
  } else if (input.baseKind === "inspiration") {
    say(`Image ${next()} is an inspiration picture the designer chose for its mood:`);
    show("Inspiration picture");
    say(`Create a photorealistic interior design photograph of a ${input.roomName.toLowerCase()}, furnished with only the pieces listed below. Take only the mood, light, colours and styling from the inspiration picture. Do not copy its room, its layout or any of its furniture or objects.`);
  } else if (input.baseKind === "render") {
    say(`Image ${next()} is an earlier render of this ${input.roomName.toLowerCase()}:`);
    show("Earlier render");
    say(`Create a refined version of this same photograph. Keep the room, the camera position and the layout as they are, apply the designer's notes below, and furnish it with only the pieces listed below.`);
  } else {
    say(`Create a photorealistic interior design photograph of a ${input.roomName.toLowerCase()}, furnished with only the pieces listed below.`);
  }

  if (input.roomSize) say(`The room measures ${input.roomSize}. Keep furniture in true proportion to it.`);

  if (input.profile) {
    say(`Design direction: ${input.profile.summary}`);
    if (input.profile.palette.length) say(`Colour palette: ${input.profile.palette.map((c) => c.name || c.hex).join(", ")}.`);
    if (input.profile.avoid.length) say(`Avoid: ${input.profile.avoid.join(", ")}.`);
  }

  if (input.items.length) {
    say(
      `The room contains exactly these pieces: ${countList(input.items.map((i) => ({ quantity: i.quantity, name: i.slot })))}. No more and no fewer of each.`,
      "Each is a real product the studio will supply. Show every one of them, and nothing else.",
      "Reproduce each product faithfully from its photo: the same shape, proportions, legs or base, materials, colours and details. Do not restyle, simplify or substitute any of them.",
    );
    const limit = MAX_REFERENCE_IMAGES + (input.baseKind === "none" ? 0 : 1);
    for (const item of input.items) {
      const details = [item.materials, item.colour, item.sizeText].filter(Boolean).join(", ");
      const line = `- ${item.slot}, exactly ${countWord(pieceCount(item.quantity))}: ${item.productName}${details ? ` (${details})` : ""}.`;
      if (item.hasImage && imageOrder.length < limit) {
        say(`${line} Image ${next()} is this exact product:`);
        show(`${item.slot}: ${item.productName}`);
      } else {
        say(line);
      }
    }
  }

  const finishes = (input.finishes ?? []).map((f) => f.trim()).filter(Boolean).slice(0, 12);
  if (finishes.length) say(`Finishes: ${finishes.join("; ")}.`);
  say(
    "Do not add furniture, lamps, art or decor that is not listed. That includes lighting, rugs, cushions, throws, bedding, curtains, mirrors, plants, flowers, vases, books, bowls and every other object. Do not repeat a listed piece to fill space. If something is not listed, leave that space empty. A sparse room is correct.",
    finishes.length
      ? "Apply the finishes listed above to the surfaces they name. Any surface without a listed finish stays as it is now, or plain and neutral."
      : input.baseKind === "photo" || input.baseKind === "render"
        ? `Keep the walls, floor and ceiling as they are in the ${input.baseKind === "photo" ? "photograph" : "earlier render"}.`
        : "Keep the walls, floor and ceiling plain and neutral: white walls, a light timber floor and a white ceiling.",
  );
  if (input.notes?.trim()) say(`Designer's notes: ${input.notes.trim()}`);
  if (input.direction?.length) {
    say(...input.direction);
    say("Style of image: editorial interiors photography, realistic materials and shadows, true to life proportions, sharp and detailed. No people, no text, no logos, no watermarks.");
  } else {
    say("Style of image: editorial interiors photography, eye level, natural daylight, realistic materials and shadows, true to life proportions. No people, no text, no logos, no watermarks.");
  }
  parts.push({ text: pending.join("\n") });
  return { prompt: lines.join("\n"), imageOrder, parts };
}

// For a message where the text comes first and the pictures follow, in order.
export const textThenImages = (text: string, count: number): RenderPart[] => [{ text }, ...Array.from({ length: count }, (_, image) => ({ image }))];

// The instruction for changing one piece in a finished render and leaving the rest alone.
export function buildEditPrompt(input: { roomName: string; item: RenderItem; notes: string | null }): string {
  const { item } = input;
  const details = [item.materials, item.colour, item.sizeText].filter(Boolean).join(", ");
  return [
    `Image 1 is a finished interior render of a ${input.roomName.toLowerCase()}.`,
    `Change one thing only: the ${item.slot.toLowerCase()}. Replace it with exactly ${countWord(pieceCount(item.quantity))} of this product: ${item.productName}${details ? ` (${details})` : ""}.`,
    item.hasImage ? "Image 2 shows this exact product. Reproduce it faithfully: the same shape, proportions, legs or base, materials, colours and details." : "",
    "Keep everything else exactly as it is in image 1: the room, the camera position, the lighting, every other piece of furniture, the rug, the art and the styling. Put the new piece in the same place and at a true to life size, with matching light and shadow.",
    input.notes?.trim() ? `Designer's notes: ${input.notes.trim()}` : "",
    "No people, no text, no logos, no watermarks.",
  ]
    .filter(Boolean)
    .join("\n");
}

// The instruction for taking things out of a finished render that are not among its products. notes holds what to
// remove, as the check worded it, such as "Remove 2 extra armchairs, extra floor lamp."
export function buildRemovePrompt(input: { roomName: string; notes: string | null; items: RenderItem[] }): string {
  const keep = countList(input.items.map((i) => ({ quantity: i.quantity, name: i.slot })));
  return [
    `Image 1 is a finished interior render of a ${input.roomName.toLowerCase()}.`,
    `Some things in it should not be there. ${input.notes?.trim() || "Remove anything that is not one of the pieces listed below."}`,
    "Take out only those things. Where they stood, show the floor, wall or window that would be behind them, with matching light and shadow.",
    keep ? `The room must keep ${keep}, each exactly as it is now.` : "",
    "Keep everything else exactly as it is in image 1: the room, the camera position, the lighting and every remaining piece. Do not add anything.",
    "No people, no text, no logos, no watermarks.",
  ]
    .filter(Boolean)
    .join("\n");
}
