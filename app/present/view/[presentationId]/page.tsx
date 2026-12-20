import { eq } from "drizzle-orm";
import { Logo } from "@/components/brand/logo";
import type { Metadata } from "next";
import { privateLinkPage, SITE_NAME } from "@/lib/metadata";
import { Suspense } from "react";
import { Deck } from "@/components/presentations/deck";
import { db } from "@/lib/db";
import { projects, studioBranding, studios } from "@/lib/db/schema";
import { getViewer } from "@/lib/presentations/access";
import { loadSections } from "@/lib/presentations/content";
import { screenFromParam } from "@/lib/presentations/summary";

export const instant = false;
export const metadata: Metadata = privateLinkPage("Presentation", { appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" } });

function Unavailable() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div aria-hidden className="relative hidden overflow-hidden bg-foreground lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_15%_100%,rgb(176_72_43/0.55),transparent_60%),radial-gradient(90%_70%_at_100%_0%,rgb(227_161_132/0.25),transparent_55%)]" />
        <Logo tone="light" className="absolute bottom-12 left-12 h-10" />
      </div>
      <div className="flex items-center justify-center px-6 py-16 sm:px-12">
        <div className="rise w-full max-w-lg">
          <Logo className="mb-12 h-8 lg:hidden" />
          <h1 className="text-[2.75rem] leading-[1.02] sm:text-5xl">This Presentation Is Not Available</h1>
          <p className="mt-5 text-lg leading-relaxed text-foreground/80">It may have been withdrawn, or your access may have ended. If you were sent a link, open it on the device you first used. Otherwise sign in, or ask your designer for a new link.</p>
          <a href="/sign-in" className="mt-10 inline-flex h-12 items-center rounded-md bg-foreground px-7 text-[15px] font-medium text-background transition-opacity hover:opacity-90">
            Sign In
          </a>
        </div>
      </div>
    </main>
  );
}

type PageProps = { params: Promise<{ presentationId: string }>; searchParams: Promise<{ s?: string | string[] }> };

async function View({ params, searchParams }: PageProps) {
  const [{ presentationId }, { s }] = await Promise.all([params, searchParams]);
  const access = await getViewer(presentationId);
  if (!access) return <Unavailable />;
  const { presentation, viewer } = access;
  const [[project], [studio], [branding], sections] = await Promise.all([
    db.select({ name: projects.name }).from(projects).where(eq(projects.id, presentation.projectId)).limit(1),
    db.select({ name: studios.name }).from(studios).where(eq(studios.id, presentation.studioId)).limit(1),
    db.select({ logoUrl: studioBranding.logoUrl }).from(studioBranding).where(eq(studioBranding.studioId, presentation.studioId)).limit(1),
    loadSections(presentation.studioId, presentation.projectId, presentation.id),
  ]);
  return (
    <Deck
      presentationId={presentation.id}
      title={presentation.title}
      intro={presentation.intro}
      studioName={studio.name}
      logoUrl={branding?.logoUrl ?? null}
      projectName={project.name}
      viewerName={viewer.name}
      canDecide={viewer.kind !== "studio"}
      preview={viewer.kind === "studio"}
      sections={sections}
      // The opening screen, the sections, then the summary. The s parameter keeps the place across a refresh.
      initialScreen={screenFromParam(s, sections.length + 2)}
    />
  );
}

export default function PresentationViewPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<div className="flex min-h-dvh animate-pulse items-center justify-center font-heading text-3xl text-muted-foreground">Studio Anju</div>}>
      <View params={params} searchParams={searchParams} />
    </Suspense>
  );
}
