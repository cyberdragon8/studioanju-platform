import type { Metadata } from "next";
import { ConnectBrowser } from "@/components/clipper/connect-browser";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { requirePermission } from "@/lib/auth/session";
import { configuredExtensionId, isExtensionId } from "@/lib/clipper/connect";

// Signed in only, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Connect the Web Clipper" };

// Opened by the Connect button in the Web Clipper, or on the Web Clipper page. It makes a connection for this
// browser and hands it straight to the extension, then closes. The extension sends its own id in the link
// (?extension=), which covers a copy whose id differs from the packaged one.
export default async function ConnectClipperPage({ searchParams }: { searchParams: Promise<{ extension?: string | string[] }> }) {
  await requirePermission("suppliers.manage");
  const { extension } = await searchParams;
  const fromLink = typeof extension === "string" && isExtensionId(extension) ? extension : null;
  const configured = configuredExtensionId();

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Web Clipper", href: "/catalogue/clipper" }, { label: "Connect" }]} />
      <ConnectBrowser extensionId={fromLink ?? configured} trusted={!fromLink || fromLink === configured} />
    </>
  );
}
