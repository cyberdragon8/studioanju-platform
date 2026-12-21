"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, eq, ne } from "drizzle-orm";
import { after } from "next/server";
import { start } from "workflow/api";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { catalogueRulesChanged, catalogueSuppliersChanged } from "@/lib/catalogue/cached";
import { countPending } from "@/lib/catalogue/ingest";
import { galleriesReady } from "@/lib/catalogue/gallery";
import { DEFAULT_PAGE_CAP } from "@/lib/catalogue/gallery-backfill-driver";
import { queueIngest } from "@/lib/catalogue/ingest-queue";
import { jobs } from "@/lib/jobs/start";
import { getScrapeConfig, getSupplier, hasActiveRun } from "@/lib/catalogue/queries";
import { encryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { pricingRules, scrapeConfigs, scrapeRuns, supplierCredentials, suppliers } from "@/lib/db/schema";
import { assertPublicUrl, FetchBlockedError } from "@/lib/net/safe-fetch";
import { nextSlotTime, slotFor } from "@/lib/scraping/schedule";
import { proxyConfigured } from "@/lib/scraping/supplier-fetch";
import { cleanBackground } from "@/lib/suppliers/logo-parse";
import { saveSupplierAddress } from "@/lib/suppliers/address";
import { fetchSupplierLogo, setLogoBackground } from "@/lib/suppliers/logo";
import { credentialsSchema, discountToBps, ruleSchema, scrapeConfigSchema, supplierSchema, toInt, urlLines } from "@/lib/validation/catalogue";
import { messages } from "@/lib/validation/common";
import { blank } from "@/lib/validation/projects";
import { scrapeSupplierWorkflow } from "@/workflows/scrape-supplier";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That supplier no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, supplierId: string, meta?: Record<string, unknown>) =>
  audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "supplier", targetId: supplierId, meta });

async function scope(supplierId: string) {
  const ctx = await requirePermission("suppliers.manage");
  const supplier = uuid.safeParse(supplierId).success ? await getSupplier(ctx.studio.id, supplierId) : null;
  return supplier ? { ctx, supplier } : null;
}

export async function saveSupplier(supplierId: string | null, input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = supplierSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  const values = {
    name: d.name,
    website: blank(d.website),
    contactName: blank(d.contactName),
    orderEmail: blank(d.orderEmail.toLowerCase()),
    phone: blank(d.phone),
    accountNumber: blank(d.accountNumber),
    defaultDiscountBps: discountToBps(d.defaultDiscount),
    leadTimeDays: toInt(d.leadTimeDays),
    freightNote: blank(d.freightNote),
    notes: blank(d.notes),
    active: d.active,
  };
  if (supplierId) {
    if (!uuid.safeParse(supplierId).success) return gone;
    const updated = await db
      .update(suppliers)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(suppliers.studioId, ctx.studio.id), eq(suppliers.id, supplierId)))
      .returning({ id: suppliers.id });
    if (!updated[0]) return gone;
    if (d.address !== undefined) await saveSupplierAddress(ctx.studio.id, supplierId, blank(d.address));
    catalogueSuppliersChanged(ctx.studio.id);
    await log(ctx, "supplier.updated", supplierId, { defaultDiscountBps: values.defaultDiscountBps });
    reindexSoon({ type: "supplier", id: supplierId });
    return { ok: true as const, id: supplierId };
  }
  const [row] = await db.insert(suppliers).values({ studioId: ctx.studio.id, ...values }).returning({ id: suppliers.id });
  if (d.address) await saveSupplierAddress(ctx.studio.id, row.id, blank(d.address));
  catalogueSuppliersChanged(ctx.studio.id);
  await log(ctx, "supplier.created", row.id);
  reindexSoon({ type: "supplier", id: row.id });
  // The logo is looked for on their home page once the response has gone, so adding a supplier never waits on it.
  if (values.website) after(() => fetchSupplierLogo(row.id).catch((error) => console.error("Supplier logo fetch failed", safeError(error))));
  return { ok: true as const, id: row.id };
}

export async function addRule(supplierId: string, input: unknown) {
  reindexSoon({ type: "supplier", id: supplierId });
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(supplierId);
  if (!s) return gone;
  const inserted = await db
    .insert(pricingRules)
    .values({ studioId: s.ctx.studio.id, supplierId, matchType: parsed.data.matchType, matchValue: parsed.data.matchValue, discountBps: discountToBps(parsed.data.discount) })
    .onConflictDoUpdate({ target: [pricingRules.supplierId, pricingRules.matchType, pricingRules.matchValue], set: { discountBps: discountToBps(parsed.data.discount) } })
    .returning({ id: pricingRules.id });
  catalogueRulesChanged(s.ctx.studio.id);
  await log(s.ctx, "supplier.rule_saved", supplierId, { ...parsed.data });
  return { ok: true as const, id: inserted[0].id };
}

