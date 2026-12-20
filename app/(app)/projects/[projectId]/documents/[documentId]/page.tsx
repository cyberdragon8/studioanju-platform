import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HelpTip } from "@/components/help-tip";
import { DraftReview, ExtractionWatcher, RetryButton } from "@/components/projects/draft-review";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { briefExtractionSchema } from "@/lib/ai/extract-brief";
import { draftFromExtraction } from "@/lib/documents/draft";
import { loadProject } from "@/lib/projects/load";
import { getDocument } from "@/lib/projects/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Review Imported Document" };

export default async function DocumentPage({ params }: { params: Promise<{ projectId: string; documentId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { documentId } = await params;
  const doc = z.uuid().safeParse(documentId).success ? await getDocument(ctx.studio.id, project.id, documentId) : null;
  if (!doc) notFound();
  const extracted = doc.status === "draft" ? briefExtractionSchema.safeParse(doc.extracted) : null;
  const back = (
    <Link href={`/projects/${project.id}`} className="underline underline-offset-4">
      Go to the Project
    </Link>
  );

  return (
    <>
      <SectionHeader back={{ href: `/projects/${project.id}/documents`, label: "Back to Import" }} title="Review Imported Document" intro={doc.filename} route="/projects/[projectId]/documents/[documentId]" />

      {doc.status === "extracting" ? (
        <div role="status" className="rise max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <ExtractionWatcher />
          <h2 className="text-base">Reading Your Document</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">This usually takes under a minute. The page updates by itself, and you can leave and come back.</p>
          <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
          </div>
        </div>
      ) : null}

      {doc.status === "failed" || (doc.status === "draft" && !extracted?.success) ? (
        <div role="alert" className="rise max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-destructive/20">
          <h2 className="text-base">This Document Could Not Be Read</h2>
          <p className="mt-1.5 text-sm">{doc.error ?? "The draft came back in a form we could not use."}</p>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <RetryButton projectId={project.id} documentId={doc.id} />
            {back}
          </div>
        </div>
      ) : null}

      {doc.status === "accepted" ? (
        <div className="rise max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h2 className="text-base">Already Applied</h2>
          <p className="mb-3 mt-1.5 text-sm text-muted-foreground">The details from this document have been applied to the project.</p>
          {back}
        </div>
      ) : null}

      {doc.status === "draft" && extracted?.success ? (
        <>
          <div className="rise mb-4 flex max-w-4xl items-start gap-2 rounded-xl bg-brand/[0.06] px-4 py-3 text-sm leading-relaxed ring-1 ring-brand/20">
            <p>
              <span className="font-semibold">Check this draft before applying it.</span> It was read from your document automatically and can contain mistakes, especially in names, amounts and dates.
            </p>
            <HelpTip tip="import.draft" />
          </div>
          {extracted.data.openQuestions.length || extracted.data.budget.notes || extracted.data.timeline.notes ? (
            <Panel title="Worth Asking the Client" className="rise mb-4 max-w-4xl">
              <ul className="list-disc space-y-1.5 pl-5 leading-relaxed marker:text-brand">
                {extracted.data.openQuestions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
                {extracted.data.budget.notes ? <li>Budget note: {extracted.data.budget.notes}</li> : null}
                {extracted.data.timeline.notes ? <li>Timing note: {extracted.data.timeline.notes}</li> : null}
              </ul>
            </Panel>
          ) : null}
          <DraftReview projectId={project.id} documentId={doc.id} initial={draftFromExtraction(extracted.data, project.name)} />
        </>
      ) : null}
    </>
  );
}
