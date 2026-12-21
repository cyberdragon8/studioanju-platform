import "server-only";
import type { Metadata } from "next";
import { cache } from "react";
import { z } from "zod";
import { can, type Action } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { getProduct, getSupplier } from "@/lib/catalogue/queries";
import { getLead } from "@/lib/leads/queries";
import { findProject } from "@/lib/projects/load";
import { getClient } from "@/lib/projects/queries";
import { getAgreement } from "@/lib/proposals/queries";
import { getTemplate } from "@/lib/sourcing/queries";
import { loadMemberDetail } from "@/lib/team/queries";
import { nameForTitle } from "./index";
import { isPrerenderAbort, safeError } from "@/lib/log/safe-error";

// A page that names its record in the tab title reads that record through one of these, and so does the page
// itself. React keeps the answer for the length of the request, so the title never costs a second lookup.
export { findProject };
export const findClient = cache((studioId: string, id: string) => getClient(studioId, id));
export const findSupplier = cache((studioId: string, id: string) => getSupplier(studioId, id));
export const findLead = cache((studioId: string, id: string) => getLead(studioId, id));
export const findAgreement = cache((studioId: string, id: string) => getAgreement(studioId, id));
export const findProduct = cache((studioId: string, id: string) => getProduct(studioId, id));
export const findTemplate = cache((studioId: string, id: string) => getTemplate(studioId, id));
export const findMember = cache((studioId: string, userId: string) => loadMemberDetail(studioId, userId));

const isUuid = (id: string) => z.uuid().safeParse(id).success;

/**
 * Reads a record for a title, for someone allowed to open the page it belongs to. Anyone signed out or without
 * the permission gets nothing, as does a bad address or a failed lookup, so the caller falls back to a plain
 * title and the page itself decides what to show.
 */
export async function recordForTitle<T>(permission: Action, id: string, find: (studioId: string, id: string) => Promise<T | null>, valid: (id: string) => boolean = isUuid): Promise<T | null> {
  try {
    const ctx = await getContext();
    if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, permission)) return null;
    return valid(id) ? await find(ctx.studio.id, id) : null;
  } catch (error) {
    if (!isPrerenderAbort(error)) console.error("Title lookup failed", safeError(error));
    return null;
  }
}

/** A title made from a record's name, or the fallback when there is no record to name. */
export async function recordTitle<T>(permission: Action, id: string, find: (studioId: string, id: string) => Promise<T | null>, name: (record: T) => string | null | undefined, fallback: string, valid?: (id: string) => boolean): Promise<Metadata> {
  const record = await recordForTitle(permission, id, find, valid);
  return { title: record ? nameForTitle(name(record), fallback) : fallback };
}

/** The name of the project in the address, for the person signed in, or null. */
export async function projectNameForTitle(params: Promise<{ projectId: string }>): Promise<string | null> {
  const found = await recordForTitle("projects.manage", (await params).projectId, findProject);
  return found ? found.project.name : null;
}
