import { z } from "zod";

// The forms of Settings, Trends. Shared by the forms and the server actions.

export const trendSettingsSchema = z.object({
  collect: z.boolean(),
  useProducts: z.boolean(),
  useFinishes: z.boolean(),
  strength: z.enum(["subtle", "balanced", "strong"], "Choose how strongly trends count"),
  excludeFading: z.boolean(),
});
export type TrendSettingsInput = z.infer<typeof trendSettingsSchema>;

export const themeSchema = z.object({
  kind: z.enum(["colour", "material", "finish", "form", "style", "mood"], "Choose a kind"),
  name: z.string().trim().min(2, "Name the theme, like Warm Clay Neutrals").max(60, "Keep the name under 60 characters"),
  description: z.string().trim().max(400, "Keep this under 400 characters"),
  colourHex: z
    .string()
    .trim()
    .refine((v) => v === "" || /^#[0-9a-fA-F]{6}$/.test(v), "Enter a colour like #B8876B, or leave it empty"),
  momentum: z.enum(["rising", "steady", "fading"], "Choose the momentum"),
  words: z.string().trim().max(300, "Keep this under 300 characters"),
});
export type ThemeInput = z.infer<typeof themeSchema>;

export const emptyTheme: ThemeInput = { kind: "colour", name: "", description: "", colourHex: "", momentum: "rising", words: "" };

export const sourceNoteSchema = z.object({ text: z.string().trim().min(3, "Write a few words").max(600, "Keep the note under 600 characters") });

const url = (message: string) =>
  z
    .string()
    .trim()
    .max(500)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === "https:" || u.protocol === "http:";
      } catch {
        return false;
      }
    }, message);

export const newSourceSchema = z.object({
  name: z.string().trim().min(2, "Enter the source's name").max(80, "Keep the name under 80 characters"),
  website: url("Enter the website address, starting with https://"),
  feedUrl: z.union([z.literal(""), url("Enter the feed address, starting with https://, or leave it empty")]),
  region: z.enum(["AU", "US", "EU", "Global"]),
  kind: z.enum(["magazine", "website", "forecast", "fair"]),
});
export type NewSourceInput = z.infer<typeof newSourceSchema>;
export const emptySource: NewSourceInput = { name: "", website: "", feedUrl: "", region: "AU", kind: "website" };

export const projectTrendModeSchema = z.enum(["default", "on", "off"]);

/** The words of a theme typed as a comma separated list: materials, colour words, styles and other words. */
export const parseWords = (v: string) =>
  [...new Set(v.split(",").map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3))].slice(0, 16).map((t) => t.slice(0, 40));
