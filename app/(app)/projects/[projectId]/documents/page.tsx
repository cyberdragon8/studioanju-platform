import type { Metadata } from "next";
import Link from "next/link";
import { ImportPanel } from "@/components/projects/import-panel";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { formatFileSize, formatTimestamp } from "@/lib/format";
import { documentStatusText, documentStatusTone } from "@/lib/projects/document-status";
import { loadProject } from "@/lib/projects/load";
import { listDocuments } from "@/lib/projects/queries";
import { cn } from "@/lib/utils";
import { documentKinds } from "@/lib/validation/projects";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Import" };

export default async function ProjectDocumentsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const documents = await listDocuments(ctx.studio.id, project.id);
  const base = `/projects/${project.id}`;

  return (
    <>
      <SectionHeader title="Import" intro="Bring in a proposal or specification. It is read into this project as a draft for you to check." route="/projects/[projectId]/documents" />

      {documents.length ? (
        <Panel className="rise mb-4" flush data-guide="documents.list">
          <table className={stackTable}>
            <thead className={stackHead}>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Type</th>
                <th scope="col" className="text-right!">Size</th>
                <th scope="col">Added</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody className={stackBody}>
              {documents.map((doc) => (
                <tr key={doc.id} className={cn(stackRow, "max-sm:grid-cols-2")}>
                  <td className={cn(stackCell, "max-sm:col-span-2")}>
                    <Link href={`${base}/documents/${doc.id}`} className="inline-flex min-h-11 items-center font-medium break-all underline-offset-4 hover:underline pointer-fine:min-h-0">
                      {doc.filename}
                    </Link>
                  </td>
                  <td data-label="Type" className={cn(stackCaption, "text-muted-foreground")}>
                    {documentKinds.find((k) => k.value === doc.kind)?.label ?? doc.kind}
                  </td>
                  <td data-label="Size" className={cn(stackCaption, "text-muted-foreground sm:text-right")}>
                    {doc.sizeBytes && doc.filename !== "Pasted Text" ? formatFileSize(doc.sizeBytes) : ""}
                  </td>
                  <td data-label="Added" className={cn(stackCaption, "whitespace-nowrap text-muted-foreground")}>
                    {formatTimestamp(doc.createdAt)}
                  </td>
                  <td data-label="State" className={stackCaption}>
                    <Pill tone={documentStatusTone[doc.status]}>{documentStatusText[doc.status]}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}

      <Panel className="rise" data-guide="documents.upload" title="Import a Proposal or Specification" description="Upload a PDF, Word or text file, or paste the text. It is read into a draft of the brief, budget and rooms for you to check.">
        <ImportPanel projectId={project.id} />
      </Panel>
    </>
  );
}
