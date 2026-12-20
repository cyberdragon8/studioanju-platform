import type { Metadata } from "next";
import { redirect } from "next/navigation";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Details" };

// Project Settings was its own page. The stage is moved on the stage bar and pricing lives in Details, so older links and
// bookmarks open the pricing part of Details.
export default async function ProjectSettingsPage({ params }: PageProps<"/projects/[projectId]/settings">) {
  const { projectId } = await params;
  redirect(`/projects/${projectId}/edit#pricing`);
}
