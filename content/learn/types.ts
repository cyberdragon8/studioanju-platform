// The shape of Learn: modules made of short visual steps. Kept free of React and server code so the lesson
// check, the screenshot tool, the browser and the tests can all read it.

export type LearnRole = "studio_admin" | "designer";

/** One small thing the screenshot tool does on the page, before a still or while recording a clip. */
export type CaptureAction =
  | { do: "click"; target: string }
  | { do: "hover"; target: string }
  | { do: "press"; key: string }
  | { do: "type"; text: string }
  | { do: "wait"; ms: number };

export type CaptureSettings = {
  /** Which page state to show, in words, for whoever updates the capture. */
  state: string;
  /** Themes to capture. Both unless there is a reason not to. */
  themes: ("light" | "dark")[];
  /** Also capture a phone sized picture, 390 wide. */
  phone?: boolean;
  /** A still picture, or a short looping clip of the actions below. */
  kind: "still" | "clip";
  /** Done before the still, or recorded as the clip. */
  actions?: CaptureAction[];
  /**
   * Extra address for the picture only, such as "setup=[setupRooms]" to open a saved wizard draft at one step.
   * Names in brackets are filled from the demo studio's ids.
   */
  query?: string;
  /** Where the page is scrolled for the picture. Defaults to bringing the target into view. */
  scroll?: "top" | "target";
};

export type LessonStep = {
  /** Unique across Learn: "<module>.<slug>". Stored with progress, so never reuse an old id for new content. */
  id: string;
  /** The last part of the id, used in the address: /learn/<module>/<slug>. */
  slug: string;
  module: string;
  /** A short Title Case name for the step rail. */
  title: string;
  /** Who this step is for. */
  roles: LearnRole[];
  /** The page to open, as an app route pattern such as /projects/[projectId]/schedule. */
  route: string;
  /** The data-guide anchor this step points at. Marker 1. */
  target: string;
  /** Up to two more anchors to number on the picture. Markers 2 and 3. */
  markers?: string[];
  /** What to do, in 15 words or fewer, at a Year 8 reading level. */
  caption: string;
  /** An optional short second line. */
  line?: string;
  /** The help article slug this step links to. */
  help: string;
  /** Goes up by one whenever what the step shows or says changes, so people who finished it see "Updated". */
  version: number;
  /** The day this step last changed (YYYY-MM-DD), so What's New can link to it. */
  changed?: string;
  capture: CaptureSettings;
};

export type LessonModule = {
  id: string;
  title: string;
  /** One short line for the module card. */
  summary: string;
  /** A key into the Learn icon set. */
  icon: string;
  /** Who this module is for. Steps can narrow it further. */
  roles: LearnRole[];
  /** About how long it takes, in minutes. */
  minutes: number;
  /**
   * Written against screens that are not merged yet. Its anchors are not checked and it is not captured until
   * the flag is removed. Shown in Learn as Coming Soon.
   */
  pendingCapture?: boolean;
  steps: LessonStep[];
};

/** One numbered marker, as fractions of the picture's width and height so it scales with the picture. */
export type MarkerBox = { x: number; y: number; w: number; h: number };

export type CapturedImage = { src: string; width: number; height: number };

export type CapturedStep = {
  version: number;
  light?: CapturedImage;
  dark?: CapturedImage;
  phoneLight?: CapturedImage;
  phoneDark?: CapturedImage;
  /** A short looping clip: an animated WebP, or a video pair when ffmpeg was available. */
  clip?: { light?: { src: string; poster: string; type: "webp" | "video"; mp4?: string }; dark?: { src: string; poster: string; type: "webp" | "video"; mp4?: string } };
  /** Marker boxes by theme, in the order target, then markers. Missing anchors are left out. */
  markers: { light?: MarkerBox[]; dark?: MarkerBox[]; phoneLight?: MarkerBox[]; phoneDark?: MarkerBox[] };
  capturedAt: string;
};

export type LearnManifest = { generatedAt: string | null; steps: Record<string, CapturedStep> };
