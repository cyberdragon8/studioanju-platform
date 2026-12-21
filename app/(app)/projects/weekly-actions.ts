"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { getProject } from "@/lib/projects/queries";
import { summariseProjectWeek } from "@/lib/weekly/generate";
import { weekStartOf } from "@/lib/weekly/week";
import { safeError } from "@/lib/log/safe-error";

// Summarise This Week: reads this week's facts for the project so far and writes them up. The result replaces
// any summary already stored for the same week.
export async function summariseThisWeek(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!z.uuid().safeParse(projectId).success || !(await getProject(ctx.studio.id, projectId))) return { ok: false as const, formError: "That project no longer exists." };
  const now = new Date();
  try {
    const result = await summariseProjectWeek(ctx.studio.id, projectId, weekStartOf(now), { trigger: "manual", userId: ctx.user.id }, now);
    if (!result) return { ok: false as const, formError: "That project no longer exists." };
    return { ok: true as const };
  } catch (error) {
    console.error("Weekly summary failed", safeError(error));
    return { ok: false as const, formError: "The summary could not be made just now. Try again in a moment." };
  }
}
