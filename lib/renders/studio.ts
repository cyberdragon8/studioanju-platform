// The render studio's plain rules: the choices a designer makes, how they become a render request, which products
// go in, how a render is refined or compared, and how a choice is worded for the image model. No database, React or
// AI here, so the page, the server and the tests all share one copy.

export type RenderStart = "site" | "photo" | "view" | "plan" | "inspiration" | "render" | "none";
export type RenderAspect = "landscape" | "portrait" | "square" | "wide";
export type RenderLight = "morning" | "midday" | "golden" | "evening";
export type RenderCamera = "eye" | "corner" | "detail";

/** Saved on each render (renders.settings), so it can be refined, shown and repeated exactly. */
export type RenderSettings = {
  start: RenderStart;
  /** The site photo, room photo, earlier render (for a saved 3D view or a refine), floor plan or inspiration item. */
  startId?: string | null;
  aspect: RenderAspect;
  light: RenderLight;
  camera: RenderCamera;
  /** Style words sent with the render, from the style profile and edited by the designer. */
  styleWords: string[];
  /** Room items (slot ids) left out of this render. */
  excluded: string[];
  /** Products (variant ids) added to this render only. They are not added to the room's selections. */
  extras: string[];
  /** Renders asked for together share a batch, numbered 1 to `variations`. */
  batchId?: string | null;
  variation?: number;
  variations?: number;
  /** Swap a Product: the item in the render and the product that replaces it. */
  swap?: { label: string; fromVariantId: string | null; toVariantId: string } | null;
};

export const ASPECTS: { key: RenderAspect; label: string; ratio: "3:2" | "4:5" | "1:1" | "16:9" }[] = [
  { key: "landscape", label: "Landscape", ratio: "3:2" },
  { key: "portrait", label: "Portrait", ratio: "4:5" },
  { key: "square", label: "Square", ratio: "1:1" },
  { key: "wide", label: "Wide", ratio: "16:9" },
];

export const LIGHTS: { key: RenderLight; label: string; prompt: string }[] = [
  { key: "morning", label: "Morning", prompt: "Light: soft, slightly cool morning daylight through the windows, with gentle long shadows." },
  { key: "midday", label: "Midday", prompt: "Light: bright, even midday daylight through the windows, with crisp natural shadows." },
  { key: "golden", label: "Golden Hour", prompt: "Light: warm golden hour sun low through the windows, with long soft shadows and a warm glow on every surface." },
  { key: "evening", label: "Evening", prompt: "Light: evening, with dusk outside the windows. The room glows warmly from any light fittings listed below and soft ambient light." },
];

export const CAMERAS: { key: RenderCamera; label: string; prompt: string }[] = [
  { key: "eye", label: "Eye Level", prompt: "Camera: eye level, about 1.5 metres off the floor, a natural 28 mm lens looking across the room." },
  { key: "corner", label: "Corner Wide", prompt: "Camera: from a corner of the room at eye level with a wide 20 mm lens, showing as much of the room as possible without distortion." },
  { key: "detail", label: "Detail Close-Up", prompt: "Camera: a close, styled detail shot of the main piece and what sits beside it, 50 mm lens, shallow depth of field." },
];

export const NOTE_SUGGESTIONS = ["Evening light", "Fireplace lit", "Styled for sale", "Plants and books"] as const;

export const MAX_VARIATIONS = 4;
/** Product pictures sent with a render. The image model takes 14 images, and one is kept for the starting picture. */
export const MAX_PRODUCT_PICTURES = 12;
/** A render at the model's 4K size, with its pictures, from trials on the live gateway (December 2026). */
export const COST_PER_RENDER_USD = 0.25;
export const MAX_STYLE_WORDS = 12;

export const START_LABELS: Record<RenderStart, string> = {
  site: "Site Photo",
  photo: "Site Photo",
  view: "3D View",
  plan: "Floor Plan",
  inspiration: "Inspiration",
  render: "Earlier Render",
  none: "Description Only",
};

/** The starting point of any render, including those made before the studio saved its settings. */
export function startOf(render: { settings: RenderSettings | null; baseKind: "photo" | "view" | "none"; editOfPathname: string | null }): RenderStart {
  if (render.editOfPathname) return "render";
  if (render.settings?.start) return render.settings.start;
  return render.baseKind === "photo" ? "site" : render.baseKind;
}

/** The older start kind kept in renders.base_kind, which other screens still read. */
export function baseKindOf(start: RenderStart): "photo" | "view" | "none" {
  if (start === "site" || start === "photo") return "photo";
  if (start === "view" || start === "plan" || start === "render") return "view";
  return "none";
}

/** Starting points that fix the camera, so the camera choice is not sent. */
export const fixesCamera = (start: RenderStart) => start === "site" || start === "photo" || start === "view" || start === "render";

export type ComposerState = {
  roomId: string;
  start: RenderStart;
  startId: string | null;
  styleWords: string[];
  excluded: string[];
  extras: string[];
  aspect: RenderAspect;
  light: RenderLight;
  camera: RenderCamera;
  variations: number;
  notes: string;
};