// Changes a rule in place. Brand or category, the name and the discount can all change.
export async function updateRule(supplierId: string, ruleId: string, input: unknown) {
  reindexSoon({ type: "supplier", id: supplierId });
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(supplierId);
  if (!s || !uuid.safeParse(ruleId).success) return gone;
  const { matchType, matchValue, discount } = parsed.data;
  const [clash] = await db
    .select({ id: pricingRules.id })
    .from(pricingRules)
    .where(and(eq(pricingRules.supplierId, supplierId), eq(pricingRules.matchType, matchType), eq(pricingRules.matchValue, matchValue), ne(pricingRules.id, ruleId)))
    .limit(1);
  if (clash) return { ok: false as const, fieldErrors: { matchValue: [`There is already a rule for this ${matchType}. Change that one instead.`] } };
  const updated = await db
    .update(pricingRules)
    .set({ matchType, matchValue, discountBps: discountToBps(discount) })
    .where(and(eq(pricingRules.studioId, s.ctx.studio.id), eq(pricingRules.supplierId, supplierId), eq(pricingRules.id, ruleId)))
    .returning({ id: pricingRules.id });
  if (!updated[0]) return fail("That rule no longer exists. Refresh the page.");
  catalogueRulesChanged(s.ctx.studio.id);
  await log(s.ctx, "supplier.rule_saved", supplierId, { ...parsed.data });
  return { ok: true as const };
}

export async function removeRule(supplierId: string, ruleId: string) {
  reindexSoon({ type: "supplier", id: supplierId });
  const s = await scope(supplierId);
  if (!s || !uuid.safeParse(ruleId).success) return gone;
  await db.delete(pricingRules).where(and(eq(pricingRules.studioId, s.ctx.studio.id), eq(pricingRules.supplierId, supplierId), eq(pricingRules.id, ruleId)));
  catalogueRulesChanged(s.ctx.studio.id);
  await log(s.ctx, "supplier.rule_removed", supplierId);
  return { ok: true as const };
}

export async function saveCredentials(supplierId: string, input: unknown) {
  const parsed = credentialsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(supplierId);
  if (!s) return gone;
  let values;
  try {
    values = { loginUrl: blank(parsed.data.loginUrl), usernameEncrypted: encryptSecret(parsed.data.username), passwordEncrypted: encryptSecret(parsed.data.password), updatedAt: new Date() };
  } catch (error) {
    console.error("Credential encryption unavailable", safeError(error));
    return fail("Logins cannot be saved yet because secure storage is not set up. Contact support.");
  }
  await db
    .insert(supplierCredentials)
    .values({ supplierId, studioId: s.ctx.studio.id, ...values })
    .onConflictDoUpdate({ target: supplierCredentials.supplierId, set: values });
  // The login itself is never written to the audit log.
  await log(s.ctx, "supplier.credentials_saved", supplierId);
  return { ok: true as const };
}

export async function removeCredentials(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return gone;
  await db.delete(supplierCredentials).where(and(eq(supplierCredentials.studioId, s.ctx.studio.id), eq(supplierCredentials.supplierId, supplierId)));
  await log(s.ctx, "supplier.credentials_removed", supplierId);
  return { ok: true as const };
}

export async function saveScrapeConfig(supplierId: string, input: unknown) {
  const parsed = scrapeConfigSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(supplierId);
  if (!s) return gone;
  const startUrls = urlLines(parsed.data.startUrls);
  try {
    for (const url of startUrls) await assertPublicUrl(url);
  } catch (error) {
    return { ok: false as const, fieldErrors: { startUrls: [error instanceof FetchBlockedError ? error.message : "One of those addresses cannot be used."] } };
  }
  if (parsed.data.useProxy && !proxyConfigured()) return { ok: false as const, fieldErrors: { useProxy: ["The proxy is not connected yet. Contact support to add the Oxylabs account."] } };

  // The schedule keeps its time slot, such as Sunday at 10 pm. A supplier without one starts on Sunday night.
  const existing = await getScrapeConfig(s.ctx.studio.id, supplierId);
  const values = {
    tier: parsed.data.tier,
    startUrls,
    schedule: parsed.data.schedule,
    useProxy: parsed.data.useProxy,
    maxProducts: Number(parsed.data.maxProducts),
    nextRunAt: nextSlotTime(parsed.data.schedule, slotFor(existing?.nextRunAt), new Date()),
    updatedAt: new Date(),
  };
  await db
    .insert(scrapeConfigs)
    .values({ supplierId, studioId: s.ctx.studio.id, ...values })
    .onConflictDoUpdate({ target: scrapeConfigs.supplierId, set: values });
  await log(s.ctx, "supplier.import_settings_saved", supplierId, { tier: values.tier, schedule: values.schedule, useProxy: values.useProxy });
  return { ok: true as const };
}

