// Which quick actions sit over a picture card, and in what order. Kept free of React so it can be tested on its own.
//
// Each kind of picture has its own order, most used first. At most three round buttons show: when there are more
// than three actions, the first two show and the rest go in a More menu, which is the third button.

export type ImageActionKind = "view" | "edit" | "move" | "style" | "render" | "download" | "favourite" | "addToRoom" | "inspiration" | "delete";

export type ImageCardContext = "inspiration" | "roomPhoto" | "moodboard" | "render" | "schemeProduct" | "sitePhoto" | "catalogue" | "finish";

export const MAX_VISIBLE = 3;

/** The order for each kind of picture. Delete sits second so it is always one click away when a picture has it. */
export const actionOrder: Record<ImageCardContext, ImageActionKind[]> = {
  inspiration: ["view", "delete", "edit", "move", "style", "download"],
  roomPhoto: ["view", "delete", "render", "edit", "move", "style", "download"],
  moodboard: ["view", "edit", "download"],
  render: ["view", "delete", "download", "edit"],
  schemeProduct: ["view", "delete"],
  sitePhoto: ["view", "delete", "download", "inspiration"],
  catalogue: ["view", "addToRoom", "favourite", "edit"],
  finish: ["view", "edit", "delete"],
};

/** The plain name of each action, used for its tooltip, its menu item and (with the picture's name) its accessible name. */
export const actionLabels: Record<ImageActionKind, string> = {
  view: "View",
  edit: "Edit",
  move: "Move to Room",
  style: "Use in Style Profile",
  render: "Make Render From This",
  download: "Download",
  favourite: "Favourite",
  addToRoom: "Add to Room",
  inspiration: "Add to Inspiration",
  delete: "Delete",
};

/**
 * Splits the actions a card offers into the buttons that show and the ones in the More menu. Actions are sorted
 * by the context's order; any not in that order go last. Duplicates are dropped.
 */
export function planImageActions(context: ImageCardContext, offered: readonly ImageActionKind[]): { visible: ImageActionKind[]; overflow: ImageActionKind[] } {
  const order = actionOrder[context];
  const unique = [...new Set(offered)];
  const rank = (k: ImageActionKind) => {
    const at = order.indexOf(k);
    return at < 0 ? order.length : at;
  };
  const sorted = unique.map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map((x) => x.k);
  if (sorted.length <= MAX_VISIBLE) return { visible: sorted, overflow: [] };
  return { visible: sorted.slice(0, MAX_VISIBLE - 1), overflow: sorted.slice(MAX_VISIBLE - 1) };
}
