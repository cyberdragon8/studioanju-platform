"use server";

import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { mailPreferences, mailSignatures, mailTemplates, studioMailSettings } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { personalEmail, testEmail } from "@/lib/email/templates";
import { setPreference } from "@/lib/email/preferences";
import { cleanDomain } from "@/lib/mail/address";
import { cleanPrefix } from "@/lib/mail/codes";
import { listTemplates } from "@/lib/mail/queries";
import { addressBook, codeEveryProject, getMailSettings, senderIdentity } from "@/lib/mail/settings";
import { signatureFor } from "@/lib/mail/send";
import { builtInTemplate } from "@/lib/mail/templates";
import { textToHtml } from "@/lib/mail/sanitize";
import { allowRequest } from "@/lib/security/rate-limit";
import { signatureSchema, studioMailSchema, templateSchema } from "@/lib/validation/mail";
import { safeError } from "@/lib/log/safe-error";

// Settings, Email. Studio wide choices (addresses, project codes, AI drafts, the studio signature) are for studio
// admins. Everyone in the studio team sets their own signature and digest, and can look after templates.

const uuid = z.uuid();
const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const isAdmin = (ctx: StudioContext) => can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_branding");

export async function saveStudioMail(input: unknown) {
  const ctx = await requirePermission("studio.manage_branding");
  const parsed = studioMailSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  const replyDomain = d.replyDomain ? cleanDomain(d.replyDomain) : null;
  if (d.replyDomain && !replyDomain) return { ok: false as const, fieldErrors: { replyDomain: ["Enter a domain such as reply.yourstudio.com.au"] } };
  if (replyDomain) {
    const [taken] = await db.select({ id: studioMailSettings.studioId }).from(studioMailSettings).where(and(eq(studioMailSettings.replyDomain, replyDomain), ne(studioMailSettings.studioId, ctx.studio.id))).limit(1);
    if (taken || replyDomain === cleanDomain(process.env.INBOUND_EMAIL_DOMAIN)) return { ok: false as const, fieldErrors: { replyDomain: ["That domain is already in use. Use a subdomain of your studio's own domain."] } };
  }
  const values = {
    codePrefix: cleanPrefix(d.codePrefix),
    fromNameStyle: d.fromNameStyle,
    fromAddress: d.fromAddress.toLowerCase() || null,
    replyDomain,
    aiDrafts: d.aiDrafts,
    voice: d.voice || null,
    updatedBy: ctx.user.id,
    updatedAt: new Date(),
  };
  await db.insert(studioMailSettings).values({ studioId: ctx.studio.id, ...values }).onConflictDoUpdate({ target: studioMailSettings.studioId, set: values });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "mail.settings_updated", targetType: "studio", targetId: ctx.studio.id, meta: { fromAddress: values.fromAddress, replyDomain, codePrefix: values.codePrefix } });
  return { ok: true as const };
}

export async function codeAllProjects() {
  const ctx = await requirePermission("studio.manage_branding");
  const n = await codeEveryProject(ctx.studio.id);
  return { ok: true as const, count: n };
}

/** Saves the signed in person's signature, or the studio's default (admins only). */
export async function saveSignature(scope: "mine" | "studio", input: unknown) {
  const ctx = await requirePermission("projects.manage");
  if (scope === "studio" && !isAdmin(ctx)) return fail("Only a studio admin can change the studio signature.");
  const parsed = signatureSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const userId = scope === "mine" ? ctx.user.id : null;
  const values = { name: parsed.data.name, title: parsed.data.title || null, phone: parsed.data.phone || null, showLogo: parsed.data.showLogo, extra: parsed.data.extra || null, updatedAt: new Date() };
  const [existing] = await db.select({ id: mailSignatures.id }).from(mailSignatures).where(and(eq(mailSignatures.studioId, ctx.studio.id), userId ? eq(mailSignatures.userId, userId) : isNull(mailSignatures.userId))).limit(1);
  if (existing) await db.update(mailSignatures).set(values).where(eq(mailSignatures.id, existing.id));
  else await db.insert(mailSignatures).values({ studioId: ctx.studio.id, userId, ...values });
  return { ok: true as const };
}

