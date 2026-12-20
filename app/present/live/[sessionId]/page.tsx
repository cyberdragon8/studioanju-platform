import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { privateLinkPage, SITE_NAME } from "@/lib/metadata";
import QRCode from "qrcode";
import { Suspense } from "react";
import { Deck } from "@/components/presentations/deck";
import type { LiveProps } from "@/components/presentations/live";
import { PresentShell } from "@/components/presentations/present-shell";
import { db } from "@/lib/db";
import { presentationDecisions, projects, studioBranding, studios } from "@/lib/db/schema";
import { loadSections } from "@/lib/presentations/content";
import { isLive } from "@/lib/presentations/live";
import { followerCount, loadLive } from "@/lib/presentations/live-server";
import { appOrigin } from "@/lib/presentations/notify";

export const instant = false;
export const metadata: Metadata = privateLinkPage("Live Presentation", { appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" } });

type PageProps = { params: Promise<{ sessionId: string }> };

function Message({ title, children, action }: { title: string; children: string; action?: { href: string; label: string } }) {
  return (
    <PresentShell>
      <h1 className="text-[2.75rem] leading-[1.02] sm:text-5xl">{title}</h1>
      <p className="mt-5 text-lg leading-relaxed text-foreground/80">{children}</p>
      {action ? (
        <a href={action.href} rel="noreferrer noopener" className="mt-10 inline-flex h-12 items-center rounded-md bg-foreground px-7 text-[15px] font-medium text-background transition-opacity hover:opacity-90">
          {action.label}
        </a>
      ) : null}
    </PresentShell>
  );
}

async function Live({ params }: PageProps) {
  const { sessionId } = await params;
  const live = await loadLive(sessionId);
  if (!live) {
    return (
      <Message title="This Presentation Is Not Available" action={{ href: "/present/live", label: "Enter a Code" }}>
        It may have been withdrawn, or you may not have access. Sign in with the email your designer invited, or open the private link they sent you, then join again.
      </Message>
    );
  }
  const { session, presentation, viewer } = live;
  const presenter = viewer.kind === "studio";
  if (!isLive(session)) {
    return (
      <Message title="This Live Session Has Ended" action={presenter ? { href: `/projects/${presentation.projectId}/presentations/${presentation.id}`, label: "Back to the Presentation" } : { href: `/present/view/${presentation.id}`, label: "Look Through It Yourself" }}>
        {presenter ? "Start a new session from the presentation when you are ready to present again." : "Your designer has finished presenting. You can still look through the presentation at your own pace."}
      </Message>
    );
  }

  const [[project], [studio], [branding], sections, [latest]] = await Promise.all([
    db.select({ name: projects.name }).from(projects).where(eq(projects.id, presentation.projectId)).limit(1),
    db.select({ name: studios.name }).from(studios).where(eq(studios.id, presentation.studioId)).limit(1),
    db.select({ logoUrl: studioBranding.logoUrl }).from(studioBranding).where(eq(studioBranding.studioId, presentation.studioId)).limit(1),
    loadSections(presentation.studioId, presentation.projectId, presentation.id),
    db
      .select({ at: presentationDecisions.createdAt })
      .from(presentationDecisions)
      .where(and(eq(presentationDecisions.studioId, presentation.studioId), eq(presentationDecisions.presentationId, presentation.id)))
      .orderBy(desc(presentationDecisions.createdAt))
      .limit(1),
  ]);

  let liveProps: LiveProps = { sessionId: session.id, role: "follower", initialDecisionAt: latest?.at.toISOString() ?? null };
  if (presenter) {
    const origin = await appOrigin();
    const svg = await QRCode.toString(`${origin}/present/live?code=${session.code}`, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#141311", light: "#ffffff" } });
    liveProps = {
      ...liveProps,
      role: "presenter",
      code: session.code,
      joinHost: new URL(origin).host,
      qrSrc: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
      exitHref: `/projects/${presentation.projectId}/presentations/${presentation.id}`,
      initialFollowers: await followerCount(session),
    };
  }

  return (
    <Deck
      presentationId={presentation.id}
      title={presentation.title}
      intro={presentation.intro}
      studioName={studio.name}
      logoUrl={branding?.logoUrl ?? null}
      projectName={project.name}
      viewerName={viewer.name}
      canDecide={!presenter}
      preview={presenter}
      sections={sections}
      initialScreen={session.screen}
      live={liveProps}
    />
  );
}

// A presentation run live: the designer presents from here, and clients who joined with the code follow along.
export default function LivePresentationPage({ params }: PageProps) {
  return (
    <Suspense fallback={<div className="flex min-h-dvh animate-pulse items-center justify-center font-heading text-3xl text-muted-foreground">Studio Anju</div>}>
      <Live params={params} />
    </Suspense>
  );
}
