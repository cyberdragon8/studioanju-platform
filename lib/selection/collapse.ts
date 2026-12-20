// Which rooms of a project's schedule are folded shut, remembered on this device. Pure, so it is tested on its own.
// The list holds the keys of the folded groups: room ids when grouped by room, or the group's value otherwise.

const MAX_KEPT = 500;

export const collapseStorageKey = (projectId: string) => `studio:schedule-collapsed:${projectId}`;

/** Reads the saved list back. Anything that is not a list of words is treated as nothing folded. */
export function parseCollapsed(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 200))].slice(0, MAX_KEPT);
  } catch {
    return [];
  }
}

export const serialiseCollapsed = (list: string[]) => JSON.stringify([...new Set(list)].slice(-MAX_KEPT));

/** Opens a folded room, or folds an open one. */
export function toggleCollapsed(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
}

/** Opens one room, such as when it is jumped to from the list of rooms. */
export function expandCollapsed(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((k) => k !== key) : list;
}

/** Folds every room shown (collapse true) or opens them all, leaving rooms not on screen as they were. */
export function setAllCollapsed(list: string[], keys: string[], collapse: boolean): string[] {
  if (collapse) return [...new Set([...list, ...keys])];
  const open = new Set(keys);
  return list.filter((k) => !open.has(k));
}

/** Whether every room shown is folded, so the toolbar offers Expand All instead of Collapse All. */
export const everyCollapsed = (list: string[], keys: string[]) => keys.length > 0 && keys.every((k) => list.includes(k));
