import { AgreementView, type SignedMarks } from "@/components/proposals/agreement-view";
import { formatMoney } from "@/lib/pricing/money";
import { describeDevice, formatSignedAt, groupedHash, maskIp, type SignedDocument } from "@/lib/signatures/document";
import { POA_LABEL } from "@/lib/pricing/poa";

// Paragraphs, with lines that start with a dash shown as a list, the same way the proposal PDF reads them.
function Body({ text }: { text: string }) {
  const blocks: ({ type: "p"; text: string } | { type: "ul"; items: string[] })[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "p", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      flush();
      const last = blocks.at(-1);
      if (last?.type === "ul") last.items.push(bullet[1]);
      else blocks.push({ type: "ul", items: [bullet[1]] });
    } else if (line === "") flush();
    else paragraph.push(line);
  }
  flush();
  return (
    <>
      {blocks.map((b, i) =>
        b.type === "p" ? (
          <p key={i} className="mb-3 leading-relaxed">
            {b.text}
          </p>
        ) : (
          <ul key={i} className="mb-3 list-disc space-y-1 pl-5 leading-relaxed">
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

// The document exactly as it was sent to be signed. It is a copy, so it reads the same after signing.
export function DocumentView({ document, signed }: { document: SignedDocument; signed?: SignedMarks | null }) {
  if (document.kind === "agreement") return <AgreementView document={document} signed={signed} />;
  if (document.kind === "proposal") {
    return (
      <article aria-label="Document to sign" className="text-[16px]">
        <h2 className="mb-5 text-[2rem] leading-tight sm:text-[2.4rem]">{document.title}</h2>
        {document.sections.map((s, i) => (
          <section key={i} className="mt-6">
            <h3 className="mb-2 text-[1.4rem] leading-tight">{s.heading}</h3>
            <Body text={s.body} />
          </section>
        ))}
      </article>
    );
  }
  if (document.kind === "variation") return <VariationView document={document} />;
  return (
    <article aria-label="Document to sign" className="text-[16px]">
      <h2 className="mb-3 text-[2rem] leading-tight sm:text-[2.4rem]">{document.title}</h2>
      {document.intro ? <p className="mb-5 max-w-2xl leading-relaxed text-muted-foreground">{document.intro}</p> : null}
      <p className="mb-6 max-w-2xl leading-relaxed">By signing you approve the furniture and finishes below, at the prices shown, as the final selections for your project. Prices include GST.</p>
      {document.rooms.map((room, i) => (
        <section key={i} className="mt-6">
          <h3 className="mb-2 text-[1.4rem] leading-tight">{room.title}</h3>
          <ul className="divide-y divide-border/70 rounded-xl bg-background/60 ring-1 ring-foreground/[0.06]">
            {room.items.map((item, j) => (
              <li key={j} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3">
                <span>
                  <span className="font-medium">{item.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {item.product}
                    {item.quantity > 1 ? (item.priceCents == null ? `, quantity ${item.quantity}` : `, ${item.quantity} at ${formatMoney(item.priceCents)} each`) : ""}
                  </span>
                </span>
                <span className="font-medium">{item.totalCents == null ? POA_LABEL : formatMoney(item.totalCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-right text-sm text-muted-foreground">
            {room.title} total {formatMoney(room.totalCents)}
          </p>
        </section>
      ))}
      <p className="mt-6 border-t border-border/70 pt-4 text-right font-heading text-[1.6rem] leading-none">Total {formatMoney(document.totalCents)}</p>
    </article>
  );
}

// A change to what was approved: each line at the client's price, a credit shown as a credit, then the totals.
function VariationView({ document }: { document: Extract<SignedDocument, { kind: "variation" }> }) {
  const amount = (cents: number) => (cents < 0 ? `${formatMoney(-cents)} credit` : formatMoney(cents));
  return (
    <article aria-label="Document to sign" className="text-[16px]">
      <h2 className="mb-3 text-[2rem] leading-tight sm:text-[2.4rem]">{document.title}</h2>
      <h3 className="mb-2 mt-6 text-[1.4rem] leading-tight">Why This Change</h3>
      <Body text={document.reason} />
      <h3 className="mb-2 mt-6 text-[1.4rem] leading-tight">What Changes</h3>
      <ul className="divide-y divide-border/70 rounded-xl bg-background/60 ring-1 ring-foreground/[0.06]">
        {document.lines.map((line, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm text-muted-foreground">{line.label}</span>
              <span className="font-medium">{line.description}</span>
              {line.detail ? <span className="block text-sm text-muted-foreground">{line.detail}</span> : null}
            </span>
            <span className="font-medium">{amount(line.amountCents)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-5 grid gap-1.5 border-t border-border/70 pt-4 sm:ml-auto sm:max-w-sm">
        {document.gstRegistered ? (
          <>
            <div className="flex justify-between gap-6 text-muted-foreground">
              <dt>Before GST</dt>
              <dd>{amount(document.subtotalExGstCents)}</dd>
            </div>
            <div className="flex justify-between gap-6 text-muted-foreground">
              <dt>GST</dt>
              <dd>{amount(document.gstCents)}</dd>
            </div>
          </>
        ) : null}
        <div className="flex items-baseline justify-between gap-6">
          <dt className="font-medium">{document.totalCents < 0 ? "Credit to You" : document.gstRegistered ? "Total Including GST" : "Total"}</dt>
          <dd className="font-heading text-[1.6rem] leading-none">{formatMoney(Math.abs(document.totalCents))}</dd>
        </div>
      </dl>
      <ul className="mt-6 list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
        {document.terms.map((term, i) => (
          <li key={i}>{term}</li>
        ))}
      </ul>
    </article>
  );
}

// The record of a signature: who, when, from roughly where and on what, and the fingerprint of what was signed.
export function Certificate({
  signature,
  documentHash,
}: {
  signature: { signerName: string; signerEmail: string; typedName: string; drawnSignature: string | null; agreedText: string; ipAddress: string; userAgent: string; signedAt: Date };
  documentHash: string;
}) {
  const rows: [string, string][] = [
    ["Signed By", `${signature.signerName}, ${signature.signerEmail}`],
    ["Typed Name", signature.typedName],
    ["Signed On", formatSignedAt(signature.signedAt)],
    ["From Address", maskIp(signature.ipAddress)],
    ["Device", describeDevice(signature.userAgent)],
  ];
  return (
    <section aria-label="Signature certificate" className="rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8">
      <p className="eyebrow mb-2">Certificate of Signature</p>
      <h2 className="text-[1.75rem] leading-tight">Signed</h2>
      {signature.drawnSignature ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small stored drawing, not a page image
        <img src={signature.drawnSignature} alt={`Signature drawn by ${signature.signerName}`} className="mt-5 h-24 w-auto max-w-full rounded-lg bg-[#fbfaf7] p-2 ring-1 ring-foreground/10" />
      ) : null}
      <dl className="mt-5 grid gap-x-8 gap-y-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
        <dt className="text-sm text-muted-foreground">Document Fingerprint</dt>
        <dd className="break-all text-sm leading-relaxed">{groupedHash(documentHash)}</dd>
      </dl>
      <p className="mt-5 text-sm leading-relaxed text-muted-foreground">They agreed: &ldquo;{signature.agreedText}&rdquo; The fingerprint is a SHA-256 hash of the document above. Any change to it would give a different fingerprint.</p>
    </section>
  );
}
