import { Download } from "lucide-react";
import { Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { requestState, requestStateLabels, requestStateTones } from "@/lib/signatures/document";
import type { SigningAccess } from "@/lib/signatures/queries";
import { Certificate, DocumentView } from "./document-view";
import { SignForm } from "./sign-form";
import { ViewBeacon } from "./view-beacon";

// What a signer is told once an agreement is signed: their portal, and their own copy.
export type AfterSigning = { portal: { email: string; projectName: string } | null; pdfHref: string | null };

const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Brisbane" });

// The whole signing screen, used by the emailed link and by signed-in clients. The document is shown read only.
// Below it is the form to sign while it is waiting, or the certificate once it is signed.
export function SigningView({ access, signRef, after }: { access: SigningAccess; signRef: { token: string } | { requestId: string }; after?: AfterSigning }) {
  const { request, signature, viewer } = access;
  const state = requestState(request);
  const canSign = state === "sent" && viewer.kind !== "studio";
  const isAgreement = request.kind === "agreement";
  const first = (signature?.signerName ?? viewer.name).split(" ")[0];

  return (
    <div className="grid gap-6">
      {canSign ? <ViewBeacon signRef={signRef} /> : null}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">
            {access.studioName}
            {access.projectName ? `, ${access.projectName}` : ""}
          </p>
          <h1 className="text-[2.5rem] leading-[1.05] sm:text-5xl">{state === "signed" ? (isAgreement ? "Thank You for Signing" : "Signed Document") : "Please Read and Sign"}</h1>
          <p className="mt-3 text-muted-foreground">
            Sent to {request.recipientName} on {formatTimestamp(request.sentAt)}
            {state === "sent" ? `. Open until ${formatTimestamp(request.expiresAt)}.` : "."}
          </p>
        </div>
        <Pill tone={requestStateTones[state]}>{requestStateLabels[state]}</Pill>
      </header>

      {state === "signed" && isAgreement ? (
        <section aria-label="What happens next" className="rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-[var(--success)]/30 sm:p-8">
          <h2 className="text-[1.75rem] leading-tight">Your Agreement Is Signed, {first}</h2>
          <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">{access.studioName} has been told and will be in touch to get started.</p>
          {after?.portal ? (
            <div className="mt-5 rounded-xl bg-background/60 p-5 ring-1 ring-foreground/[0.06]">
              <p className="font-medium">You now have a client portal for {after.portal.projectName}.</p>
              <p className="mt-1.5 leading-relaxed text-muted-foreground">
                It shows where your project is up to, presentations to review, documents to sign, invoices and messages with your designer. Sign in at any time with {after.portal.email}. There is no password, we email you a one time code. We have also sent you an email with the link.
              </p>
              <a href="/sign-in" className="mt-4 inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground">
                Open Your Client Portal
              </a>
            </div>
          ) : null}
          <ol className="mt-5 grid gap-2 leading-relaxed sm:grid-cols-3 sm:gap-4">
            {[
              ["Deposit", "Your designer sends the design fee deposit invoice."],
              ["Getting Started", "Once it is paid, your designer books the first meeting and starts the design."],
              ["Along the Way", "Presentations, selections and invoices appear in your portal as the project moves."],
            ].map(([title, text], i) => (
              <li key={title} className="rounded-xl bg-background/60 px-4 py-3 ring-1 ring-foreground/[0.06]">
                <p className="text-sm font-medium">
                  {i + 1}. {title}
                </p>
                <p className="text-sm text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
          {after?.pdfHref ? (
            <a href={after.pdfHref} className="mt-5 inline-flex h-11 items-center gap-2 rounded-md bg-card px-5 text-sm font-medium ring-1 ring-foreground/15 hover:ring-foreground/30">
              <Download aria-hidden className="size-4" />
              Download Your Signed Copy
            </a>
          ) : null}
        </section>
      ) : null}

      <div className="rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-10">
        <DocumentView
          document={request.snapshot}
          signed={state === "signed" && signature ? { typedName: signature.typedName, dateText: shortDate.format(signature.signedAt), drawnSignature: signature.drawnSignature } : null}
        />
      </div>

      {state === "signed" && signature ? <Certificate signature={signature} documentHash={request.documentHash} /> : null}

      {canSign ? (
        <section aria-label="Sign" className="rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8">
          <h2 className="mb-1 text-[1.75rem] leading-tight">{isAgreement ? "Sign and Accept" : "Sign This Document"}</h2>
          <p className="mb-6 max-w-2xl text-muted-foreground">
            {isAgreement
              ? `Once you sign, the agreement is locked and ${access.studioName} is told straight away. You can come back to this page for your signed copy, or decline and say what needs to change.`
              : `Once you sign, the document is locked and ${access.studioName} is told straight away. You can come back to this page to see your signed copy.`}
          </p>
          <SignForm signRef={signRef} suggestedName={viewer.name} agreement={isAgreement} />
        </section>
      ) : null}

      {state === "sent" && viewer.kind === "studio" ? <Notice>This is how the client sees it. Only the person it was sent to can sign.</Notice> : null}
      {state === "declined" ? <Notice>This was declined{request.respondedAt ? ` on ${formatTimestamp(request.respondedAt)}` : ""}. Your designer has been told and will be in touch.</Notice> : null}
      {state === "cancelled" ? <Notice>This request was cancelled by {access.studioName}. There is nothing to sign.</Notice> : null}
      {state === "expired" ? <Notice>The time to sign this has passed. Ask {access.studioName} to send you a new link.</Notice> : null}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-2xl bg-card px-6 py-5 leading-relaxed shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-8">
      {children}
    </p>
  );
}
