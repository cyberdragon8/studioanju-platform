import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { can, type Actor } from "@/lib/auth/permissions";
import { projectPictures } from "@/lib/db/schema";
import type { PictureSource } from "./refs";

// Who may search which project pictures, and the database filter that says so. Pure, so the rules are unit tested.
// Project pictures are for the studio's design work: the studio team (projects.manage) only. Clients never, not even
// for their own project, and the client portal never reads this table.

export type PictureScope = {
  studioId: string;
  /** Only this project. */
  projectId?: string | null;
  /** Only this room. */
  roomId?: string | null;
  /** Only these kinds of picture. */
  sources?: PictureSource[];
};

/** Whether this person may search project pictures at all. */
export function canSearchPictures(actor: Actor | null | undefined): boolean {
  if (!actor) return false;
  if (actor.platformRole !== "super_admin" && actor.role === "client") return false;
  return can(actor, "projects.manage");
}

/** The filter every picture search starts from: always the studio, ready pictures only, then the narrower choices. */
export function pictureFilter(scope: PictureScope): SQL {
  if (!scope.studioId) throw new Error("A picture search must name the studio");
  return and(
    eq(projectPictures.studioId, scope.studioId),
    eq(projectPictures.status, "ready"),
    scope.projectId ? eq(projectPictures.projectId, scope.projectId) : undefined,
    scope.roomId ? eq(projectPictures.roomId, scope.roomId) : undefined,
    scope.sources?.length ? inArray(projectPictures.source, scope.sources) : undefined,
  ) ?? sql`false`;
}

/** The second check on every result: nothing from another studio, project or room slips through. */
export function inScope<T extends { studioId: string; projectId: string; roomId: string | null; source: PictureSource }>(rows: T[], scope: PictureScope): T[] {
  return rows.filter((r) => r.studioId === scope.studioId && (!scope.projectId || r.projectId === scope.projectId) && (!scope.roomId || r.roomId === scope.roomId) && (!scope.sources?.length || scope.sources.includes(r.source)));
}
