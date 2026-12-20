import { and, desc, eq, max } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ProjectPortalAccess } from "@/components/clients/portal-access";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction } from "@/components/projects/workspace/ui";
import { Panel } from "@/components/ui/panel";
import { db } from "@/lib/db";
import { projectMembers, sessions, users } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Portal" };

const seen = [
  "Where the project is up to",
  "Presentations to review and approve",
  "Proposals and documents to sign",
  "Invoices to pay, by card if you allow it",
  "Messages with the studio",
];

/** Who on the client side can sign in to see this project, and what they see. This is the one place access is given. */
export default async function PortalPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project, client } = await loadProject(params);
  const people = await db
    .select({ memberId: projectMembers.id, userId: users.id, name: users.name, email: users.email, invitedAt: projectMembers.createdAt, lastSeen: max(sessions.updatedAt) })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .leftJoin(sessions, eq(sessions.userId, users.id))
    .where(and(eq(projectMembers.studioId, ctx.studio.id), eq(projectMembers.projectId, project.id)))
    .groupBy(projectMembers.id, users.id, users.name, users.email, projectMembers.createdAt)
    .orderBy(desc(max(sessions.updatedAt)));

  return (
    <>
      <SectionHeader title="Portal" intro="The client signs in with an emailed code to follow the project. They never see costs or margin." route="/projects/[projectId]/portal">
        {client ? (
          <Link href={`/clients/${client.id}#portal`} className={secondAction}>
            Open the Client
          </Link>
        ) : null}
      </SectionHeader>

      <div className="rise grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Who Can Sign In" description={client ? undefined : "This project has no client yet. You can still invite someone, or add the client under Details."} flush>
          <ProjectPortalAccess
            projectId={project.id}
            clientId={client?.id ?? null}
            people={people.map((p) => ({
              memberId: p.memberId,
              userId: p.userId,
              name: p.name,
              email: p.email,
              signedIn: Boolean(p.lastSeen),
              status: p.lastSeen ? `Last signed in ${formatTimestamp(p.lastSeen)}` : `Invited ${formatTimestamp(p.invitedAt)}, not signed in yet`,
            }))}
            defaults={{ name: people.length ? "" : (client?.name ?? ""), email: people.length ? "" : (client?.email ?? ""), phone: "" }}
          />
        </Panel>
        <Panel title="What the Client Sees">
          <ul className="grid gap-1.5 text-[15px]">
            {seen.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
