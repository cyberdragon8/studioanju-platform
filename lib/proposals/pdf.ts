import "server-only";
import { put } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { documents, studios } from "@/lib/db/schema";
import { renderAgreementPdf } from "@/lib/documents/agreement-pdf";
import { fileSlug, loadBranding } from "@/lib/documents/pdf-kit";
import { projectPrefix } from "@/lib/storage";
import { agreedTextFor, describeDevice, formatSignedAt, maskIp } from "@/lib/signatures/document";
import { latestSigned } from "@/lib/signatures/queries";
import type { Agreement } from "./queries";
import { renderAgreement } from "./render";
import { safeError } from "@/lib/log/safe-error";

const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Brisbane" });

// The agreement as a PDF. A signed agreement prints exactly as it was signed, with the client's signature filled
// in and the certificate as its last page. A draft prints as it stands now.
export async function agreementPdf(studioId: string, agreement: Agreement, origin: string): Promise<{ pdf: Buffer; filename: string; signed: boolean }> {
  const [signed, branding, [studio]] = await Promise.all([
    latestSigned(studioId, "agreement", agreement.id),
    loadBranding(studioId, origin),
    db.select({ name: studios.name }).from(studios).where(eq(studios.id, studioId)).limit(1),
  ]);
  const snapshot = signed?.request.snapshot.kind === "agreement" ? signed.request.snapshot : null;
  const doc = snapshot ?? renderAgreement(agreement.content, agreement.type);
  const pdf = await renderAgreementPdf({
    doc,
    studioName: studio?.name ?? "Studio",
    branding,
    signed: signed
      ? {
          typedName: signed.signature.typedName,
          dateText: shortDate.format(signed.signature.signedAt),
          drawnSignature: signed.signature.drawnSignature,
          certificate: {
            signerName: signed.signature.signerName,
            signerEmail: signed.signature.signerEmail,
            typedName: signed.signature.typedName,
            signedAtText: formatSignedAt(signed.signature.signedAt),
            ipText: maskIp(signed.signature.ipAddress),
            deviceText: describeDevice(signed.signature.userAgent),
            documentHash: signed.request.documentHash,
            agreedText: signed.signature.agreedText || agreedTextFor("agreement"),
            drawnSignature: signed.signature.drawnSignature,
          },
        }
      : null,
  });
  const name = fileSlug(doc.client[0] ?? "", "Client");
  return { pdf, filename: `Interior-Design-Agreement-${name}-V${agreement.version}${signed ? "-Signed" : ""}.pdf`, signed: Boolean(signed) };
}

// Keeps a copy of the signed PDF with the project's documents. Runs after the client has been told it is signed,
// so a slow or failed upload never holds them up. The agreement can always be printed again from the record.
export async function storeSignedPdf(studioId: string, agreement: Agreement, projectId: string, documentId: string, origin: string) {
  try {
    const { pdf } = await agreementPdf(studioId, agreement, origin);
    const pathname = `${projectPrefix(studioId, projectId)}agreements/${agreement.id}-signed.pdf`;
    await put(pathname, pdf, { access: "private", contentType: "application/pdf", addRandomSuffix: false, allowOverwrite: true });
    await db
      .update(documents)
      .set({ blobPathname: pathname, sizeBytes: pdf.byteLength })
      .where(and(eq(documents.studioId, studioId), eq(documents.id, documentId)));
  } catch (error) {
    console.error("Keeping the signed agreement PDF failed", safeError(error));
  }
}
