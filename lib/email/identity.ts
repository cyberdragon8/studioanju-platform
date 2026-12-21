import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { memberships, studioMailSettings, studioProposalSettings, studios, users } from "@/lib/db/schema";
import { isConfirmed, legalEntity } from "@/lib/legal/entity";
import type { SenderIdentity } from "./footer";
import type { MessageKind } from "./kinds";

// Who each message says it is from. A studio's details come from Settings, Proposals, where the studio already
// keeps its legal name, ABN, address, phone and email for agreements. The platform's own details come from the
// environment when set, and otherwise from the business details the Privacy Policy and Terms of Use quote
// (lib/legal/entity.ts), for messages the platform sends on its own account.

/** The business that runs the platform. The PLATFORM_OPERATOR_ variables, when set, win over lib/legal/entity.ts. */
export function platformIdentity(): SenderIdentity {
  const confirmed = (value: string) => (isConfirmed(value) && value.trim() ? value.trim() : null);
  return {
    name: process.env.PLATFORM_OPERATOR_NAME || confirmed(legalEntity.legalName) || legalEntity.tradingName,
    tradingName: legalEntity.tradingName,
    abn: process.env.PLATFORM_OPERATOR_ABN || confirmed(legalEntity.abn),
    address: process.env.PLATFORM_OPERATOR_ADDRESS || confirmed(legalEntity.registeredAddress),
    email: process.env.PLATFORM_OPERATOR_EMAIL || process.env.SUPPORT_EMAIL || confirmed(legalEntity.contactEmail),
    phone: process.env.PLATFORM_OPERATOR_PHONE || null,
  };
}

export type StudioIdentity = { studioName: string; identity: SenderIdentity; missing: string[] };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A studio's sender details, with what is still missing so Email settings can say so. */
export async function studioIdentity(studioId: string): Promise<StudioIdentity | null> {
  const [row] = await db
    .select({ name: studios.name, party: studioProposalSettings.studio, fromAddress: studioMailSettings.fromAddress })
    .from(studios)
    .leftJoin(studioProposalSettings, eq(studioProposalSettings.studioId, studios.id))
    .leftJoin(studioMailSettings, eq(studioMailSettings.studioId, studios.id))
    .where(eq(studios.id, studioId))
    .limit(1);
  if (!row) return null;
  const party = (row.party ?? {}) as Record<string, unknown>;
  const identity: SenderIdentity = {
    name: text(party.legalName) || row.name,
    tradingName: text(party.legalName) ? row.name : null,
    abn: text(party.abn) || null,
    address: text(party.address) || null,
    email: text(party.email) || row.fromAddress || null,
    phone: text(party.phone) || null,
  };
  const missing = [!identity.abn && "ABN", !identity.address && "Address", !identity.email && !identity.phone && "Contact Email or Phone"].filter((v): v is string => Boolean(v));
  return { studioName: row.name, identity, missing };
}

/** The sender named in the footer for a kind, and the studio name used in its reason line. */
export async function identityFor(kind: MessageKind, studioId: string | null): Promise<{ identity: SenderIdentity; studioName: string }> {
  const studio = studioId ? await studioIdentity(studioId).catch(() => null) : null;
  const studioName = studio?.studioName ?? "your studio";
  if (kind.sender === "studio" && studio) return { identity: studio.identity, studioName };
  return { identity: platformIdentity(), studioName };
}

/** The studio an email address belongs to, for platform messages such as a sign in code. Null when it has none. */
export async function studioIdForAddress(email: string): Promise<string | null> {
  try {
    const [row] = await db
      .select({ studioId: memberships.studioId })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
      .orderBy(memberships.createdAt)
      .limit(1);
    return row?.studioId ?? null;
  } catch {
    return null;
  }
}
