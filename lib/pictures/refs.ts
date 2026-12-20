import type { PictureKind } from "./understanding";

// The kinds of project picture and where each one is seen in the studio. Pure, so it can be used on the page and tested.

export const PICTURE_SOURCES = ["site_photo", "visit_photo", "floor_plan", "render", "tour_room", "inspiration"] as const;
export type PictureSource = (typeof PICTURE_SOURCES)[number];

export const isPictureSource = (value: unknown): value is PictureSource => typeof value === "string" && (PICTURE_SOURCES as readonly string[]).includes(value);

export type PictureRef = {
  source: PictureSource;
  sourceId: string;
  studioId: string;
  projectId: string;
  roomId: string | null;
  pathname: string;
  contentType: string;
  label: string;
};

export const SOURCE_NAMES: Record<PictureSource, string> = {
  site_photo: "Site Photo",
  visit_photo: "Site Visit Photo",
  floor_plan: "Floor Plan",
  render: "Render",
  tour_room: "Photo Tour Picture",
  inspiration: "Inspiration",
};

/** How the picture is looked at. */
export function kindOf(source: PictureSource, contentType: string): PictureKind {
  if (source === "floor_plan") return "floor_plan";
  if (source === "render") return "render";
  if (source === "tour_room") return "panorama";
  return contentType === "application/pdf" ? "floor_plan" : "photo";
}

/** Shop This Photo works on these. A floor plan has no pieces to shop, and a photo tour picture is too wide to read well. */
export const SHOPPABLE: readonly PictureSource[] = ["site_photo", "visit_photo", "render", "inspiration"];

/** Where the picture itself is served, to signed in studio members only. */
export function pictureImageSrc(source: PictureSource, id: string): string {
  switch (source) {
    case "site_photo":
      return `/api/site-photos/${id}/image`;
    case "visit_photo":
      return `/api/site-visits/${id}/file`;
    case "floor_plan":
      return `/api/plans/${id}/source`;
    case "render":
      return `/api/renders/${id}/image`;
    case "tour_room":
      return `/api/tour/${id}/image`;
    case "inspiration":
      return `/api/inspiration/${id}/image`;
  }
}

/** The studio page the picture is on. */
export function picturePageHref(source: PictureSource, projectId: string, id: string): string {
  switch (source) {
    case "site_photo":
    case "visit_photo":
      return `/projects/${projectId}/photos`;
    case "floor_plan":
      return `/projects/${projectId}/plans/${id}`;
    case "render":
      return `/projects/${projectId}/renders/${id}`;
    case "tour_room":
      return `/projects/${projectId}/tour`;
    case "inspiration":
      return `/projects/${projectId}/inspiration/${id}`;
  }
}