export function defaultComposer(roomId: string, styleWords: string[] = []): ComposerState {
  return { roomId, start: "none", startId: null, styleWords: cleanWords(styleWords), excluded: [], extras: [], aspect: "landscape", light: "midday", camera: "eye", variations: 1, notes: "" };
}

/** Trimmed, de-duplicated (ignoring case) and capped style words. */
export function cleanWords(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of words) {
    const word = raw.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    out.push(word);
  }
  return out.slice(0, MAX_STYLE_WORDS);
}

/** Adds a suggestion to the notes as its own sentence, once. */
export function addSuggestion(notes: string, suggestion: string): string {
  if (notes.toLowerCase().includes(suggestion.toLowerCase())) return notes;
  const trimmed = notes.trim();
  if (!trimmed) return `${suggestion}.`;
  return `${trimmed}${/[.!?]$/.test(trimmed) ? "" : "."} ${suggestion}.`;
}

export type RenderBaseRequest =
  | { kind: "none" }
  | { kind: "photo"; itemId: string }
  | { kind: "site"; photoId: string }
  | { kind: "view"; pathname: string }
  | { kind: "savedView"; renderId: string }
  | { kind: "plan"; planId: string }
  | { kind: "inspiration"; itemId: string }
  | { kind: "render"; renderId: string };

export type RenderRequest = {
  roomId: string;
  notes: string;
  base: RenderBaseRequest;
  variations: number;
  settings: { aspect: RenderAspect; light: RenderLight; camera: RenderCamera; styleWords: string[]; excluded: string[]; extras: string[] };
};

function baseFor(start: RenderStart, id: string | null): RenderBaseRequest | null {
  if (start === "none") return { kind: "none" };
  if (!id) return null;
  switch (start) {
    case "site":
      return { kind: "site", photoId: id };
    case "photo":
      return { kind: "photo", itemId: id };
    case "view":
      return { kind: "savedView", renderId: id };
    case "plan":
      return { kind: "plan", planId: id };
    case "inspiration":
      return { kind: "inspiration", itemId: id };
    case "render":
      return { kind: "render", renderId: id };
  }
}

/** What stops the composer from making a render, in the order to fix them. Empty when it is ready. */
export function composerProblems(state: ComposerState, included: number): string[] {
  const problems: string[] = [];
  if (!state.roomId) problems.push("Choose a room");
  if (state.start !== "none" && !state.startId) problems.push(`Choose a ${START_LABELS[state.start].toLowerCase()} to start from`);
  if (included < 1) problems.push("Include at least one product");
  if (state.notes.length > 1000) problems.push("Keep the notes under 1,000 characters");
  return problems;
}

/** The request the composer sends to createRender. Null while a starting point is still to be picked. */
export function composerToRequest(state: ComposerState): RenderRequest | null {
  const base = baseFor(state.start, state.startId);
  if (!base || !state.roomId) return null;
  return {
    roomId: state.roomId,
    notes: state.notes.trim(),
    base,
    variations: Math.min(MAX_VARIATIONS, Math.max(1, Math.round(state.variations) || 1)),
    settings: {
      aspect: state.aspect,
      light: state.light,
      camera: state.camera,
      styleWords: cleanWords(state.styleWords),
      excluded: [...new Set(state.excluded)],
      extras: [...new Set(state.extras)],
    },
  };
}

/** One product that can go into a render: a room item with its selected product, or one added for this render. */
export type StudioProduct = {
  /** The room item's id, or for an added product its variant id. */
  key: string;
  slotId: string | null;
  variantId: string;
  productId: string;
  label: string;
  name: string;
  supplierName: string;
  quantity: number;
  /** True when a stored picture can be sent. Supplier links are never sent. */
  hasPicture: boolean;
  thumb: string | null;
};

export type IncludedProduct = StudioProduct & { sendsPicture: boolean };

/**
 * The products that go into a render: the room's items not left out, then the products added for this render, in
 * that order, each once. The first twelve with a stored picture have it sent; the rest are described in words.
 */
export function includedProducts(roomItems: StudioProduct[], excluded: string[], extras: StudioProduct[]): IncludedProduct[] {
  const out = new Set(excluded);
  const seen = new Set<string>();
  const list = [...roomItems.filter((p) => !p.slotId || !out.has(p.slotId)), ...extras].filter((p) => {
    if (seen.has(p.variantId)) return false;
    seen.add(p.variantId);
    return true;
  });
  let pictures = 0;
  return list.map((p) => {
    const sendsPicture = p.hasPicture && pictures < MAX_PRODUCT_PICTURES;
    if (sendsPicture) pictures += 1;
    return { ...p, sendsPicture };
  });
}

/** Turns one room item on or off. */
export function toggleExcluded(excluded: string[], slotId: string): string[] {
  return excluded.includes(slotId) ? excluded.filter((id) => id !== slotId) : [...excluded, slotId];
}

