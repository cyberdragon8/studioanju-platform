import "server-only";
import { generateText } from "ai";
import type { RenderPart } from "@/lib/renders/prompt";
import { aiMocked, models } from "./models";

const mockPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

export type RenderImage = { data: Buffer; contentType: string };

/**
 * Shape and size of the picture asked for. Room renders are asked for at the model's largest size, 4K, so the stored
 * original is sharp enough for print and full screen; the page shows resized copies. With no shape given, the model
 * follows the starting image.
 */
export type RenderOutput = { aspectRatio?: "3:2" | "4:5" | "1:1" | "16:9"; imageSize?: "2K" | "4K" };

// Sends the instruction and images to the image model, each picture where the instruction places it, and returns the
// picture with what the call cost as the gateway reports it (US dollars), when it says.
export async function renderRoom(parts: RenderPart[], images: RenderImage[], output: RenderOutput = {}): Promise<{ image: Buffer; costUsd: number | null }> {
  if (aiMocked()) return { image: mockPng, costUsd: 0 };
  const content = parts.map((part) =>
    "text" in part ? { type: "text" as const, text: part.text } : { type: "file" as const, mediaType: images[part.image].contentType, data: images[part.image].data },
  );
  const imageConfig = { ...(output.aspectRatio ? { aspectRatio: output.aspectRatio } : {}), ...(output.imageSize ? { imageSize: output.imageSize } : {}) };
  const result = await generateText({
    model: models.render,
    messages: [{ role: "user", content }],
    ...(Object.keys(imageConfig).length ? { providerOptions: { google: { imageConfig } } } : {}),
  });
  const image = result.files.find((file) => file.mediaType.startsWith("image/"));
  if (!image) throw new Error("The image model returned no image");
  const cost = Number((result.providerMetadata?.gateway as { cost?: string } | undefined)?.cost);
  return { image: Buffer.from(image.uint8Array), costUsd: Number.isFinite(cost) ? cost : null };
}
