"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { collapseStorageKey, expandCollapsed, parseCollapsed, serialiseCollapsed, setAllCollapsed, toggleCollapsed } from "@/lib/selection/collapse";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};
const none: string[] = [];
// The last list read for each project, so the same saved text gives the same list and React does not render again.
const cache = new Map<string, { raw: string | null; list: string[] }>();

function read(projectId: string): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(collapseStorageKey(projectId));
  } catch {
    raw = null;
  }
  const hit = cache.get(projectId);
  if (hit && hit.raw === raw) return hit.list;
  const list = parseCollapsed(raw);
  cache.set(projectId, { raw, list });
  return list;
}

function write(projectId: string, list: string[]) {
  try {
    window.localStorage.setItem(collapseStorageKey(projectId), serialiseCollapsed(list));
  } catch {
    // Private browsing can refuse storage. Keep the change for this visit.
    cache.set(projectId, { raw: null, list });
  }
  listeners.forEach((fn) => fn());
}

/** Asks the schedule to open a room, such as when it is chosen from the list of rooms. */
export const OPEN_ROOM_EVENT = "schedule:open-room";

/**
 * Which rooms of a project's schedule are folded shut, remembered on this device. Every room is open on the server
 * and on first paint, then the saved state is applied.
 */
export function useCollapsedRooms(projectId: string) {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => read(projectId),
    () => none,
  );
  const toggle = useCallback((key: string) => write(projectId, toggleCollapsed(read(projectId), key)), [projectId]);
  const expand = useCallback(
    (key: string) => {
      const list = read(projectId);
      if (list.includes(key)) write(projectId, expandCollapsed(list, key));
    },
    [projectId],
  );
  const setAll = useCallback((keys: string[], collapse: boolean) => write(projectId, setAllCollapsed(read(projectId), keys, collapse)), [projectId]);

  // A jump from the rooms list, the room picker or Add Item opens the room it goes to.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (typeof key === "string") expand(key);
    };
    window.addEventListener(OPEN_ROOM_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ROOM_EVENT, onOpen);
  }, [expand]);

  return { collapsed, toggle, expand, setAll };
}
