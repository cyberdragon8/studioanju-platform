import { describe, expect, it } from "vitest";
import { buildRenderPrompt, MAX_REFERENCE_IMAGES, type RenderItem } from "@/lib/renders/prompt";

const item = (slot: string, hasImage: boolean, extra: Partial<RenderItem> = {}): RenderItem => ({ slot, quantity: 1, productName: `${slot} Product`, materials: null, colour: null, sizeText: null, hasImage, ...extra });
const profile = { summary: "Warm and relaxed.", keywords: [], palette: [{ hex: "#e8dfd0", name: "Warm Sand" }], materials: ["oak", "linen"], avoid: ["high gloss"] };

describe("buildRenderPrompt", () => {
  it("tells the model to keep the real room when starting from a photo, and numbers the images in order", () => {
    const { prompt, imageOrder } = buildRenderPrompt({ roomName: "Living Room", roomSize: "6 m by 4.6 m", baseKind: "photo", profile, items: [item("Sofa", true, { materials: "linen", colour: "oatmeal", sizeText: "2200 mm wide" }), item("Rug", false), item("Lamp", true, { quantity: 2 })], notes: "  Keep the fireplace.  " });
    expect(imageOrder).toEqual(["The room as it is now", "Sofa: Sofa Product", "Lamp: Lamp Product"]);
    expect(prompt).toContain("Image 1 is a photograph of a client's living room as it is today:");
    expect(prompt).toContain("the same walls, windows, doors");
    expect(prompt).toContain("- Sofa, exactly one: Sofa Product (linen, oatmeal, 2200 mm wide). Image 2 is this exact product:");
    expect(prompt).toContain("- Rug, exactly one: Rug Product.");
    expect(prompt).not.toContain("Rug Product. Image");
    expect(prompt).toContain("- Lamp, exactly two: Lamp Product. Image 3 is this exact product:");
    expect(prompt).toContain("Colour palette: Warm Sand.");
    expect(prompt).toContain("Avoid: high gloss.");
    expect(prompt).toContain("Designer's notes: Keep the fireplace.");
    expect(prompt).toContain("The room measures 6 m by 4.6 m.");
  });
  it("explains a 3D view and asks for real finishes", () => {
    const { prompt, imageOrder } = buildRenderPrompt({ roomName: "Study", roomSize: null, baseKind: "view", profile: null, items: [], notes: null });
    expect(imageOrder).toEqual(["View from the 3D plan"]);
    expect(prompt).toContain("view from a 3D model of a study");
    expect(prompt).toContain("Replace the simple furniture shapes with the real pieces listed below");
    expect(prompt).not.toContain("Design direction");
  });
  it("works from words alone and starts product images at 1", () => {
    const { prompt, imageOrder } = buildRenderPrompt({ roomName: "Bedroom", roomSize: null, baseKind: "none", profile, items: [item("Bed", true)], notes: null });
    expect(imageOrder).toEqual(["Bed: Bed Product"]);
    expect(prompt).toContain("Image 1 is this exact product:");
  });
  it("puts each picture straight after the words that name it", () => {
    const { parts } = buildRenderPrompt({ roomName: "Living Room", roomSize: null, baseKind: "photo", profile: null, items: [item("Sofa", true), item("Rug", false), item("Lamp", true)], notes: null });
    const shape = parts.map((p) => ("image" in p ? p.image : "text"));
    expect(shape).toEqual(["text", 0, "text", 1, "text", 2, "text"]);
    const textBefore = (image: number) => (parts[parts.findIndex((p) => "image" in p && p.image === image) - 1] as { text: string }).text;
    expect(textBefore(0)).toMatch(/as it is today:$/);
    expect(textBefore(1)).toMatch(/Sofa, exactly one: Sofa Product\. Image 2 is this exact product:$/);
    expect(textBefore(2)).toContain("- Rug, exactly one: Rug Product.");
    expect(textBefore(2)).toMatch(/Lamp, exactly one: Lamp Product\. Image 3 is this exact product:$/);
  });
  it("never refers to more product images than the limit", () => {
    const many = Array.from({ length: MAX_REFERENCE_IMAGES + 3 }, (_, i) => item(`Item ${i + 1}`, true));
    const { imageOrder } = buildRenderPrompt({ roomName: "Living Room", roomSize: null, baseKind: "photo", profile: null, items: many, notes: null });
    expect(imageOrder).toHaveLength(1 + MAX_REFERENCE_IMAGES);
  });
  it("always forbids people and text", () => {
    expect(buildRenderPrompt({ roomName: "Hall", roomSize: null, baseKind: "none", profile: null, items: [], notes: null }).prompt).toContain("No people, no text, no logos");
  });
});

import { buildEditPrompt } from "@/lib/renders/prompt";

describe("buildEditPrompt", () => {
  it("asks for one change and tells the model to keep everything else", () => {
    const prompt = buildEditPrompt({ roomName: "Living Room", item: item("Sofa", true, { materials: "linen", colour: "oatmeal" }), notes: " Keep the cushions. " });
    expect(prompt).toContain("Image 1 is a finished interior render of a living room.");
    expect(prompt).toContain("Change one thing only: the sofa. Replace it with exactly one of this product: Sofa Product (linen, oatmeal).");
    expect(prompt).toContain("Image 2 shows this exact product.");
    expect(prompt).toContain("Keep everything else exactly as it is in image 1");
    expect(prompt).toContain("Designer's notes: Keep the cushions.");
  });
  it("does not refer to a second image when there is no product picture", () => {
    expect(buildEditPrompt({ roomName: "Study", item: item("Desk", false, { quantity: 2 }), notes: null })).not.toContain("Image 2");
  });
});

describe("renders show only real products", () => {
  it("tells the model to show the listed pieces and nothing else", () => {
    const { prompt } = buildRenderPrompt({ roomName: "Bedroom", roomSize: null, baseKind: "none", profile: null, items: [item("Bed", true)], notes: null });
    expect(prompt).toContain("Show every one of them, and nothing else");
    expect(prompt).toContain("If something is not listed, leave that space empty");
    expect(prompt).toContain("plain and neutral");
  });
  it("keeps the room's own walls and floor when starting from a photo", () => {
    const { prompt } = buildRenderPrompt({ roomName: "Bedroom", roomSize: null, baseKind: "photo", profile: null, items: [item("Bed", true)], notes: null });
    expect(prompt).toContain("Remove all of the existing loose furniture");
    expect(prompt).toContain("Keep the walls, floor and ceiling as they are in the photograph.");
  });
});