/** The composer filled in from a finished render, to refine it: it starts from that render, with its notes and choices. */
export function refinePrefill(render: { id: string; roomId: string; notes: string | null; settings: RenderSettings | null }, fallbackStyleWords: string[] = []): ComposerState {
  const s = render.settings;
  return {
    roomId: render.roomId,
    start: "render",
    startId: render.id,
    styleWords: cleanWords(s?.styleWords?.length ? s.styleWords : fallbackStyleWords),
    excluded: [...(s?.excluded ?? [])],
    extras: [...(s?.extras ?? [])],
    aspect: s?.aspect ?? "landscape",
    light: s?.light ?? "midday",
    camera: s?.camera ?? "eye",
    variations: 1,
    notes: render.notes ?? "",
  };
}

export type CompareRender = { id: string; roomId: string; status: "generating" | "ready" | "failed"; hasBase: boolean; start: RenderStart; version: number };
export type CompareChoice = { key: string; kind: "start" | "version"; renderId: string; label: string };

/**
 * What a render can be compared against: the picture it started from (when there is one), then every other finished
 * version of the same room, newest first. The first choice is the default.
 */
export function compareChoices(render: CompareRender, roomRenders: CompareRender[]): CompareChoice[] {
  const choices: CompareChoice[] = [];
  if (render.hasBase && render.start !== "none") choices.push({ key: "start", kind: "start", renderId: render.id, label: render.start === "render" ? "Before This Version" : `Starting ${START_LABELS[render.start]}` });
  const others = roomRenders.filter((r) => r.id !== render.id && r.roomId === render.roomId && r.status === "ready").sort((a, b) => b.version - a.version);
  for (const r of others) choices.push({ key: r.id, kind: "version", renderId: r.id, label: `Version ${r.version}` });
  return choices;
}

/** Where the compare slider sits, as a percentage from the left, kept inside the picture. */
export const clampSplit = (value: number) => Math.min(100, Math.max(0, Math.round(value)));

/** Version numbers for one room's renders, oldest first as Version 1. */
export function versionNumbers(renders: { id: string; roomId: string; createdAt: Date | string }[]): Map<string, number> {
  const byRoom = new Map<string, { id: string; at: number }[]>();
  for (const r of renders) {
    const list = byRoom.get(r.roomId) ?? [];
    list.push({ id: r.id, at: new Date(r.createdAt).getTime() });
    byRoom.set(r.roomId, list);
  }
  const out = new Map<string, number>();
  for (const list of byRoom.values()) list.sort((a, b) => a.at - b.at).forEach((r, i) => out.set(r.id, i + 1));
  return out;
}

/** The time and cost line under Make Render. Variations are made at the same time. */
export function estimate(variations: number): { count: number; time: string; costUsd: number; text: string } {
  const count = Math.min(MAX_VARIATIONS, Math.max(1, Math.round(variations) || 1));
  const time = count === 1 ? "about a minute" : "about 1 to 2 minutes";
  const costUsd = Math.round(count * COST_PER_RENDER_USD * 100) / 100;
  return { count, time, costUsd, text: `${count === 1 ? "1 render" : `${count} renders`}, ${time}, about US$${costUsd.toFixed(2)}` };
}

/** How far along a render looks, from 3 to 95 percent, by time since it started. It never claims to be done. */
export function progressFor(startedAt: Date | string, now = Date.now(), expectedSeconds = 75): number {
  const elapsed = Math.max(0, (now - new Date(startedAt).getTime()) / 1000);
  // Quick at first, then slowing, so a long render still moves.
  const share = 1 - Math.exp(-elapsed / (expectedSeconds * 0.6));
  return Math.max(3, Math.min(95, Math.round(share * 100)));
}

/** The lines the studio's choices add to the image model's instruction. */
export function directionLines(input: { start: RenderStart; light: RenderLight; camera: RenderCamera; aspect: RenderAspect; styleWords: string[] }): string[] {
  const lines: string[] = [];
  const words = cleanWords(input.styleWords);
  if (words.length) lines.push(`Style words: ${words.join(", ")}.`);
  lines.push(LIGHTS.find((l) => l.key === input.light)?.prompt ?? LIGHTS[1].prompt);
  if (!fixesCamera(input.start)) lines.push(CAMERAS.find((c) => c.key === input.camera)?.prompt ?? CAMERAS[0].prompt);
  else lines.push("Camera: keep the camera position and framing of image 1.");
  const aspect = ASPECTS.find((a) => a.key === input.aspect) ?? ASPECTS[0];
  lines.push(`Frame the picture as a ${aspect.label.toLowerCase()} ${aspect.ratio} photograph.`);
  return lines;
}

export const aspectRatioOf = (aspect: RenderAspect | undefined) => (ASPECTS.find((a) => a.key === aspect) ?? ASPECTS[0]).ratio;

/** A download name such as "Living-Room-Render-Version-3.png". */
export function downloadName(roomName: string, version: number, contentType: string | null): string {
  const ext = contentType === "image/jpeg" ? "jpg" : contentType === "image/webp" ? "webp" : "png";
  return `${`${roomName} Render Version ${version}`.replace(/\W+/g, "-").replace(/^-|-$/g, "")}.${ext}`;
}

/** True when a failed render was stopped by the designer rather than failing. */
export const CANCELLED = "Cancelled.";
export const isCancelled = (error: string | null) => error === CANCELLED;
