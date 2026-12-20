import { describe, expect, it } from "vitest";
import type { StyleProfileContent } from "@/lib/db/schema";
import { addKeyImage, isKeyImage, PROFILE_LIMITS, removeKeyImage } from "@/lib/inspiration/key-images";

const analysis = { description: "A lounge", styleTags: ["coastal", "Hamptons"], materials: ["linen", "oak"], mood: "calm", palette: [{ hex: "#EEE8DD", name: "Limed grey" }, { hex: "#223344", name: "Navy" }] };
const profile: StyleProfileContent = { summary: "Light and relaxed coastal look.", keywords: ["Coastal"], palette: [{ hex: "#eee8dd", name: "Sand" }], materials: ["rattan"], avoid: ["chrome"] };

describe("key images", () => {
  it("adds only new words and colours and remembers them", () => {
    const next = addKeyImage(profile, "a", analysis);
    expect(next.keywords).toEqual(["Coastal", "Hamptons"]);
    expect(next.materials).toEqual(["rattan", "linen", "oak"]);
    expect(next.palette.map((c) => c.hex)).toEqual(["#eee8dd", "#223344"]);
    expect(next.keyImages).toEqual([{ itemId: "a", keywords: ["Hamptons"], materials: ["linen", "oak"], palette: ["#223344"] }]);
    expect(isKeyImage(next, "a")).toBe(true);
    expect(next.summary).toBe(profile.summary);
  });

  it("starts a profile when there is none and adds a picture once", () => {
    const next = addKeyImage(null, "a", analysis);
    expect(next.summary).toBe("");
    expect(addKeyImage(next, "a", analysis)).toBe(next);
  });

  it("keeps within the form's limits", () => {
    const full = { ...profile, keywords: Array.from({ length: PROFILE_LIMITS.keywords }, (_, i) => `word ${i}`) };
    expect(addKeyImage(full, "a", analysis).keywords).toHaveLength(PROFILE_LIMITS.keywords);
  });

  it("removes only what the picture added", () => {
    const back = removeKeyImage(addKeyImage(profile, "a", analysis), "a");
    expect(back).toEqual({ ...profile, keyImages: [] });
    expect(removeKeyImage(profile, "b")).toBe(profile);
  });
});
