import { Eye } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PortalWorkspace } from "@/components/clients/portal-workspace";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction } from "@/components/projects/workspace/ui";
import { invitePreviewFor } from "@/lib/portal/access";
import { loadProjectLogins } from "@/lib/portal/logins";
import { canManageClientLogins } from "@/lib/portal/status";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Portal" };

/** Who on the client side can sign in to see this project, the email they get, and what they see. This is the one place access is given. */
export default async function PortalPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project, client } = await loadProject(params);
  const people = await loadProjectLogins(ctx.studio.id, project.id);
  const first = people.length === 0;
  const defaults = { name: first ? (client?.name ?? "") : "", email: first ? (client?.email ?? "") : "", phone: "" };
  const preview = await invitePreviewFor(ctx.studio, [project.name], defaults.name);

  return (
    <>
      <SectionHeader title="Portal" route="/projects/[projectId]/portal">
        {client ? (
          <Link href={`/clients/${client.id}#portal`} className={secondAction}>
            Open the Client
          </Link>
        ) : null}
        <Link href={`/projects/${project.id}/portal/preview`} className={`${secondAction} gap-1.5`} data-guide="portal.preview">
          <Eye aria-hidden className="size-4" strokeWidth={1.8} />
          Preview as Client
        </Link>
      </SectionHeader>

      <PortalWorkspace
        projectId={project.id}
        people={people}
        defaults={defaults}
        canAdmin={canManageClientLogins({ platformRole: ctx.user.platformRole, role: ctx.role })}
        initialPreview={preview}
        hasClient={Boolean(client)}
      />
    </>
  );
}
