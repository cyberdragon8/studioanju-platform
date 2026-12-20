import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { supplierAddresses } from "@/lib/db/schema";

/** Postgres "undefined_table" or "undefined_column", wherever the driver put it. */
function addressesMissing(error: unknown): boolean {
  for (let e = error as { code?: string; cause?: unknown; message?: string } | undefined, depth = 0; e && depth < 5; e = e.cause as typeof e, depth++) {
    if (e.code === "42P01" || e.code === "42703" || /relation "supplier_addresses" does not exist/.test(e.message ?? "")) return true;
  }
  return false;
}

/**
 * Each supplier's saved address, by supplier id, for the studio's suppliers (or just the ones named). A supplier
 * with none saved is left out. Returns null when addresses are not set up yet, and then no location is shown.
 */
export async function loadSupplierAddresses(studioId: string, supplierIds?: string[]): Promise<Record<string, string> | null> {
  if (supplierIds && !supplierIds.length) return {};
  try {
    const rows = await db
      .select({ supplierId: supplierAddresses.supplierId, address: supplierAddresses.address })
      .from(supplierAddresses)
      .where(and(eq(supplierAddresses.studioId, studioId), supplierIds ? inArray(supplierAddresses.supplierId, [...new Set(supplierIds)]) : undefined));
    const found: Record<string, string> = {};
    for (const r of rows) if (r.address) found[r.supplierId] = r.address;
    return found;
  } catch (error) {
    if (addressesMissing(error)) return null;
    throw error;
  }
}

/** Saves a supplier's address, or clears it. Quietly does nothing until addresses are set up. */
export async function saveSupplierAddress(studioId: string, supplierId: string, address: string | null): Promise<void> {
  try {
    await db
      .insert(supplierAddresses)
      .values({ supplierId, studioId, address })
      .onConflictDoUpdate({ target: supplierAddresses.supplierId, set: { address, updatedAt: new Date() } });
  } catch (error) {
    if (!addressesMissing(error)) throw error;
  }
}