export async function startImport(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return gone;
  const config = await getScrapeConfig(s.ctx.studio.id, supplierId);
  if (!config?.startUrls.length) return fail("Save the import settings first, including at least one start page.");
  if (await hasActiveRun(s.ctx.studio.id, supplierId)) return fail("An import for this supplier is already running.");

  const [run] = await db.insert(scrapeRuns).values({ studioId: s.ctx.studio.id, supplierId, trigger: "manual" }).returning({ id: scrapeRuns.id });
  try {
    await start(scrapeSupplierWorkflow, [run.id]);
  } catch (error) {
    console.error("Could not start import", safeError(error));
    await db.update(scrapeRuns).set({ status: "failed", error: "The import could not be started. Try again.", finishedAt: new Date() }).where(eq(scrapeRuns.id, run.id));
    return fail("The import could not be started. Try again.");
  }
  await log(s.ctx, "supplier.import_started", supplierId);
  return { ok: true as const };
}

// How many of the supplier's products are still being prepared for search and look-alikes. Polled by the
// progress line on the supplier's page and the suppliers list while anything is waiting.
export async function ingestProgress(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return { ok: false as const, pending: 0 };
  const pending = await countPending(s.ctx.studio.id, { supplierId });
  return { ok: true as const, pending: pending.products };
}

// Finish Processing: queues the ingest pipeline for this supplier's products still waiting. If a run already has
// the supplier, it is left to finish.
export async function finishProcessing(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return gone;
  const result = await queueIngest(s.ctx.studio.id, { supplierId });
  if (result === "failed") return fail("Processing could not be started. Try again in a minute.");
  await log(s.ctx, "supplier.ingest_started", supplierId, { result });
  return { ok: true as const, alreadyRunning: result === "running" };
}

// Get All Pictures: reads the supplier's feed, or its product pages a second apart, for every picture of the products
// already in the catalogue, then the pictures are copied in the background. One run per supplier at a time.
export async function getAllPictures(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return gone;
  if (!(await galleriesReady())) return fail("All pictures are not ready yet. Try again tomorrow.");
  const config = await getScrapeConfig(s.ctx.studio.id, supplierId);
  if (!config?.startUrls.length) return fail("Set up the product import first, with the supplier's shop address.");
  if (await hasActiveRun(s.ctx.studio.id, supplierId)) return fail("An import is running. Try again when it has finished.");
  const result = await jobs.galleryBackfill(s.ctx.studio.id, supplierId, DEFAULT_PAGE_CAP);
  await log(s.ctx, "supplier.gallery_backfill_started", supplierId, { result });
  return { ok: true as const, alreadyRunning: result === "running" };
}

const quickSchema = z.object({
  defaultDiscount: supplierSchema.shape.defaultDiscount.optional(),
  leadTimeDays: supplierSchema.shape.leadTimeDays.optional(),
  active: z.boolean().optional(),
  contactName: supplierSchema.shape.contactName.optional(),
  phone: supplierSchema.shape.phone.optional(),
  website: supplierSchema.shape.website.optional(),
  orderEmail: supplierSchema.shape.orderEmail.optional(),
  freightNote: supplierSchema.shape.freightNote.optional(),
  schedule: scrapeConfigSchema.shape.schedule.optional(),
  useProxy: z.boolean().optional(),
});