export async function savePreferences(input: { dailyDigest: boolean }) {
  const ctx = await requirePermission("projects.manage");
  const dailyDigest = input?.dailyDigest === true;
  await db
    .insert(mailPreferences)
    .values({ studioId: ctx.studio.id, userId: ctx.user.id, dailyDigest })
    .onConflictDoUpdate({ target: [mailPreferences.studioId, mailPreferences.userId], set: { dailyDigest, updatedAt: new Date() } });
  // The choice is kept with every other optional message, which is what is checked when the digest is sent.
  await setPreference({ studioId: ctx.studio.id, address: ctx.user.email, kind: "mail_digest", subscribed: dailyDigest, method: "preference_centre", changedBy: ctx.user.id });
  return { ok: true as const };
}

export async function saveTemplate(templateId: string | null, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (templateId) {
    if (!uuid.safeParse(templateId).success) return fail("That template no longer exists.");
    const updated = await db
      .update(mailTemplates)
      .set({ ...parsed.data, updatedBy: ctx.user.id, updatedAt: new Date() })
      .where(and(eq(mailTemplates.studioId, ctx.studio.id), eq(mailTemplates.id, templateId)))
      .returning({ id: mailTemplates.id });
    return updated.length ? { ok: true as const } : fail("That template no longer exists.");
  }
  await listTemplates(ctx.studio.id);
  await db.insert(mailTemplates).values({ studioId: ctx.studio.id, ...parsed.data, sortOrder: 100, updatedBy: ctx.user.id });
  return { ok: true as const };
}

/** Puts a built-in template back to its original wording. */
export async function resetTemplate(templateId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(templateId).success) return fail("That template no longer exists.");
  const [row] = await db.select().from(mailTemplates).where(and(eq(mailTemplates.studioId, ctx.studio.id), eq(mailTemplates.id, templateId))).limit(1);
  const original = builtInTemplate(row?.key);
  if (!row || !original) return fail("Only a built-in template can be reset.");
  await db.update(mailTemplates).set({ name: original.name, category: original.category, subject: original.subject, body: original.body, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(mailTemplates.id, row.id));
  return { ok: true as const };
}

export async function deleteTemplate(templateId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(templateId).success) return fail("That template no longer exists.");
  const deleted = await db.delete(mailTemplates).where(and(eq(mailTemplates.studioId, ctx.studio.id), eq(mailTemplates.id, templateId))).returning({ id: mailTemplates.id });
  return deleted.length ? { ok: true as const } : fail("That template no longer exists.");
}

/** Sends a test email to the signed in person, from the studio's sending identity, with their signature. */
export async function sendTestEmail() {
  const ctx = await requirePermission("projects.manage");
  if (!(await allowRequest(`mail-test:${ctx.user.id}`, 5, 3600))) return fail("Five test emails an hour is the limit. Try again later.");
  const settings = await getMailSettings(ctx.studio.id);
  const identity = senderIdentity(settings, ctx.studio.name, ctx.user.name);
  const book = addressBook(ctx.studio, settings);
  const signature = await signatureFor(ctx.studio.id, null, ctx.user, ctx.studio.name);
  const { subject, body } = testEmail({ name: ctx.user.name, fromAddress: identity.from ?? null, replyNote: book ? `Replying to it goes to ${book.shared ? "the shared reply address" : book.domain}, which tests replies too. Your reply will show in Mail under Needs Sorting.` : null });
  try {
    await sendEmail({
      kind: "test_email",
      studioId: ctx.studio.id,
      triggeredBy: ctx.user.id,
      to: ctx.user.email,
      subject,
      text: [body, signature?.text].filter(Boolean).join("\n\n"),
      html: personalEmail({ bodyHtml: `${textToHtml(body)}${signature?.html ?? ""}`, bodyText: body, subject }),
      from: identity.from,
      fromName: identity.fromName,
      replyTo: book ? `${book.shared ? book.slug : "inbox"}@${book.domain}` : undefined,
    });
  } catch (error) {
    console.error("Test email failed", safeError(error));
    return fail("The test email could not be sent. Check that your email domain is set up for sending.");
  }
  return { ok: true as const, to: ctx.user.email };
}