// One field at a time, edited in place on the suppliers list. Uses the same checks as the supplier's full form
// and its import settings.
export async function updateSupplierQuick(supplierId: string, input: unknown) {
  reindexSoon({ type: "supplier", id: supplierId });
  const s = await scope(supplierId);
  if (!s) return gone;
  const parsed = quickSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  const values: Partial<typeof suppliers.$inferInsert> = {};
  if (d.defaultDiscount !== undefined) values.defaultDiscountBps = discountToBps(d.defaultDiscount);
  if (d.leadTimeDays !== undefined) values.leadTimeDays = toInt(d.leadTimeDays);
  if (d.active !== undefined) values.active = d.active;
  if (d.contactName !== undefined) values.contactName = blank(d.contactName);
  if (d.phone !== undefined) values.phone = blank(d.phone);
  if (d.website !== undefined) values.website = blank(d.website);
  if (d.orderEmail !== undefined) values.orderEmail = blank(d.orderEmail.toLowerCase());
  if (d.freightNote !== undefined) values.freightNote = blank(d.freightNote);

  // How often to check and whether to use the proxy belong to the import settings, which must exist first.
  const importChange = d.schedule !== undefined || d.useProxy !== undefined;
  if (importChange) {
    const config = await getScrapeConfig(s.ctx.studio.id, supplierId);
    if (!config?.startUrls.length) return fail("Set up importing on the supplier's full page first.");
    if (d.useProxy && !proxyConfigured()) return { ok: false as const, fieldErrors: { useProxy: ["The proxy is not connected yet. Contact support to add the Oxylabs account."] } };
    const schedule = d.schedule ?? config.schedule;
    await db
      .update(scrapeConfigs)
      .set({ schedule, nextRunAt: nextSlotTime(schedule, slotFor(config.nextRunAt), new Date()), useProxy: d.useProxy ?? config.useProxy, updatedAt: new Date() })
      .where(and(eq(scrapeConfigs.studioId, s.ctx.studio.id), eq(scrapeConfigs.supplierId, supplierId)));
    await log(s.ctx, "supplier.import_settings_saved", supplierId, { schedule, useProxy: d.useProxy ?? config.useProxy });
  }
  if (!Object.keys(values).length) return { ok: true as const };
  await db
    .update(suppliers)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(suppliers.studioId, s.ctx.studio.id), eq(suppliers.id, supplierId)));
  if (values.defaultDiscountBps !== undefined) catalogueSuppliersChanged(s.ctx.studio.id);
  // Only which fields changed is logged, not contact details.
  await log(s.ctx, "supplier.updated", supplierId, { fields: Object.keys(values), ...(values.defaultDiscountBps !== undefined ? { defaultDiscountBps: values.defaultDiscountBps } : {}) });
  return { ok: true as const };
}

const orderEmailsSchema = z.array(z.object({ supplierId: z.string(), orderEmail: z.string() })).max(200);

// Order emails for several suppliers at once, from the Needs Attention view of the suppliers list. Blank ones are
// skipped. Nothing is saved unless every filled in address is valid; errors come back keyed by supplier.
export async function saveOrderEmails(input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = orderEmailsSchema.safeParse(input);
  if (!parsed.success) return fail("Those emails could not be read. Try again.");
  const fieldErrors: Record<string, string[]> = {};
  const entries: { supplierId: string; orderEmail: string }[] = [];
  for (const entry of parsed.data) {
    if (!uuid.safeParse(entry.supplierId).success) continue;
    const email = supplierSchema.shape.orderEmail.safeParse(entry.orderEmail);
    if (!email.success) fieldErrors[entry.supplierId] = [email.error.issues[0]?.message ?? messages.email];
    else if (email.data) entries.push({ supplierId: entry.supplierId, orderEmail: email.data });
  }
  if (Object.keys(fieldErrors).length) return { ok: false as const, fieldErrors };
  if (!entries.length) return fail("Enter at least one order email.");
  let saved = 0;
  for (const { supplierId, orderEmail } of entries) {
    const updated = await db
      .update(suppliers)
      .set({ orderEmail, updatedAt: new Date() })
      .where(and(eq(suppliers.studioId, ctx.studio.id), eq(suppliers.id, supplierId)))
      .returning({ id: suppliers.id });
    if (!updated[0]) continue;
    saved++;
    await log(ctx, "supplier.updated", supplierId, { orderEmail: true });
  }
  return { ok: true as const, saved };
}

// Logos are changed by studio admins only.
async function adminScope(supplierId: string) {
  const s = await scope(supplierId);
  if (!s) return null;
  return can({ platformRole: s.ctx.user.platformRole, role: s.ctx.role }, "studio.manage_team") ? s : "forbidden";
}

// Looks for the supplier's logo on its home page again, replacing the current one, even an uploaded one.
export async function refreshSupplierLogo(supplierId: string) {
  const s = await adminScope(supplierId);
  if (!s) return gone;
  if (s === "forbidden") return fail("Only studio admins can change a supplier's logo.");
  const result = await fetchSupplierLogo(supplierId, { replaceManual: true });
  if (!result.ok) return fail(result.message);
  await log(s.ctx, "supplier.logo_refreshed", supplierId, { from: result.kind });
  return { ok: true as const };
}

// The colour behind the logo, so a light logo can sit on a dark tile.
export async function setSupplierLogoTile(supplierId: string, background: string) {
  const s = await adminScope(supplierId);
  if (!s) return gone;
  if (s === "forbidden") return fail("Only studio admins can change a supplier's logo.");
  const colour = cleanBackground(background);
  if (!colour) return fail("Choose a colour for behind the logo.");
  if (!(await setLogoBackground(s.ctx.studio.id, supplierId, colour))) return fail("Add a logo first.");
  await log(s.ctx, "supplier.logo_tile_changed", supplierId, { background: colour });
  return { ok: true as const };
}
